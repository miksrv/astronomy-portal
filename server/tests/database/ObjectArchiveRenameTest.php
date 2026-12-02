<?php

use App\Libraries\ObjectArchiveNames;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\Mock\MockCache;
use Config\Database;
use Config\Services;
use Tests\Support\Database\TelescopeTables;

/**
 * Renaming an object to the archive's name renames it everywhere the portal keeps it.
 *
 * @internal
 */
final class ObjectArchiveRenameTest extends CIUnitTestCase
{
    use TelescopeTables;

    protected function setUp(): void
    {
        parent::setUp();
        Services::injectMock('cache', new MockCache());

        $this->createTelescopeTables();

        $db = Database::connect();

        foreach (['objects', 'objects_categories', 'photos_objects'] as $table) {
            $db->query('DROP TABLE IF EXISTS "' . $table . '"');
        }

        $db->query('CREATE TABLE objects (catalog_name VARCHAR(40) PRIMARY KEY, image_file VARCHAR(255) NULL, deleted_at DATETIME NULL)');
        $db->query('CREATE TABLE objects_categories (id VARCHAR(15) PRIMARY KEY, object_name VARCHAR(40), category_id INT)');
        $db->query('CREATE TABLE photos_objects (photo_id VARCHAR(15), object_id VARCHAR(40))');

        $db->table('objects')->insertBatch([
            ['catalog_name' => 'M42', 'image_file' => 'M42.png'],
            ['catalog_name' => 'M_31', 'image_file' => null],
        ]);
        $db->table('objects_categories')->insert(['id' => 'c1', 'object_name' => 'M42', 'category_id' => 3]);
        $db->table('photos_objects')->insert(['photo_id' => 'p1', 'object_id' => 'M42']);
        $db->query("INSERT INTO users (id, name, email) VALUES ('u1', 'Иван', 'ivan@example.com')");
    }

    public function testRenamesTheObjectItsCategoriesPhotosAndJobs(): void
    {
        $db = Database::connect();
        $db->table('telescope_jobs')->insert([
            'id' => 'j1', 'user_id' => 'u1', 'status' => 'pending', 'target_name' => 'M 42', 'object' => 'M42',
            'ra' => 83.8, 'dec' => -5.4, 'mode' => 'simple', 'plan' => '[]',
        ]);

        (new ObjectArchiveNames())->rename('M42', 'M_42');

        $this->assertSame('M_42.png', $db->table('objects')->where('catalog_name', 'M_42')->get()->getRowArray()['image_file']);
        $this->assertSame(0, $db->table('objects')->where('catalog_name', 'M42')->countAllResults());
        $this->assertSame('M_42', $db->table('objects_categories')->get()->getRowArray()['object_name']);
        $this->assertSame('M_42', $db->table('photos_objects')->get()->getRowArray()['object_id']);
        $this->assertSame('M_42', $db->table('telescope_jobs')->get()->getRowArray()['object']);
    }

    public function testACaseOnlyRenameIsNotRefusedAsTaken(): void
    {
        (new ObjectArchiveNames())->rename('M_31', 'm_31');

        $this->assertSame(1, Database::connect()->table('objects')->where('catalog_name', 'm_31')->countAllResults());
    }

    public function testATakenNameIsRefused(): void
    {
        $this->expectException(RuntimeException::class);

        (new ObjectArchiveNames())->rename('M42', 'M_31');
    }
}
