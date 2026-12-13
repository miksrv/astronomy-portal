<?php

namespace App\Controllers;

use App\Entities\EventEntity;
use App\Enums\Permission;
use App\Libraries\EventBookingLibrary;
use App\Libraries\LocaleLibrary;
use App\Libraries\PaymentLibrary;
use App\Libraries\SessionLibrary;
use App\Libraries\TicketLibrary;
use App\Models\EmailQueueModel;
use App\Models\EventsUsersModel;
use App\Models\PaymentsModel;
use App\Models\UsersModel;
use CodeIgniter\HTTP\ResponseInterface;
use CodeIgniter\I18n\Time;
use Config\Database;
use Config\Services;
use Exception;

/**
 * Class EventBookings
 * @package App\Controllers
 *
 * The bookings of events: booking and cancelling a seat, the payment (status, the bank's
 * callback, a staff check and refund), the ticket and the check-in, and the staff's lists of an
 * event's registrations and members. Split out of `Events`; the routes stay under `/events/*`.
 *
 * @method ResponseInterface booking() Books a user for an event.
 * @method ResponseInterface cancel() Cancels a user's booking for an event.
 * @method ResponseInterface checkin($id = null) Checks in a user for an event by its ID.
 * @method ResponseInterface ticket($id = null) The ticket image of a booking.
 */
class EventBookings extends BaseApiController
{
    private SessionLibrary $session;

    protected $model;

    public function __construct()
    {
        LocaleLibrary::init();

        $this->session = new SessionLibrary();
        $this->model   = new \App\Models\EventsModel();
    }

    /**
     * Checks in a user for an event by its booking ID, or — for the booking's
     * own owner — resolves which event a ticket belongs to.
     *
     * The ticket QR now links straight to `/stargazing/checkin/:id` on the
     * frontend, which always calls this endpoint regardless of who opened it:
     * - Staff (admin/moderator/security): performs the actual check-in (or
     *   reports it as already done) and returns the guest's name + member
     *   counts, same as before.
     * - Anyone else (typically the guest scanning their own ticket): no side
     *   effects — just returns the booking's `eventId` so the frontend can
     *   redirect them to the event page instead of the staff flow.
     *
     * Response Format (staff):
     * - checkin: datetime
     * - name: string
     * - members: { adults: int, children: int }
     *
     * Response Format (non-staff, own booking):
     * - eventId: string
     *
     * @param int|null $id The booking ID (events_users.id).
     * @return ResponseInterface JSON response with check-in status and member details or an error message.
     */
    public function checkin($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        try {
            if (empty($id)) {
                return $this->respondError(lang('Events.invalidQrCode'));
            }

            $eventUsersModel  = new EventsUsersModel();
            $bookedEventsData = $eventUsersModel->where(['id' => $id])->first();

            if (empty($bookedEventsData)) {
                return $this->respondError(lang('Events.invalidQrCode'));
            }

            $isStaff = $this->session->can(Permission::EVENTS_CHECKIN);

            // Not staff — presumably the guest who scanned their own ticket's
            // QR. No side effects, no access to anyone else's booking; just
            // hand back the event id so the frontend can redirect them there.
            if (!$isStaff) {
                if ($bookedEventsData->user_id !== $this->session->user->id) {
                    return $this->respondForbidden();
                }

                return $this->respond(['eventId' => $bookedEventsData->event_id]);
            }

            $locale    = $this->request->getLocale();
            $eventData = $this->model->getUpcomingEvent($locale);

            if (empty($eventData)) {
                return $this->respondConflict(lang('Events.noUpcomingEvents'));
            }

            // The QR must belong to the currently upcoming event — not to a
            // different (past, future, or already-superseded) one.
            if ($bookedEventsData->event_id !== $eventData->id) {
                return $this->respondError(lang('Events.invalidQrCode'));
            }

            // Only a paid/confirmed booking is a valid entry ticket — a
            // still-pending (unpaid) or failed booking must not check in.
            if ($bookedEventsData->status !== 'confirmed') {
                return $this->respondConflict(lang('Events.bookingNotConfirmed'));
            }

            $response = [];

            if (empty($bookedEventsData->checkin_at)) {
                $eventUsersModel->update($id, [
                    'checkin_at'         => new Time('now', 'UTC'),
                    'checkin_by_user_id' => $this->session->user->id
                ]);
            } else {
                $response['checkin'] = $bookedEventsData->checkin_at;
            }

            // Real, DB-sourced name — lets staff visually compare it against
            // the guest's ID, regardless of what a screenshotted ticket shows.
            $owner = (new UsersModel())->find($bookedEventsData->user_id);

            $response['name']    = $owner->name ?? null;
            $response['members'] = [
                'adults'   => $bookedEventsData->adults ?? 0,
                'children' => $bookedEventsData->children ?? 0
            ];

            return $this->respond($response);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Streams the PNG ticket for a booking (events_users id), generated on the fly.
     *
     * Nothing is stored on disk. Access is restricted to the booking owner or to
     * staff (admin/moderator/security). Soft-deleted (cancelled) bookings 404.
     *
     * @param string|null $id The booking id (events_users.id); the QR itself encodes the check-in URL, not this id directly.
     */
    public function ticket($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (empty($id)) {
            return $this->respondError(lang('Events.invalidQrCode'));
        }

        try {
            $eventUsersModel = new EventsUsersModel();
            $booking         = $eventUsersModel->find($id);

            if (empty($booking)) {
                return $this->respondNotFound(lang('Events.notFound'));
            }

            $isStaff = $this->session->can(Permission::EVENTS_CHECKIN);

            if (!$isStaff && $booking->user_id !== $this->session->user->id) {
                return $this->respondForbidden();
            }

            // A pending (unpaid) or failed booking is not a valid ticket —
            // it must not render a scannable QR that would pass check-in.
            if ($booking->status !== 'confirmed') {
                return $this->respondConflict(lang('Events.bookingNotConfirmed'));
            }

            $event = $this->model->find($booking->event_id);

            if (empty($event)) {
                return $this->respondNotFound(lang('Events.notFound'));
            }

            // Guest name: the booking owner (resolve from DB when staff views someone else's ticket).
            $userName = $this->session->user->name ?? null;

            if ($booking->user_id !== $this->session->user->id) {
                $owner    = (new UsersModel())->find($booking->user_id);
                $userName = $owner->name ?? null;
            }

            $data = (new EventBookingLibrary())->buildTicketData($booking, $event, $userName, $this->request->getLocale());
            $png  = (new TicketLibrary())->renderPng($data);

            return $this->response
                ->setHeader('Content-Type', 'image/png')
                ->setHeader('Cache-Control', 'private, max-age=300')
                ->setBody($png);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Queues a booking-cancellation notice for asynchronous delivery.
     * Failures are logged, never thrown.
     */
    private function queueCancellationEmail(EventEntity $event, ?string $toEmail, ?string $locale): void
    {
        if (empty($toEmail)) {
            return;
        }

        helper('locale');

        $locale = $locale ?: 'ru';

        try {
            $title   = getLocalizedString($locale, $event->title_en, $event->title_ru);
            $subject = lang('Events.cancelEmailSubject', [$title], $locale);
            $message = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1b1f27;">'
                . '<h2 style="margin:0 0 12px;">' . esc(lang('Events.cancelEmailTitle', [], $locale)) . '</h2>'
                . '<p style="margin:0;line-height:1.5;">' . esc(lang('Events.cancelEmailIntro', [$title], $locale)) . '</p>'
                . '</div>';

            (new EmailQueueModel())->enqueue($toEmail, $subject, $message);
        } catch (\Throwable $e) {
            log_message('error', 'Cancellation email enqueue failed: {msg}', ['msg' => $e->getMessage()]);
        }
    }

    /**
     * Notifies the customer after an admin-initiated forced refund (see
     * {@see refundRegistrationPayment()}) — same shape as
     * {@see queueCancellationEmail()}, but the copy explicitly confirms the
     * money is on its way back rather than just that the booking is gone.
     */
    private function queueRefundEmail(EventEntity $event, ?string $toEmail, ?string $locale): void
    {
        if (empty($toEmail)) {
            return;
        }

        helper('locale');

        $locale = $locale ?: 'ru';

        try {
            $title   = getLocalizedString($locale, $event->title_en, $event->title_ru);
            $subject = lang('Events.refundEmailSubject', [$title], $locale);
            $message = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1b1f27;">'
                . '<h2 style="margin:0 0 12px;">' . esc(lang('Events.refundEmailTitle', [], $locale)) . '</h2>'
                . '<p style="margin:0;line-height:1.5;">' . esc(lang('Events.refundEmailIntro', [$title], $locale)) . '</p>'
                . '</div>';

            (new EmailQueueModel())->enqueue($toEmail, $subject, $message);
        } catch (\Throwable $e) {
            log_message('error', 'Refund email enqueue failed: {msg}', ['msg' => $e->getMessage()]);
        }
    }

    /**
     * Returns the list of users registered for a specific event.
     *
     * @param int|null $id The event ID.
     * @return ResponseInterface JSON response with the list of users or a server error on failure.
     */
    public function members($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_USERS)) {
            return $this->respondForbidden();
        }

        try {
            $eventUsersModel = new EventsUsersModel();
            $users = $eventUsersModel->getUsersByEventId($id);

            return $this->respond($users);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Returns the full registration roster for an event — every status and
     * including cancelled (soft-deleted) rows — with payment/transaction
     * info, for the admin registrations table.
     *
     * Needs both `events.statistic` and `events.users` (the rows carry names and e-mails).
     *
     * @param string|null $id The event ID.
     * @return ResponseInterface JSON: { items: [...] }.
     */
    public function registrations($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_STATISTIC) || !$this->session->can(Permission::EVENTS_USERS)) {
            return $this->respondForbidden();
        }

        try {
            if (empty($id)) {
                return $this->respondInvalidRequest('registrations() called without an event id');
            }

            $rows = (new EventsUsersModel())->getRegistrationsByEventId($id);

            $items = array_map(static fn (array $r): array => [
                'id'                   => $r['id'],
                'userId'               => $r['user_id'],
                'name'                 => $r['name'],
                'email'                => $r['email'],
                'adults'               => (int) $r['adults'],
                'children'             => (int) $r['children'],
                'childrenAges'         => json_decode($r['children_ages'] ?? '[]', true) ?: [],
                'status'               => $r['status'],
                'createdAt'            => $r['created_at'],
                'checkinAt'            => $r['checkin_at'],
                'deletedAt'            => $r['deleted_at'],
                'paymentId'            => $r['payment_id'],
                'paymentOrderId'       => $r['payment_order_id'],
                'paymentStatus'        => $r['payment_status'],
                'paymentErrorMessage'  => $r['payment_error_message'],
            ], $rows);

            return $this->respond(['items' => $items]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Re-queries the payment gateway for a registration's linked payment and
     * reconciles both the `payments` and `events_users` rows with the result
     * (via the same {@see EventBookingLibrary::reconcileBooking()} logic used by the customer-
     * facing payment status poll and the gateway callback). Lets staff fix a
     * booking that is stuck 'pending'/'failed' even though the bank actually
     * captured the payment, without needing direct DB access.
     *
     * Restricted to users with the `admin` or `moderator` role.
     *
     * @param string|null $id The registration (events_users) ID.
     * @return ResponseInterface JSON: { paymentStatus, registrationStatus, message }.
     */
    public function verifyRegistrationPayment($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_STATISTIC)) {
            return $this->respondForbidden();
        }

        try {
            if (empty($id)) {
                return $this->respondInvalidRequest('verifyRegistrationPayment() called without a registration id');
            }

            $eventUsersModel = new EventsUsersModel();
            $booking         = $eventUsersModel->withDeleted()->find($id);

            if ($booking === null) {
                return $this->respondNotFound(lang('Events.notRegistered'));
            }

            if (empty($booking->payment_id)) {
                return $this->respondConflict(lang('Events.noPaymentLinked'));
            }

            $payment = (new PaymentsModel())->find($booking->payment_id);

            if ($payment === null) {
                return $this->respondNotFound(lang('Events.paymentNotFound'));
            }

            $paymentLibrary = new PaymentLibrary();
            $status         = $paymentLibrary->getVerifiedStatus($payment);

            (new EventBookingLibrary())->reconcileBooking($payment, $status);

            $refreshed = $eventUsersModel->withDeleted()->find($id);

            $message = match (true) {
                $status === 'paid' && $refreshed->status === 'confirmed' => lang('Events.paymentVerifiedConfirmed'),
                in_array($status, ['failed', 'canceled'], true) => lang('Events.paymentVerifiedFailed'),
                default => lang('Events.paymentVerifiedPending'),
            };

            return $this->respond([
                'paymentStatus'      => $status,
                'registrationStatus' => $refreshed->status,
                'message'            => $message,
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Admin-only forced refund: returns the full payment to the customer's
     * card and cancels the booking, bypassing the self-cancellation deadline
     * that {@see cancel()} enforces. Meant for the case where a paid,
     * confirmed registration can no longer be self-cancelled (the
     * registration window has closed) but the customer still needs their
     * money back — e.g. a force-majeure no-show.
     *
     * Unlike the automatic refund inside {@see cancel()} (fire-and-forget,
     * only logged on failure since nobody is watching the response), this
     * call is synchronous and admin-initiated: the caller sees the bank's
     * result immediately.
     */
    public function refundRegistrationPayment($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        // Stricter than verifyRegistrationPayment() (events.statistic) — this
        // action moves real money and cannot be undone, so it needs its own
        // dedicated privilege rather than reusing a broader one.
        if (!$this->session->can(Permission::EVENTS_REFUND)) {
            return $this->respondForbidden();
        }

        try {
            if (empty($id)) {
                return $this->respondInvalidRequest('refundRegistrationPayment() called without a registration id');
            }

            $eventUsersModel = new EventsUsersModel();
            $booking         = $eventUsersModel->withDeleted()->find($id);

            if ($booking === null) {
                return $this->respondNotFound(lang('Events.notRegistered'));
            }

            if ($booking->deleted_at !== null) {
                return $this->respondConflict(lang('Events.refundAlreadyCanceled'));
            }

            if (empty($booking->payment_id)) {
                return $this->respondConflict(lang('Events.noPaymentLinked'));
            }

            $paymentsModel = new PaymentsModel();
            $payment       = $paymentsModel->find($booking->payment_id);

            if ($payment === null) {
                return $this->respondNotFound(lang('Events.paymentNotFound'));
            }

            // Idempotent: money is already back, just make sure the booking
            // itself is cancelled too (e.g. a previous attempt refunded the
            // payment but the process died before the booking was deleted).
            if ($payment->status === 'refunded') {
                if ($booking->deleted_at === null) {
                    $eventUsersModel->delete($booking->id);
                }

                return $this->respond([
                    'paymentStatus'      => 'refunded',
                    'registrationStatus' => $booking->status,
                    'message'            => lang('Events.refundAlreadyDone'),
                ]);
            }

            if ($payment->status !== 'paid') {
                return $this->respondConflict(lang('Events.refundNotPaid'));
            }

            // No row lock here on purpose: unlike cancel() (which frees the
            // seat first and refunds best-effort afterwards, alerting on
            // failure since it's unattended), this admin action deliberately
            // leaves the booking untouched until the gateway call actually
            // succeeds — so a failed refund is a safe, retryable no-op, and
            // there's nothing on the events_users side to race over yet. The
            // external HTTP call below must not happen inside a DB
            // transaction/lock (see cancel()'s comment on the same rule).
            // Concurrent duplicate calls (e.g. a double click) are still
            // safe: PaymentLibrary::refund() atomically claims the payment
            // row ('paid' -> 'refunding') before calling the gateway, so at
            // most one caller actually reaches the bank.
            $refundOk = (new PaymentLibrary())->refund($payment);

            if (!$refundOk) {
                // Re-fetch: refund() persisted error_code/error_message on
                // the row but didn't mutate this in-memory entity.
                $refreshedPayment = $paymentsModel->find($payment->id);

                return $this->respondServerError(
                    lang('Events.refundFailed', [$refreshedPayment->error_message ?? ''])
                );
            }

            $eventUsersModel->delete($booking->id);

            $refreshed = $eventUsersModel->withDeleted()->find($id);
            $event     = $this->model->find($booking->event_id);

            if ($event) {
                $user = (new UsersModel())->find($booking->user_id);
                $this->queueRefundEmail($event, $user->email ?? null, $user->locale ?? null);
            }

            return $this->respond([
                'paymentStatus'      => 'refunded',
                'registrationStatus' => $refreshed->status,
                'message'            => lang('Events.refundSuccess'),
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    public function booking(): ResponseInterface {
        // Check that user is auth
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        $input = $this->request->getJSON(true);
        $rules = [
            'eventId'  => 'required|string|max_length[13]',
            'name'     => 'required|string|min_length[3]|max_length[40]',
            'phone'    => 'if_exist|min_length[6]|max_length[40]',
            'adults'   => 'required|integer|greater_than[0]|less_than[6]',
            'children' => 'integer|greater_than[-1]|less_than[6]'
        ];

        $this->validator = Services::Validation()->setRules($rules);

        // Check input data validation rules
        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        try {
            $event = $this->model->find($input['eventId']);
            // Check that event with ID is exists
            if (!$event) {
                return $this->respondNotFound(lang('Events.notExists'));
            }

            if (!$event->requiresRegistration) {
                return $this->respondConflict(lang('Events.registrationNotRequired'));
            }

            $eventUsersModel = new EventsUsersModel();

            // Check registration start and end dates. Timezone is explicit here
            // (rather than relying on the ambient app.appTimezone default)
            // because registration_start/registration_end are always stored as
            // true UTC instants (see parseOrenburgDateTime()) — see the 2026-08-19
            // incident postmortem where a misconfigured non-UTC default caused
            // EventEntity's automatic 'datetime' cast to reinterpret an already-UTC
            // value in the wrong zone, closing registration ~5 hours early.
            $currentTime   = new Time('now', 'UTC');
            $timeDiffStart = $currentTime->difference($event->registration_start);
            $timeDiffEnd   = $currentTime->difference($event->registration_end);

            if ($timeDiffStart->getSeconds() >= 0 || $timeDiffEnd->getSeconds() <= 0) {
                return $this->respondConflict(lang('Events.registrationClosed'));
            }

            // Release seats held by expired, unpaid reservations before counting.
            $paymentLibrary = new PaymentLibrary();
            (new EventBookingLibrary())->releaseExpiredBookings($eventUsersModel, $paymentLibrary);

            // Persist (or refresh) the user's profile name/phone.
            $userModel  = new UsersModel();
            $updateData = [];

            if (!empty($input['name'])) {
                $updateData['name'] = $input['name'];
            }

            if (!empty($input['phone'])) {
                $updateData['phone'] = $input['phone'];
            }

            if (!empty($updateData)) {
                $userModel->update($this->session->user->id, $updateData);
            }

            // Stored as JSON and shown to the staff: only a flat list of ages, one per child at most
            $childrenAges = is_array($input['childrenAges'] ?? null) ? array_values($input['childrenAges']) : [];
            $childrenAges = array_values(array_map(
                static fn ($age): int => max(0, min(17, (int) $age)),
                array_filter(
                    array_slice($childrenAges, 0, max(0, (int) ($input['children'] ?? 0))),
                    static fn ($age): bool => is_int($age) || (is_string($age) && ctype_digit($age))
                )
            ));
            // Access via the datamap property (`ticketPrice`), not the raw column
            // name: CI4 Entity's __isset() returns false for a datamap *target*
            // column, so `$event->ticket_price ?? 0` would coalesce to 0 and send
            // every paid booking down the free branch.
            $ticketPrice  = (float) ($event->ticketPrice ?? 0);
            $bookingStatus = $ticketPrice <= 0 ? 'confirmed' : 'pending';

            // Serialize concurrent booking attempts for the same event: without
            // this lock, two requests (a double-submit, or two different users
            // going for the last seat) could both pass the "already
            // registered" / "seats available" checks below before either
            // commits its INSERT, producing a duplicate booking or overselling
            // the last seat.
            $db = Database::connect();
            $db->transStart();

            // SQLite (used by the test suite) doesn't support FOR UPDATE; the
            // lock is only meaningful against backends with real row-level
            // locking (MySQLi/MariaDB, Postgres, Oracle).
            if (in_array($db->DBDriver, ['MySQLi', 'Postgre', 'OCI8'], true)) {
                $db->query('SELECT id FROM events WHERE id = ? FOR UPDATE', [$input['eventId']]);
            }

            // A previous attempt for this (event, user) that ended in a
            // declined/expired payment is kept as status = 'failed' (not
            // soft-deleted) so it can be resurrected here instead of piling
            // up a new row per retry. 'pending'/'confirmed' means a real,
            // still-active registration — block those as already registered.
            $existingBooking = $eventUsersModel
                ->where(['event_id' => $input['eventId'], 'user_id' => $this->session->user->id])
                ->first();

            if ($existingBooking && $existingBooking->status !== 'failed') {
                $db->transComplete();

                return $this->respondConflict(lang('Events.alreadyRegistered'));
            }

            // Check available tickets (adults occupy the bookable slots; a
            // 'failed' row from a past attempt is excluded, it holds no seat).
            $currentTickets = $eventUsersModel
                ->selectSum('adults')
                ->where('event_id', $input['eventId'])
                ->whereIn('status', ['pending', 'confirmed'])
                ->first();

            $currentTickets = (int) $currentTickets->adults;

            if ($currentTickets >= (int) $event->max_tickets) {
                $db->transComplete();

                return $this->respondConflict(lang('Events.noTicketsAvailable'));
            }

            $bookingFields = [
                'event_id'      => $input['eventId'],
                'user_id'       => $this->session->user->id,
                'adults'        => $input['adults'],
                'children'      => $input['children'],
                'children_ages' => json_encode($childrenAges),
                'status'        => $bookingStatus,
                'payment_id'    => null,
            ];

            if ($existingBooking) {
                $eventUsersModel->update($existingBooking->id, $bookingFields);
                $booking = $eventUsersModel->find($existingBooking->id);
            } else {
                $eventUsersModel->insert($bookingFields);

                // The booking is unique per (event, user); fetch the row we just created.
                $booking = $eventUsersModel
                    ->where(['event_id' => $input['eventId'], 'user_id' => $this->session->user->id])
                    ->first();
            }

            $db->transComplete();

            if ($db->transStatus() === false || !$booking) {
                return $this->respondServerError();
            }

            // Free event — confirm the booking immediately, no payment required.
            if ($bookingStatus === 'confirmed') {
                (new EventBookingLibrary())->queueTicketEmail(
                    $booking,
                    $event,
                    $this->session->user->email ?? null,
                    $this->session->user->name ?? null
                );

                return $this->respond([
                    'result'    => true,
                    'message'   => lang('Events.bookingSuccess'),
                    'bookingId' => $booking->id,
                ]);
            }

            // Paid event — the seat is already held as pending; register an
            // acquiring order for it (outside the lock — this is an external
            // HTTP call to the gateway and must not hold a DB row lock).
            $bookingId = $booking->id;

            $amountRub     = round((int) $input['adults'] * $ticketPrice, 2);
            $amountKopecks = (int) round($amountRub * 100);
            $returnUrl     = rtrim((string) getenv('app.siteUrl'), '/') . '/stargazing/payment';

            $payment = $paymentLibrary->createPayment(
                'event_booking',
                $bookingId,
                $amountKopecks,
                $event->title_ru ?? 'Stargazing',
                $returnUrl,
                $returnUrl
            );

            if ($payment === null) {
                // Could not start the payment — release the held seat, but
                // keep the row (status = 'failed') so a retry resurrects it.
                $eventUsersModel->update($bookingId, ['status' => 'failed']);

                return $this->respondServerError(lang('Events.paymentFailed'));
            }

            $eventUsersModel->update($bookingId, ['payment_id' => $payment->id]);

            return $this->respond([
                'result'  => true,
                'payment' => [
                    'formUrl' => $payment->form_url,
                    'orderId' => $payment->order_id,
                    'amount'  => $amountRub,
                ],
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    public function cancel(): ResponseInterface {
        // Check that user is auth
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        $input = $this->request->getJSON(true);
        $rules = ['eventId' => 'required|string|max_length[13]'];

        $this->validator = Services::Validation()->setRules($rules);

        // Check input data validation rules
        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        try {
            $event = $this->model->find($input['eventId']);
            // Check that event with ID is exists
            if (!$event) {
                return $this->respondNotFound(lang('Events.notExists'));
            }

            $eventUsersModel  = new EventsUsersModel();
            $userRegistration = $eventUsersModel->where(['event_id' => $input['eventId'], 'user_id' => $this->session->user->id])->first();

            // Check that user not already registered at this event
            if (empty($userRegistration)) {
                return $this->respondNotFound(lang('Events.notRegistered'));
            }

            // The registration window only protects confirmed seats. An unpaid
            // pending hold must always be cancellable — otherwise a stuck
            // payment can never be released once registration closes.
            if ($userRegistration->status === 'confirmed') {
                // Explicit UTC — see the identical comment in booking() above.
                $currentTime   = new Time('now', 'UTC');
                $timeDiffStart = $currentTime->difference($event->registration_start);
                $timeDiffEnd   = $currentTime->difference($event->registration_end);

                if ($timeDiffStart->getSeconds() >= 0 || $timeDiffEnd->getSeconds() <= 0) {
                    return $this->respondConflict(lang('Events.registrationClosed'));
                }
            }

            // Claim the cancellation inside a row lock before touching the
            // payment: without this, a double-click (or two open tabs) could
            // both read the same 'paid' payment and both attempt a refund
            // concurrently. The booking is soft-deleted *inside* the lock so
            // a second, racing request sees it already gone and exits early
            // as a no-op. The actual refund/email happens only once, after
            // the lock is released — same rationale as booking(): an
            // external HTTP call/queue write must not hold a DB row lock.
            $db = Database::connect();
            $db->transStart();

            // SQLite (used by the test suite) doesn't support FOR UPDATE; the
            // lock is only meaningful against backends with real row-level
            // locking (MySQLi/MariaDB, Postgres, Oracle).
            if (in_array($db->DBDriver, ['MySQLi', 'Postgre', 'OCI8'], true)) {
                $db->query('SELECT id FROM events_users WHERE id = ? FOR UPDATE', [$userRegistration->id]);
            }

            $lockedRegistration = $eventUsersModel->find($userRegistration->id);

            if (empty($lockedRegistration)) {
                $db->transComplete();

                // Already cancelled by a concurrent request — idempotent no-op.
                return $this->respond(['message' => lang('Events.cancelSuccess')]);
            }

            $eventUsersModel->delete($lockedRegistration->id);

            $db->transComplete();

            if ($db->transStatus() === false) {
                return $this->respondServerError();
            }

            // Settle the linked payment now that the seat is safely released:
            // refund it if already paid, or mark it cancelled if still
            // pending. Marking it cancelled is a best-effort audit trail — if
            // the customer still completes payment on an abandoned form
            // afterwards, reconcileBooking() will auto-refund it since this
            // booking is already soft-deleted by then.
            if (!empty($lockedRegistration->payment_id)) {
                $paymentsModel = new PaymentsModel();
                $payment       = $paymentsModel->find($lockedRegistration->payment_id);

                if ($payment && $payment->status === 'paid') {
                    if (!(new PaymentLibrary())->refund($payment)) {
                        log_message('error', 'Refund failed for payment {id} on user-initiated cancellation of event {eventId}', [
                            'id'      => $payment->id,
                            'eventId' => $input['eventId'],
                        ]);
                    }
                } elseif ($payment && in_array($payment->status, ['new', 'pending'], true)) {
                    $paymentsModel->update($payment->id, ['status' => 'canceled']);
                }
            }

            $this->queueCancellationEmail(
                $event,
                $this->session->user->email ?? null,
                $this->session->user->locale ?? null
            );

            return $this->respond(['message' => lang('Events.cancelSuccess')]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Returns the verified payment status for an order and reconciles the
     * related booking. Used by the client after returning from the bank's
     * payment page (the gateway appends the order id to the return URL).
     *
     * @return ResponseInterface JSON: { status: new|pending|paid|failed|canceled|refunded }.
     */
    public function paymentStatus(): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        $input = $this->request->getJSON(true);
        $rules = ['orderId' => 'required|string|max_length[64]'];

        $this->validator = Services::Validation()->setRules($rules);

        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        try {
            $paymentLibrary = new PaymentLibrary();
            $payment        = $paymentLibrary->findByOrderId($input['orderId']);

            if ($payment === null) {
                return $this->respondNotFound(lang('Events.paymentNotFound'));
            }

            // Only the booking owner may query its payment status. Fail
            // closed: if PaymentLibrary ever grows a second entity_type
            // without its own ownership check added here, this must not
            // silently let it through unchecked.
            if ($payment->entity_type !== 'event_booking') {
                return $this->respondNotFound(lang('Events.paymentNotFound'));
            }

            $booking = (new EventsUsersModel())->withDeleted()->find($payment->entity_id);

            if ($booking === null || $booking->user_id !== $this->session->user->id) {
                return $this->respondForbidden();
            }

            $status = $paymentLibrary->getVerifiedStatus($payment);
            (new EventBookingLibrary())->reconcileBooking($payment, $status);

            $response = ['status' => $status];

            if (in_array($status, ['failed', 'canceled'], true)) {
                // getVerifiedStatus() persists error_code/error_message to the
                // DB but doesn't mutate this in-memory entity — re-fetch to
                // read what was just saved.
                $refreshed = $paymentLibrary->findByOrderId($input['orderId']);

                if (!empty($refreshed->errorMessage)) {
                    $response['errorMessage'] = $refreshed->errorMessage;
                }
            }

            // Expose the booking id so the return page can render the ticket once paid.
            $response['bookingId'] = $payment->entity_id;

            return $this->respond($response);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Asynchronous payment gateway callback endpoint (server-to-server).
     *
     * Authenticity is verified via the gateway signature before the booking is
     * reconciled. Returns HTTP 200 on success so the gateway stops retrying,
     * and HTTP 400 when the signature is invalid.
     *
     * @return ResponseInterface
     */
    public function paymentCallback(): ResponseInterface
    {
        $params = $this->request->getGet();

        if (empty($params)) {
            $params = $this->request->getPost();
        }

        $paymentLibrary = new PaymentLibrary();

        if (!$paymentLibrary->verifyCallbackParams($params)) {
            log_message('error', 'Payment callback rejected: invalid signature');

            return $this->respondError(lang('Events.paymentInvalidCallback'));
        }

        try {
            $payment = $paymentLibrary->handleCallback($params);

            if ($payment !== null) {
                (new EventBookingLibrary())->reconcileBooking($payment, $payment->status);
            }

            return $this->respond(['status' => 'ok']);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }
}
