<?php

use App\Models\UsersModel;
use CodeIgniter\Test\CIUnitTestCase;
use Config\Database;

/**
 * The members list counts live bookings of existing events only, and the newsletter and push
 * counts agree with the lists they stand for (SQLite).
 *
 * @internal
 */
final class UsersListTest extends CIUnitTestCase
{
    private const TABLES = ['users', 'events', 'events_users', 'push_subscriptions', 'user_roles'];

    protected function setUp(): void
    {
        parent::setUp();

        $this->dropTables();

        $db = Database::connect();
        $db->query('CREATE TABLE users (id VARCHAR(15) PRIMARY KEY, name VARCHAR(50), email VARCHAR(255), avatar VARCHAR(50), roles TEXT, auth_type VARCHAR(10), locale VARCHAR(2), sex VARCHAR(1), birthday DATE, settings TEXT, activity_at DATETIME, created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE events (id VARCHAR(15) PRIMARY KEY, title_ru VARCHAR(50), title_en VARCHAR(50), location VARCHAR(50), date DATETIME, cover_file_name VARCHAR(50), cover_file_ext VARCHAR(5), deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE events_users (id VARCHAR(15) PRIMARY KEY, event_id VARCHAR(15), user_id VARCHAR(15), adults INT, children INT, status VARCHAR(10), checkin_at DATETIME, created_at DATETIME, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE push_subscriptions (id VARCHAR(15) PRIMARY KEY, user_id VARCHAR(15))');

        $db->table('users')->insertBatch([
            ['id' => 'u1', 'name' => 'Anna', 'email' => 'anna@example.com', 'settings' => null],
            ['id' => 'u2', 'name' => "O'Neil", 'email' => 'oneil@example.com', 'settings' => '{"subscribe_newsletter": false}'],
        ]);
        $db->table('events')->insertBatch([
            ['id' => 'e1', 'title_ru' => 'One', 'deleted_at' => null],
            ['id' => 'e2', 'title_ru' => 'Two', 'deleted_at' => null],
            ['id' => 'e3', 'title_ru' => 'Deleted', 'deleted_at' => '2026-12-01 10:00:00'],
        ]);
        $db->table('events_users')->insertBatch([
            ['id' => 'b1', 'event_id' => 'e1', 'user_id' => 'u1', 'adults' => 1, 'children' => 0, 'status' => 'confirmed'],
            ['id' => 'b2', 'event_id' => 'e2', 'user_id' => 'u1', 'adults' => 1, 'children' => 0, 'status' => 'failed'],
            ['id' => 'b3', 'event_id' => 'e3', 'user_id' => 'u1', 'adults' => 1, 'children' => 0, 'status' => 'confirmed'],
        ]);
        $db->table('push_subscriptions')->insertBatch([['id' => 's1', 'user_id' => 'u1'], ['id' => 's2', 'user_id' => 'u1']]);
    }

    protected function tearDown(): void
    {
        $this->dropTables();

        parent::tearDown();
    }

    private function dropTables(): void
    {
        foreach (self::TABLES as $table) {
            Database::connect()->query('DROP TABLE IF EXISTS "' . $table . '"');
        }
    }

    public function testFailedBookingsAndDeletedEventsAreNotCounted(): void
    {
        $model = new UsersModel();
        $list  = array_column($model->getUsersList()['items'], null, 'id');

        $this->assertSame(1, $list['u1']['eventsCount']);
        $this->assertSame(2, $list['u1']['pushSubscriptionCount']);
        $this->assertSame(0, $list['u2']['eventsCount']);
        $this->assertSame(['e1'], array_column($model->getUserEvents('u1'), 'id'));
    }

    public function testSearchTakesAQuoteAsIs(): void
    {
        $this->assertSame(['u2'], array_column((new UsersModel())->getUsersList(search: "O'N")['items'], 'id'));
    }

    public function testCountsAgreeWithTheLists(): void
    {
        $model = new UsersModel();

        $this->assertSame(['u1'], array_column($model->getNewsletterSubscribers(), 'id'));
        $this->assertSame(1, $model->countNewsletterSubscribers());
        $this->assertSame(1, $model->countPushSubscribers());
    }
}
