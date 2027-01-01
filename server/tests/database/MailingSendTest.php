<?php

use App\Controllers\Mailings;
use App\Enums\Permission;
use App\Libraries\SessionLibrary;
use CodeIgniter\Test\CIUnitTestCase;
use Config\Database;
use Config\Services;

/**
 * Launching a mailing against real tables on SQLite: the draft is claimed once, so a
 * second launch queues nothing, and an event campaign without its event is refused
 * instead of going to every subscriber.
 *
 * @internal
 */
final class MailingSendTest extends CIUnitTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        $db = Database::connect();
        foreach (['users', 'mailings', 'mailing_emails'] as $table) {
            $db->query('DROP TABLE IF EXISTS "' . $table . '"');
        }

        $timestamps = 'created_at DATETIME, updated_at DATETIME';
        $db->query("CREATE TABLE users (id VARCHAR(15) PRIMARY KEY, email VARCHAR(255), locale VARCHAR(2), settings TEXT, {$timestamps}, deleted_at DATETIME NULL)");
        $db->query("CREATE TABLE mailings (id VARCHAR(15) PRIMARY KEY, subject VARCHAR(255), content TEXT, image VARCHAR(255), status VARCHAR(10), audience_type VARCHAR(10), audience_event_id VARCHAR(15), total_count INT DEFAULT 0, sent_count INT DEFAULT 0, error_count INT DEFAULT 0, created_by VARCHAR(15), sent_at DATETIME, {$timestamps}, deleted_at DATETIME NULL)");
        $db->query("CREATE TABLE mailing_emails (id VARCHAR(15) PRIMARY KEY, mailing_id VARCHAR(15), user_id VARCHAR(15), email VARCHAR(255), locale VARCHAR(2), status VARCHAR(10), error_message TEXT, sent_at DATETIME, {$timestamps})");

        $db->table('users')->insertBatch([
            ['id' => 'u1', 'email' => 'one@example.com', 'locale' => 'ru'],
            ['id' => 'u2', 'email' => 'two@example.com', 'locale' => 'en'],
        ]);
    }

    protected function tearDown(): void
    {
        $db = Database::connect();
        foreach (['users', 'mailings', 'mailing_emails'] as $table) {
            $db->query('DROP TABLE IF EXISTS "' . $table . '"');
        }

        parent::tearDown();
    }

    /** The controller as a signed-in holder of mailings.manage. */
    private function controller(): Mailings
    {
        $controller = new Mailings();
        $controller->initController(Services::request(), Services::response(), Services::logger());

        $session              = (new ReflectionClass(SessionLibrary::class))->newInstanceWithoutConstructor();
        $session->isAuth      = true;
        $session->permissions = [Permission::MAILINGS_MANAGE->value];

        (new ReflectionProperty(Mailings::class, 'session'))->setValue($controller, $session);

        return $controller;
    }

    private function draft(string $id, string $audienceType = 'all', ?string $eventId = null): void
    {
        Database::connect()->table('mailings')->insert([
            'id'                => $id,
            'subject'           => 'Subject',
            'content'           => 'Content',
            'status'            => 'draft',
            'audience_type'     => $audienceType,
            'audience_event_id' => $eventId,
        ]);
    }

    public function testADraftIsQueuedOnceAndASecondLaunchIsRefused(): void
    {
        $this->draft('m1');
        $db = Database::connect();

        $first = $this->controller()->send('m1');

        $this->assertSame(200, $first->getStatusCode());
        $this->assertSame(2, json_decode($first->getBody(), true)['queued']);
        $this->assertSame('sending', $db->table('mailings')->where('id', 'm1')->get()->getRow()->status);
        $this->assertSame(2, $db->table('mailing_emails')->where('mailing_id', 'm1')->countAllResults());

        $second = $this->controller()->send('m1');

        $this->assertSame(409, $second->getStatusCode());
        $this->assertSame(2, $db->table('mailing_emails')->where('mailing_id', 'm1')->countAllResults());
    }

    public function testAnEventCampaignWithoutItsEventIsNotSentToEverybody(): void
    {
        $this->draft('m2', 'event', '');
        $db = Database::connect();

        $response = $this->controller()->send('m2');

        $this->assertSame(409, $response->getStatusCode());
        $this->assertSame('draft', $db->table('mailings')->where('id', 'm2')->get()->getRow()->status);
        $this->assertSame(0, $db->table('mailing_emails')->countAllResults());
    }

    public function testUnsubscribeIdsAreRandom(): void
    {
        $this->draft('m3');
        $this->controller()->send('m3');

        foreach (array_column(Database::connect()->table('mailing_emails')->get()->getResultArray(), 'id') as $id) {
            // uniqid() is 13 characters of the current time
            $this->assertMatchesRegularExpression('/^[0-9a-f]{15}$/', $id);
        }
    }

    public function testACampaignWithNobodyToSendToIsCompletedAtOnce(): void
    {
        $db = Database::connect();
        $db->table('users')->where('id !=', '')->delete();
        $this->draft('m4');

        $this->assertSame(200, $this->controller()->send('m4')->getStatusCode());
        $this->assertSame('completed', $db->table('mailings')->where('id', 'm4')->get()->getRow()->status);
    }
}
