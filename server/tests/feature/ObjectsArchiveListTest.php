<?php

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;
use CodeIgniter\Test\Mock\MockCache;
use Config\Database;
use Config\Services;

/**
 * `GET /objects`: an object gets the archive's figures whatever the case of its name there — the
 * archive names an object after its most-used spelling, and the object's own page finds it without
 * case too. The archive's answer comes from the cache here, as it would for a day.
 *
 * @internal
 */
final class ObjectsArchiveListTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    protected function setUp(): void
    {
        parent::setUp();

        $db = Database::connect();

        foreach (['objects', 'objects_categories', 'photos_objects', 'photos'] as $table) {
            $db->query('DROP TABLE IF EXISTS "' . $table . '"');
        }

        $db->query('CREATE TABLE objects (catalog_name VARCHAR(40) PRIMARY KEY, title_en VARCHAR(255), title_ru VARCHAR(255), image_file VARCHAR(255) NULL, ra FLOAT, dec FLOAT, distance FLOAT NULL, magnitude FLOAT NULL, description_en TEXT NULL, description_ru TEXT NULL, fits_cloud_link VARCHAR(500) NULL, simbad_id VARCHAR(80) NULL, object_type VARCHAR(16) NULL, maj_axis FLOAT NULL, min_axis FLOAT NULL, aliases TEXT NULL, created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE objects_categories (id VARCHAR(15) PRIMARY KEY, object_name VARCHAR(40), category_id INT)');
        $db->query('CREATE TABLE photos_objects (photo_id VARCHAR(15), object_id VARCHAR(40))');
        $db->query('CREATE TABLE photos (id VARCHAR(15) PRIMARY KEY, date DATE, dir_name VARCHAR(50), file_name VARCHAR(50), file_ext VARCHAR(10), created_at DATETIME, deleted_at DATETIME NULL)');

        $db->table('objects')->insertBatch([
            ['catalog_name' => 'M_51', 'title_en' => 'Whirlpool', 'title_ru' => 'Водоворот', 'ra' => 202.4, 'dec' => 47.2],
            ['catalog_name' => 'M_1', 'title_en' => 'Crab', 'title_ru' => 'Краб', 'ra' => 83.6, 'dec' => 22.0],
        ]);

        $cache = new MockCache();
        $cache->save('archive_objects', ['at' => 1_700_000_000, 'value' => [
            'm_51' => [
                'statistic'  => ['frames' => 3, 'exposure' => 900.0],
                'filters'    => ['L' => ['frames' => 3, 'exposure' => 900.0]],
                'nights'     => 2,
                'firstNight' => '2024-03-15',
                'lastNight'  => '2024-04-02',
            ],
        ]], 3600);
        Services::injectMock('cache', $cache);
    }

    public function testAnObjectIsFoundInTheArchiveWithoutCase(): void
    {
        $result = $this->get('objects');
        $result->assertStatus(200);

        $data  = json_decode($result->getJSON(), true);
        $items = array_column($data['items'], null, 'name');

        $this->assertSame(3, $items['M_51']['statistic']['frames']);
        $this->assertSame(2, $items['M_51']['nights']);
        $this->assertSame('2024-04-02', $items['M_51']['lastNight']);
        $this->assertSame(0, $items['M_1']['nights']);
        $this->assertArrayNotHasKey('statistic', $items['M_1']);
        $this->assertSame('2023-11-14T22:13:20Z', $data['archiveUpdatedAt']);
    }

    public function testAnOldNameAnswersWithTheRenamedObject(): void
    {
        $db = Database::connect();
        $db->table('objects')->where('catalog_name', 'M_51')->update(['catalog_name' => 'M51']);

        // The site redirects when the name in the answer is not the one it asked for
        $result = $this->get('objects/M_51');
        $result->assertStatus(200);
        $this->assertSame('M51', json_decode($result->getJSON(), true)['name']);

        $this->get('objects/M_52')->assertStatus(404);
    }
}
