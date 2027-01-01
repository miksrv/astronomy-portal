<?php

namespace App\Libraries;

use App\Entities\PaymentEntity;
use App\Models\PaymentsModel;
use CodeIgniter\I18n\Time;
use InvalidArgumentException;

/**
 * Gateway-agnostic acquiring facade.
 *
 * Owns the lifecycle of `payments` rows and delegates all provider-specific
 * work to a {@see PaymentGatewayInterface}. Domain code (e.g. the Events
 * controller) calls this library and never touches a gateway directly, so the
 * mechanism is reusable for any payable entity.
 *
 * Configuration is read from environment variables:
 *   payment.gateway                 — gateway name (default "alfabank")
 *   payment.currency                — ISO 4217 numeric currency (default "810" / RUB)
 *   payment.sessionTimeoutSecs      — order lifetime / seat-hold TTL (default 3600)
 *   payment.alfabank.environment    — 'test' (rbsuat sandbox) or 'production' (default)
 *   payment.alfabank.token          — Alfa-Bank payment token (preferred; required for "r-login")
 *   payment.alfabank.userName       — Alfa-Bank API login (fallback when no token is set)
 *   payment.alfabank.password       — Alfa-Bank API password (fallback when no token is set)
 *   payment.alfabank.gatewayUrl     — Alfa-Bank REST base URL
 *   payment.alfabank.callbackToken  — Alfa-Bank symmetric callback token
 *   payment.alfabank.test.*         — same keys for the 'test' environment
 */
class PaymentLibrary
{
    /** Hours after an expired hold when a payment the bank gave no outcome for is failed */
    public const STALE_HOLD_HOURS = 24;

    private PaymentGatewayInterface $gateway;
    private PaymentsModel $model;
    private string $gatewayName;

    /**
     * @param PaymentGatewayInterface|null $gateway Injectable gateway (tests); defaults to the configured one.
     * @param PaymentsModel|null           $model   Injectable model (tests); defaults to a new PaymentsModel.
     */
    public function __construct(?PaymentGatewayInterface $gateway = null, ?PaymentsModel $model = null)
    {
        $this->gatewayName = getenv('payment.gateway') ?: 'alfabank';
        $this->gateway     = $gateway ?? self::createGateway($this->gatewayName);
        $this->model       = $model ?? new PaymentsModel();
    }

    /**
     * Factory: builds a gateway client from environment configuration.
     *
     * @throws InvalidArgumentException When the gateway name is unknown.
     */
    public static function createGateway(string $name): PaymentGatewayInterface
    {
        switch ($name) {
            case 'alfabank':
                // 'test' uses the rbsuat sandbox (test cards, no real money) with
                // its own UAT credentials under the payment.alfabank.test.* keys;
                // any other value uses the live cabinet credentials.
                $prefix = (getenv('payment.alfabank.environment') ?: 'production') === 'test'
                    ? 'payment.alfabank.test.'
                    : 'payment.alfabank.';

                return new AlfaBankClient(
                    (string) getenv($prefix . 'userName'),
                    (string) getenv($prefix . 'password'),
                    (string) getenv($prefix . 'gatewayUrl'),
                    (string) getenv($prefix . 'callbackToken'),
                    (string) getenv($prefix . 'token')
                );
            default:
                throw new InvalidArgumentException("Unknown payment gateway: {$name}");
        }
    }

    /**
     * Registers an order with the gateway and persists a `payments` row.
     *
     * @param string      $entityType Domain entity type, e.g. "event_booking".
     * @param string      $entityId   Domain entity id (the thing being paid for).
     * @param int         $amount     Amount in kopecks.
     * @param string      $description Human-readable order description.
     * @param string      $returnUrl  URL the customer returns to after payment.
     * @param string|null $failUrl    Optional URL for failed payments.
     *
     * @return PaymentEntity|null The pending payment (with formUrl), or null when registration failed.
     */
    public function createPayment(
        string $entityType,
        string $entityId,
        int $amount,
        string $description,
        string $returnUrl,
        ?string $failUrl = null
    ): ?PaymentEntity {
        $currency       = (string) (getenv('payment.currency') ?: '810');
        $sessionTimeout = (int) (getenv('payment.sessionTimeoutSecs') ?: 3600);
        $orderNumber    = $entityId . '-' . substr(uniqid(), -8);

        $options = [
            'description'        => $description,
            'currency'          => $currency,
            'sessionTimeoutSecs' => $sessionTimeout,
            'language'           => 'ru',
        ];

        if ($failUrl !== null) {
            $options['failUrl'] = $failUrl;
        }

        $result = $this->gateway->registerOrder($orderNumber, $amount, $returnUrl, $options);

        if ($result === null || empty($result->success)) {
            // Persist a failed payment for auditing.
            $this->model->insert([
                'gateway'       => $this->gatewayName,
                'order_number'  => $orderNumber,
                'entity_type'   => $entityType,
                'entity_id'     => $entityId,
                'amount'        => $amount,
                'currency'      => $currency,
                'status'        => 'failed',
                'error_code'    => $result->errorCode ?? 'GATEWAY_ERROR',
                'error_message' => $result->errorMessage ?? 'Gateway request failed',
            ]);

            return null;
        }

        $this->model->insert([
            'gateway'      => $this->gatewayName,
            'order_number' => $orderNumber,
            'order_id'     => $result->orderId,
            'entity_type'  => $entityType,
            'entity_id'    => $entityId,
            'amount'       => $amount,
            'currency'     => $currency,
            'status'       => 'pending',
            'form_url'     => $result->formUrl,
            // App-timezone wall-clock, consistent with the expiry sweep in
            // PaymentsModel::getExpiredPending() (also app-timezone "now").
            'expires_at'   => (new Time('now'))->addSeconds($sessionTimeout)->toDateTimeString(),
        ]);

        // order_number is unique, so this reliably returns the row just inserted.
        return $this->model->findByOrderNumber($orderNumber);
    }

    /**
     * Looks up a payment by its gateway order id.
     */
    public function findByOrderId(string $orderId): ?PaymentEntity
    {
        return $this->model->findByOrderId($orderId);
    }

    /**
     * Re-fetches the authoritative status from the gateway and persists it.
     *
     * Terminal/in-flight statuses (paid, refunded, refunding) short-circuit
     * without a gateway call.
     *
     * @return string Normalised status (new|pending|paid|failed|canceled|refunded).
     */
    public function getVerifiedStatus(PaymentEntity $payment): string
    {
        // 'refunding' is an in-flight claim owned exclusively by refund(); a
        // gateway poll landing mid-refund must not resolve it back to 'paid'
        // (the gateway may still report the pre-refund status), or it would
        // reopen the double-refund race refund() guards against.
        if (in_array($payment->status, ['paid', 'refunded', 'refunding'], true)) {
            return $payment->status;
        }

        $remote = $this->gateway->getOrderStatus((string) $payment->order_id);

        if ($remote === null) {
            return $payment->status;
        }

        $status = $this->gateway->mapStatus(
            isset($remote->orderStatus) ? (int) $remote->orderStatus : null
        );

        $failureReason = in_array($status, ['failed', 'canceled'], true)
            ? $this->gateway->extractFailureReason($remote)
            : null;

        $this->applyStatus($payment, $status, $failureReason);

        return $status;
    }

    /**
     * Verifies a gateway callback's authenticity.
     */
    public function verifyCallbackParams(array $params): bool
    {
        return $this->gateway->verifyCallback($params);
    }

    /**
     * Reconciles a verified callback against the stored payment.
     *
     * The caller must verify authenticity via {@see verifyCallbackParams()} first.
     *
     * @return PaymentEntity|null The refreshed payment, or null when not found.
     */
    public function handleCallback(array $params): ?PaymentEntity
    {
        $orderId = $params['mdOrder'] ?? $params['orderId'] ?? null;

        if (empty($orderId)) {
            return null;
        }

        $payment = $this->model->findByOrderId((string) $orderId);

        if ($payment === null) {
            return null;
        }

        $this->getVerifiedStatus($payment);

        return $this->model->find($payment->id);
    }

    /**
     * Refunds a paid payment in full.
     *
     * Idempotent: a payment that is already `refunding` (claimed by a
     * concurrent caller) or `refunded` (already completed) returns true
     * instead of false, so a racing caller (e.g. a webhook and a status poll
     * reconciling the same payment) doesn't treat an in-progress/completed
     * refund as a failure.
     *
     * On failure the payment is put back to 'paid' (the money was never
     * actually returned) but `error_code`/`error_message` are persisted so
     * the failure is visible on the row itself, not only in the log.
     */
    public function refund(PaymentEntity $payment): bool
    {
        if (in_array($payment->status, ['refunding', 'refunded'], true)) {
            return true;
        }

        if ($payment->status !== 'paid') {
            return false;
        }

        // Atomically claim the refund: only one concurrent caller can flip
        // 'paid' -> 'refunding'. Without this, a double-click cancel (or a
        // cancellation racing an admin's manual re-verify) could both read
        // the same 'paid' row and both call the gateway.
        $this->model->where('id', $payment->id)->where('status', 'paid')->set('status', 'refunding')->update();

        if ($this->model->affectedRows() === 0) {
            // Another call already claimed or resolved it. Re-check the
            // current row instead of assuming failure: if it's now
            // refunding/refunded, this is an idempotent no-op, not an error.
            $current = $this->model->find($payment->id);

            return $current !== null && in_array($current->status, ['refunding', 'refunded'], true);
        }

        $result = $this->gateway->refund((string) $payment->order_id, (int) $payment->amount);

        // The bank may have returned the money while its answer was lost (a timeout), and refuses
        // a repeat then: its own status of the order decides
        $refunded = $result->success || $this->isRefundedAtBank($payment);

        if ($refunded) {
            $this->model->update($payment->id, ['status' => 'refunded']);
        } else {
            // Roll the claim back so a later retry (e.g. a manual admin
            // re-verify) can attempt the refund again.
            $this->model->update($payment->id, [
                'status'        => 'paid',
                'error_code'    => $result->errorCode ?? null,
                'error_message' => $result->errorMessage ?? null,
            ]);
        }

        return $refunded;
    }

    private function isRefundedAtBank(PaymentEntity $payment): bool
    {
        $remote = $this->gateway->getOrderStatus((string) $payment->order_id);

        return $remote !== null
            && isset($remote->orderStatus)
            && $this->gateway->mapStatus((int) $remote->orderStatus) === 'refunded';
    }

    /**
     * Resolves every timed-out pending/new payment against the gateway
     * instead of blindly marking it failed by elapsed time alone — a payment
     * can time out locally (no webhook is configured, see
     * {@see \App\Controllers\EventBookings::paymentCallback()}) while the bank
     * actually captured it, and a bare time-based sweep would silently keep
     * the customer's money without a seat and without ever finding out.
     *
     * Persists whatever status the gateway reports (via
     * {@see getVerifiedStatus()}) but does NOT touch the associated booking —
     * that decision (confirm, refund, or mark the booking failed) belongs to
     * the caller, since it already knows how to reconcile a booking (see
     * {@see EventBookingLibrary::reconcileBooking()}).
     *
     * @return array<int, array{payment: PaymentEntity, status: string}> One
     *         entry per expired payment, pairing it with its freshly verified
     *         status — read the `status` value, not `payment->status`, since
     *         {@see getVerifiedStatus()} persists to the database without
     *         mutating the entity instance passed in.
     */
    public function releaseExpired(): array
    {
        $expired = $this->model->getExpiredPending();
        $results = [];

        $staleBefore = (new Time('now'))->subHours(self::STALE_HOLD_HOURS);

        foreach ($expired as $payment) {
            $status = $this->getVerifiedStatus($payment);

            // The bank still has no outcome a day after the hold ran out (no answer, or the
            // order never left "registered"): give it up as failed. Otherwise the same oldest
            // rows would fill the batch every run and newer expired holds never be released.
            // Should the bank still report it paid later, the callback/poll refunds it, as for
            // any payment that no longer has a seat behind it
            if (in_array($status, ['new', 'pending'], true)
                && $payment->expires_at !== null
                && Time::parse((string) $payment->expires_at)->isBefore($staleBefore)
            ) {
                $this->applyStatus($payment, 'failed', [
                    'code'    => null,
                    'message' => 'No outcome from the bank ' . self::STALE_HOLD_HOURS . ' hours after the hold expired',
                ]);
                $status = 'failed';
            }

            $results[] = [
                'payment' => $payment,
                'status'  => $status,
            ];
        }

        return $results;
    }

    /**
     * Persists a normalised status (and paid_at on first transition to paid,
     * or error_code/error_message on first transition to failed/canceled).
     *
     * @param array{code: string|null, message: string|null}|null $failureReason
     */
    private function applyStatus(PaymentEntity $payment, string $status, ?array $failureReason = null): void
    {
        if ($payment->status === $status) {
            return;
        }

        $update = ['status' => $status];

        if ($status === 'paid' && empty($payment->paid_at)) {
            $update['paid_at'] = (new Time('now'))->toDateTimeString();
        }

        if ($failureReason !== null) {
            if ($failureReason['code'] !== null) {
                $update['error_code'] = $failureReason['code'];
            }

            if ($failureReason['message'] !== null) {
                $update['error_message'] = $failureReason['message'];
            }
        }

        // $payment may be stale: another request may have claimed the refund (or finished it)
        // since it was read, and that must not be turned back into 'paid'
        $this->model->whereNotIn('status', ['refunding', 'refunded'])->update($payment->id, $update);
    }
}
