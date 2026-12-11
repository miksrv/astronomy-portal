<?php

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;
use CodeIgniter\Test\Mock\MockCache;
use Config\Database;
use Config\Services;

/**
 * `GET /statistic/observatory`: the landing page's totals add up the catalog's objects the archive
 * has frames of (names matched without case), as the catalog does. An archive name without an
 * object, a deleted object and an object without frames don't count. The archive's answer comes
 * from the cache here, as it would for a day.
 *
 * @internal
 */
final class StatisticObservatoryTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    protected function setUp(): void
    {
        parent::setUp();

        $db = Database::connect();
        $db->query('DROP TABLE IF EXISTS "objects"');
        $db->query('CREATE TABLE objects (catalog_name VARCHAR(40) PRIMARY KEY, title_en VARCHAR(255), title_ru VARCHAR(255), created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');
        $db->table('objects')->insertBatch([
            ['catalog_name' => 'M51', 'title_en' => 'Whirlpool', 'title_ru' => 'Водоворот', 'deleted_at' => null],
            ['catalog_name' => 'M1', 'title_en' => 'Crab', 'title_ru' => 'Краб', 'deleted_at' => null],
            ['catalog_name' => 'NGC7000', 'title_en' => 'North America', 'title_ru' => 'Северная Америка', 'deleted_at' => null],
            ['catalog_name' => 'M42', 'title_en' => 'Orion', 'title_ru' => 'Орион', 'deleted_at' => '2026-01-01 00:00:00'],
        ]);

        $entry = static fn (int $frames, float $exposure): array => [
            'statistic'  => ['frames' => $frames, 'exposure' => $exposure],
            'filters'    => [],
            'nights'     => 1,
            'firstNight' => '2024-03-15',
            'lastNight'  => '2024-03-15',
        ];

        $cache = new MockCache();
        $cache->save('archive_objects', ['at' => 1_700_000_000, 'value' => [
            'm51'      => $entry(3, 900.0),
            'M1'       => $entry(2, 120.0),
            'M42'      => $entry(50, 5000.0),
            '_UNKNOWN' => $entry(7, 700.0),
        ]], 3600);
        Services::injectMock('cache', $cache);
    }

    public function testTheCatalogsObjectsWithFramesAreAddedUp(): void
    {
        $result = $this->get('statistic/observatory');

        $result->assertStatus(200);
        $result->assertJSONExact(['objects' => 2, 'frames' => 5, 'exposure' => 1020.0]);
    }
}
