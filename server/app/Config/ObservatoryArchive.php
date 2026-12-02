<?php

namespace Config;

/**
 * observatory-api, the archive of the observatory's FITS frames: the portal reads the objects'
 * statistics, the frames and the observing nights from it. Every call needs a key, so only the
 * backend calls it — with a read-only key (`php spark pipeline:create portal --reader` on the
 * archive's host) in `observatoryApi.key`. The answers are cached for a day (`CACHE_SECONDS`).
 */
class ObservatoryArchive
{
    public const BASE_URL = 'https://observatory.miksoft.pro';

    /** How long an answer of the archive is kept: new frames arrive once a night */
    public const CACHE_SECONDS = 86400;

    /** After a failed call the archive is left alone this long: the last good answer is served */
    public const RETRY_SECONDS = 600;

    /** Seconds: a page never waits long for the archive */
    public const TIMEOUT = 5;

    /** The observatory's offset from UTC: a night runs from local noon to the next local noon */
    public const TIMEZONE = '+05:00';

    /** Frames per request; the archive caps a page at 1000 */
    public const PAGE_SIZE = 1000;

    public static function baseUrl(): string
    {
        return rtrim((string) (getenv('observatoryApi.baseURL') ?: self::BASE_URL), '/');
    }

    public static function key(): string
    {
        return (string) getenv('observatoryApi.key');
    }
}
