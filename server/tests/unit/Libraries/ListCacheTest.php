<?php

use App\Libraries\ListCache;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\Mock\MockCache;
use Config\Services;

/**
 * The public lists' cache entries dropped after a write.
 *
 * @internal
 */
final class ListCacheTest extends CIUnitTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Services::injectMock('cache', new MockCache());

        foreach (['objects_list_ru', 'objects_list_en', 'photos_list_abc', 'photos_list_footprints', 'archive_objects'] as $key) {
            Services::cache()->save($key, 1, 300);
        }
    }

    public function testForgetObjectsDropsOnlyTheCatalog(): void
    {
        ListCache::forgetObjects();

        $this->assertNull(Services::cache()->get('objects_list_ru'));
        $this->assertNull(Services::cache()->get('objects_list_en'));
        $this->assertSame(1, Services::cache()->get('photos_list_abc'));
        $this->assertSame(1, Services::cache()->get('archive_objects'));
    }

    public function testForgetPhotosDropsThePhotoListsAndTheCatalog(): void
    {
        ListCache::forgetPhotos();

        $this->assertNull(Services::cache()->get('objects_list_ru'));
        $this->assertNull(Services::cache()->get('photos_list_abc'));
        $this->assertNull(Services::cache()->get('photos_list_footprints'));
        $this->assertSame(1, Services::cache()->get('archive_objects'));
    }
}
