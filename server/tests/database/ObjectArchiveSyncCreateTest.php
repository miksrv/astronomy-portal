<?php

use App\Libraries\ObjectArchiveSync;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\Mock\MockCache;
use Config\Database;
use Config\Services;

/**
 * A drafted object is stored with its categories; a taken name — a deleted object's too — is refused.
 *
 * @internal
 */
final class ObjectArchiveSyncCreateTest extends CIUnitTestCase
{
    private const DRAFT = [
        'row' => [
            'catalog_name' => 'M_106', 'title_ru' => 'M 106', 'title_en' => 'M 106', 'ra' => 184.74, 'dec' => 47.304,
            'simbad_id' => 'M 106', 'object_type' => 'Sy2', 'aliases' => '["NGC 4258"]', 'simbad_checked_at' => '2026-12-01 10:00:00',
        ],
        'categories' => [1],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Services::injectMock('cache', new MockCache());

        $db = Database::connect();

        foreach (['objects', 'objects_categories'] as $table) {
            $db->query('DROP TABLE IF EXISTS "' . $table . '"');
        }

        $db->query('CREATE TABLE objects (catalog_name VARCHAR(40) PRIMARY KEY, title_en VARCHAR(255), title_ru VARCHAR(255), ra FLOAT, dec FLOAT, magnitude FLOAT NULL, '
            . 'simbad_id VARCHAR(80) NULL, object_type VARCHAR(16) NULL, maj_axis FLOAT NULL, min_axis FLOAT NULL, aliases TEXT NULL, simbad_checked_at DATETIME NULL, '
            . 'created_at DATETIME, updated_at DATETIME, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE objects_categories (id VARCHAR(15) PRIMARY KEY, object_name VARCHAR(40), category_id INT)');
    }

    public function testStoresTheObjectWithItsCategories(): void
    {
        (new ObjectArchiveSync())->create(self::DRAFT);

        $db  = Database::connect();
        $row = $db->table('objects')->where('catalog_name', 'M_106')->get()->getRowArray();

        $this->assertSame('M 106', $row['title_ru']);
        $this->assertSame('Sy2', $row['object_type']);
        $this->assertEqualsWithDelta(184.74, (float) $row['ra'], 0.001);
        $this->assertNotNull($row['created_at']);
        $this->assertSame(1, (int) $db->table('objects_categories')->where('object_name', 'M_106')->get()->getRowArray()['category_id']);
    }

    public function testADeletedObjectsNameIsNotTakenAgain(): void
    {
        Database::connect()->table('objects')->insert(['catalog_name' => 'M_106', 'title_en' => 'x', 'title_ru' => 'x', 'ra' => 1, 'dec' => 1, 'deleted_at' => '2026-01-01 00:00:00']);

        $this->expectException(RuntimeException::class);

        (new ObjectArchiveSync())->create(self::DRAFT);
    }
}
