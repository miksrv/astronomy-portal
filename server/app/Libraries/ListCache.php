<?php

namespace App\Libraries;

use Config\Services;

/**
 * The app-cache entries of the public lists, dropped after a write that changes them: the
 * catalog (`objects_list_*`: per locale) and the photo lists (`photos_list_*`: per filter, and the
 * star map's `photos_list_footprints`). One place for the key patterns, so no write forgets one.
 */
final class ListCache
{
    /** After an object is created, changed, renamed or deleted */
    public static function forgetObjects(): void
    {
        Services::cache()->deleteMatching('objects_list_*');
    }

    /** After a photo changes: the photo lists, and the catalog, which shows each object's newest photo and the count */
    public static function forgetPhotos(): void
    {
        self::forgetObjects();
        Services::cache()->deleteMatching('photos_list_*');
    }
}
