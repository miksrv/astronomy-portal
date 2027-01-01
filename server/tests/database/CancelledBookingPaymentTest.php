<?php

use App\Entities\PaymentEntity;
use App\Libraries\EventBookingLibrary;
use App\Libraries\PaymentGatewayInterface;
use App\Libraries\PaymentLibrary;
use App\Models\PaymentsModel;
use CodeIgniter\Test\CIUnitTestCase;
use Config\Database;

/**
 * The money of a cancelled booking against real tables on SQLite: a paid payment is refunded
 * once, a refused refund can be tried again, an unpaid one is checked with the bank and left
 * for the cron, and a live confirmed booking is never refunded.
 *
 * @internal
 */
final class CancelledBookingPaymentTest extends CIUnitTestCase
{
    private object $bank;

    protected function setUp(): void
    {
        parent::setUp();

        $this->dropTables();

        $db = Database::connect();
        $db->query('CREATE TABLE payments (id VARCHAR(15) PRIMARY KEY, order_id VARCHAR(64), order_number VARCHAR(64), entity_type VARCHAR(20), entity_id VARCHAR(15), amount INT, status VARCHAR(10), error_code VARCHAR(20), error_message TEXT, paid_at DATETIME, expires_at DATETIME, created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE events_users (id VARCHAR(15) PRIMARY KEY, event_id VARCHAR(15), user_id VARCHAR(15), adults INT, children INT, status VARCHAR(10), payment_id VARCHAR(15), created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');

        $this->bank = new class () implements PaymentGatewayInterface {
            public string $remoteStatus = 'pending';
            public bool $refundWorks    = true;
            public int $refunds         = 0;

            public function registerOrder(string $orderNumber, int $amount, string $returnUrl, array $options = []): ?object
            {
                return null;
            }

            public function getOrderStatus(string $orderId): ?object
            {
                return (object) ['orderStatus' => 0];
            }

            public function refund(string $orderId, int $amount): object
            {
                $this->refunds++;

                return (object) ['success' => $this->refundWorks, 'errorCode' => '7', 'errorMessage' => 'Refused'];
            }

            public function verifyCallback(array $params): bool
            {
                return false;
            }

            public function mapStatus(?int $orderStatus): string
            {
                return $this->remoteStatus;
            }

            public function extractFailureReason(object $remote): ?array
            {
                return null;
            }
        };
    }

    protected function tearDown(): void
    {
        $this->dropTables();

        parent::tearDown();
    }

    private function dropTables(): void
    {
        foreach (['payments', 'events_users'] as $table) {
            Database::connect()->query('DROP TABLE IF EXISTS "' . $table . '"');
        }
    }

    private function library(): EventBookingLibrary
    {
        return new EventBookingLibrary(new PaymentLibrary($this->bank));
    }

    private function booking(string $paymentStatus, string $bookingStatus, bool $cancelled = true): PaymentEntity
    {
        $db = Database::connect();
        $db->table('payments')->insert(['id' => 'p1', 'order_id' => 'o1', 'entity_type' => 'event_booking', 'entity_id' => 'b1', 'amount' => 100, 'status' => $paymentStatus]);
        $db->table('events_users')->insert(['id' => 'b1', 'event_id' => 'e1', 'user_id' => 'u1', 'adults' => 1, 'children' => 0, 'status' => $bookingStatus, 'payment_id' => 'p1', 'deleted_at' => $cancelled ? '2026-12-01 10:00:00' : null]);

        return (new PaymentsModel())->find('p1');
    }

    private function paymentStatus(): string
    {
        return Database::connect()->table('payments')->where('id', 'p1')->get()->getRow()->status;
    }

    public function testARefusedRefundIsTriedAgainByAReVerify(): void
    {
        $this->booking('paid', 'confirmed');

        $this->bank->refundWorks = false;
        $this->library()->settleCancelledPayment('p1');
        $this->assertSame('paid', $this->paymentStatus());

        $this->bank->refundWorks = true;
        $this->library()->reconcileBooking((new PaymentsModel())->find('p1'), 'paid');
        $this->assertSame('refunded', $this->paymentStatus());
        $this->assertSame(2, $this->bank->refunds);

        $this->library()->settleCancelledPayment('p1');
        $this->assertSame(2, $this->bank->refunds, 'A refunded payment is never refunded again');
    }

    public function testALiveConfirmedBookingIsNotRefunded(): void
    {
        $payment = $this->booking('paid', 'confirmed', false);

        $this->library()->reconcileBooking($payment, 'paid');

        $this->assertSame(0, $this->bank->refunds);
        $this->assertSame('paid', $this->paymentStatus());
    }

    public function testAPaymentTheBankAlreadyTookIsRefunded(): void
    {
        $this->booking('pending', 'pending');
        $this->bank->remoteStatus = 'paid';

        $this->library()->settleCancelledPayment('p1');

        $this->assertSame(1, $this->bank->refunds);
        $this->assertSame('refunded', $this->paymentStatus());
    }

    public function testAnUnpaidPaymentStaysForTheCron(): void
    {
        $this->booking('pending', 'pending');

        $this->library()->settleCancelledPayment('p1');

        $this->assertSame(0, $this->bank->refunds);
        $this->assertSame('pending', $this->paymentStatus());
    }

    public function testAStalePollDoesNotReopenARefund(): void
    {
        $stale = $this->booking('pending', 'pending');
        Database::connect()->table('payments')->where('id', 'p1')->update(['status' => 'refunding']);
        $this->bank->remoteStatus = 'paid';

        (new PaymentLibrary($this->bank))->getVerifiedStatus($stale);

        $this->assertSame('refunding', $this->paymentStatus());
    }

    public function testABookingConfirmedByAConcurrentRequestIsNotRefunded(): void
    {
        $payment = $this->booking('paid', 'pending', false);

        // Another request confirms the booking between the read and the update of this one
        $db = Database::connect();
        $db->query("CREATE TRIGGER confirm_first BEFORE UPDATE ON events_users WHEN OLD.status = 'pending' BEGIN UPDATE events_users SET status = 'confirmed' WHERE id = OLD.id; SELECT RAISE(IGNORE); END");

        $this->library()->reconcileBooking($payment, 'paid');

        $this->assertSame('confirmed', $db->table('events_users')->where('id', 'b1')->get()->getRow()->status);
        $this->assertSame(0, $this->bank->refunds);
        $this->assertSame('paid', $this->paymentStatus());
    }

    public function testARefundWhoseAnswerWasLostIsSettledByTheBanksStatus(): void
    {
        $this->booking('paid', 'confirmed');
        $this->bank->refundWorks  = false;
        $this->bank->remoteStatus = 'refunded';

        $this->library()->settleCancelledPayment('p1');

        $this->assertSame('refunded', $this->paymentStatus());
    }

    public function testTheBanksReasonIsReadable(): void
    {
        $this->booking('paid', 'confirmed');
        $this->bank->refundWorks = false;
        $this->library()->settleCancelledPayment('p1');

        // `error_message ?? ''` is always empty: a mapped column has no isset() under its own name
        $this->assertSame('Refused', (new PaymentsModel())->find('p1')->errorMessage ?? '');
    }
}
