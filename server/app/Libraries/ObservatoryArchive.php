<?php

namespace App\Libraries;

use Config\ObservatoryArchive as ArchiveConfig;
use Config\Services;
use RuntimeException;

/**
 * The observatory's FITS archive as the portal shows it: the objects' statistics, an object's
 * frames and optical train, the observing nights — read from observatory-api and turned into the
 * portal's shapes (filters as the site's letters `L`, `R`, `H`…, camelCase).
 *
 * Every answer is cached for a day (`ObservatoryArchive::CACHE_SECONDS`): the first request after
 * that asks the archive again. A copy of the last good answer is kept without an expiry; when the
 * archive fails (down, slow, no key, a 404 or a body of the wrong shape) that copy is served and
 * the archive is marked down for `RETRY_SECONDS` — one mark for every request, so a crawler going
 * through the object pages never waits on a dead archive once per page. With no copy at all the
 * page gets the empty value — an object without frames — never an error. An empty list of objects
 * or nights where a full one was cached counts as a failure too (a half-deployed archive).
 * `system:cron` refreshes the catalog's and the nights' answers before they expire (`warm()`).
 */
class ObservatoryArchive
{
    private const CACHE_PREFIX = 'archive_';

    /** Set for `RETRY_SECONDS` after a failed call: nobody asks the archive meanwhile */
    private const DOWN_KEY = 'archive_down';

    /** Whether an answer of this instance was the stale copy or the empty value */
    private bool $failed = false;

    /** Unix time the oldest answer this instance returned was fetched from the archive */
    private ?int $fetchedAt = null;

    public function __construct(private readonly ObservatoryArchiveClient $client = new ObservatoryArchiveClient())
    {
    }

    /**
     * Every object the archive has light frames of, keyed by its name there (= `objects.catalog_name`).
     *
     * @return array<string, array{statistic: array{frames: int, exposure: float}, filters: array<string, array{frames: int, exposure: float}>, nights: int, firstNight: ?string, lastNight: ?string}>
     */
    public function objects(): array
    {
        return $this->remember('objects', function (): array {
            $data   = $this->client->get('stats/objects', ['tz' => ArchiveConfig::TIMEZONE]);
            $result = [];

            foreach (self::rows($data, 'stats/objects') as $row) {
                $name = (string) ($row['object'] ?? '');

                if ($name !== '') {
                    $result[$name] = self::summary($row, (array) ($row['by_filter'] ?? []));
                }
            }

            return $result;
        }, [], true);
    }

    /**
     * `objects()` keyed by the name in lower case: the catalog finds an object in the archive
     * without case — the archive names an object after its most-used spelling, which may differ
     * from the catalog's by case alone.
     *
     * @return array<string, array{statistic: array{frames: int, exposure: float}, filters: array<string, array{frames: int, exposure: float}>, nights: int, firstNight: ?string, lastNight: ?string}>
     */
    public function objectsByLowerName(): array
    {
        $byName = [];

        foreach ($this->objects() as $name => $entry) {
            $byName[mb_strtolower((string) $name)] = $entry;
        }

        return $byName;
    }

    /** Whether something this instance returned is not the archive's fresh answer (it failed) */
    public function failed(): bool
    {
        return $this->failed;
    }

    /**
     * When the oldest answer this instance returned was fetched from the archive (Unix time);
     * null when nothing came from it at all. Tells an editor how old the figures on a page are.
     */
    public function fetchedAt(): ?int
    {
        return $this->fetchedAt;
    }

    /**
     * One object: the summary of `objects()` plus `optics`, the optical train most of its frames
     * were taken with. Null when the archive has no light frames of it.
     *
     * @return array{statistic: array, filters: array, nights: int, firstNight: ?string, lastNight: ?string, optics: ?array}|null
     */
    public function object(string $name): ?array
    {
        return $this->remember('object_' . self::nameKey($name), function () use ($name): ?array {
            // The name as a query parameter: a path segment can't carry `/`, `(` or `+` (comets, `Haumea_(2003_EL61)`)
            $data = $this->client->get('stats/object', ['name' => $name, 'tz' => ArchiveConfig::TIMEZONE], true);

            if ($data === null) {
                return null;
            }

            $result           = self::summary((array) ($data['summary'] ?? []), (array) ($data['by_filter'] ?? []));
            $result['optics'] = self::optics($data['optics'] ?? null);

            return $result;
        }, null);
    }

    /**
     * The light frames of an object, oldest first — what the object's observing log groups into nights.
     *
     * @return list<array{time: string, filter: string, exposure: float, gain: ?int, offset: ?int, ccdTemp: ?float, fileName: ?string}>
     */
    public function frames(string $name): array
    {
        return $this->remember('frames_' . self::nameKey($name), function () use ($name): array {
            helper('filters');

            $frames = [];
            $offset = 0;

            // A page at a time until `total`; the cap only guards against an archive that never stops
            for ($page = 0; $page < 100; $page++) {
                $data  = $this->client->get('frames', [
                    'object' => $name,
                    'light'  => 1,
                    'view'   => 'compact',
                    'limit'  => ArchiveConfig::PAGE_SIZE,
                    'offset' => $offset,
                ]);
                $items = self::rows($data, 'frames');

                foreach ($items as $item) {
                    if (empty($item['obs_time'])) {
                        continue;
                    }

                    $frames[] = [
                        'time'     => self::isoTime((string) $item['obs_time']),
                        'filter'   => mappingFilters((string) ($item['filter'] ?? '')),
                        'exposure' => (float) ($item['exptime'] ?? 0),
                        'gain'     => isset($item['gain']) ? (int) $item['gain'] : null,
                        'offset'   => isset($item['offset']) ? (int) $item['offset'] : null,
                        'ccdTemp'  => isset($item['sensor_temp']) ? round((float) $item['sensor_temp'], 1) : null,
                        'fileName' => isset($item['filename']) ? (string) $item['filename'] : null,
                    ];
                }

                $offset += count($items);

                if ($items === [] || $offset >= (int) ($data['total'] ?? 0)) {
                    break;
                }
            }

            return $frames;
        }, []);
    }

    /**
     * Every observing night with frames, newest first: exposure, frames and the objects shot.
     *
     * @return list<array{night: string, frames: int, exposure: float, objects: list<string>}>
     */
    public function nights(): array
    {
        return $this->remember('nights', function (): array {
            $data   = $this->client->get('stats/nights', ['tz' => ArchiveConfig::TIMEZONE]);
            $result = [];

            foreach (self::rows($data, 'stats/nights') as $row) {
                if (empty($row['night'])) {
                    continue;
                }

                $result[] = [
                    'night'    => (string) $row['night'],
                    'frames'   => (int) ($row['total_frames'] ?? 0),
                    'exposure' => (float) ($row['total_exposure_sec'] ?? 0),
                    'objects'  => array_values(array_filter(array_map(
                        static fn ($object) => (string) ($object['object'] ?? ''),
                        (array) ($row['objects'] ?? [])
                    ), static fn ($name) => $name !== '')),
                ];
            }

            usort($result, static fn ($a, $b) => strcmp($b['night'], $a['night']));

            return $result;
        }, [], true);
    }

    /** How long before a cached answer expires `warm()` fetches it again */
    public const WARM_MARGIN_SECONDS = 3600;

    /**
     * For `system:cron`: fetches the catalog's and the nights' answers again in the last hour
     * before they expire, so no visitor's request waits on the archive for them. Every other run
     * finds them fresh and does nothing; while the archive is marked down it is left alone (the
     * requests keep the cached or the last good answer). Returns the keys it refreshed.
     *
     * @return list<string>
     */
    public function warm(): array
    {
        $cache = Services::cache();

        if ($cache->get(self::DOWN_KEY) !== null) {
            return [];
        }

        $refreshed = [];

        foreach (['objects' => fn () => $this->objects(), 'nights' => fn () => $this->nights()] as $name => $load) {
            $key    = self::CACHE_PREFIX . $name;
            $cached = $cache->get($key);
            $at     = is_array($cached) ? (int) ($cached['at'] ?? 0) : 0;

            if ($at > time() - (ArchiveConfig::CACHE_SECONDS - self::WARM_MARGIN_SECONDS)) {
                continue;
            }

            // A miss makes remember() ask the archive; a failure there serves the last good answer
            $cache->delete($key);
            $load();
            $refreshed[] = $name;
        }

        return $refreshed;
    }

    /**
     * A cached answer, or `$fetch()` cached for a day. While the archive is marked down, or when
     * `$fetch` fails, the last good answer (or `$empty`) is served. `$emptyIsSuspect`: an empty
     * answer where the last good one was not empty is a failure, not news.
     */
    private function remember(string $key, callable $fetch, mixed $empty, bool $emptyIsSuspect = false): mixed
    {
        $cache  = Services::cache();
        $key    = self::CACHE_PREFIX . $key;
        // Wrapped, so that a cached null ("no frames") is told from a miss
        $cached = $cache->get($key);

        if (is_array($cached) && array_key_exists('value', $cached)) {
            $this->seen($cached['at'] ?? null);

            return $cached['value'];
        }

        $stale  = $cache->get($key . '_last');
        $hasLast = is_array($stale) && array_key_exists('value', $stale);
        $last   = $hasLast ? $stale['value'] : $empty;

        if ($cache->get(self::DOWN_KEY) !== null) {
            $this->failed = true;
            $this->seen($hasLast ? ($stale['at'] ?? null) : null);

            return $last;
        }

        try {
            $value = $fetch();

            if ($emptyIsSuspect && $value === [] && !empty($last)) {
                throw new RuntimeException("observatory-api: an empty answer for {$key}, the last one was not");
            }
        } catch (\Throwable $e) {
            // A body of the wrong shape (a TypeError) is a failure like a dead archive
            log_message('warning', 'observatory-api: {message}', ['message' => $e->getMessage()]);

            $cache->save(self::DOWN_KEY, 1, ArchiveConfig::RETRY_SECONDS);
            $this->failed = true;
            $this->seen($hasLast ? ($stale['at'] ?? null) : null);

            return $last;
        }

        $entry = ['value' => $value, 'at' => time()];

        $cache->save($key, $entry, ArchiveConfig::CACHE_SECONDS);
        // No expiry: the copy served while the archive is down
        $cache->save($key . '_last', $entry, 0);
        $this->seen($entry['at']);

        return $value;
    }

    /** An object's name as a part of a cache key: any name (`C/2023 A3`) in characters a key may have */
    private static function nameKey(string $name): string
    {
        return hash('sha256', $name);
    }

    /** Keeps the oldest fetch time of what this instance returned */
    private function seen(mixed $at): void
    {
        if (is_int($at)) {
            $this->fetchedAt = $this->fetchedAt === null ? $at : min($this->fetchedAt, $at);
        }
    }

    /**
     * The `data` list of an answer; anything else is a failure, never "nothing".
     *
     * @return list<array<string, mixed>>
     */
    private static function rows(?array $answer, string $path): array
    {
        $rows = $answer['data'] ?? null;

        if (!is_array($rows) || !array_is_list($rows)) {
            throw new RuntimeException("observatory-api: no data list in the answer of {$path}");
        }

        return array_values(array_filter($rows, 'is_array'));
    }

    /**
     * The archive's totals and per-filter rows in the portal's shape. Filters the site has no
     * letter for are added up under `N`, as before.
     */
    private static function summary(array $totals, array $byFilter): array
    {
        helper('filters');

        $filters = [];

        foreach ($byFilter as $row) {
            $letter = mappingFilters((string) ($row['filter'] ?? ''));

            $filters[$letter] ??= ['frames' => 0, 'exposure' => 0.0];
            $filters[$letter]['frames']   += (int) ($row['frame_count'] ?? 0);
            $filters[$letter]['exposure'] += (float) ($row['total_exposure_sec'] ?? 0);
        }

        return [
            'statistic'  => [
                'frames'   => (int) ($totals['total_frames'] ?? 0),
                'exposure' => (float) ($totals['total_exposure_sec'] ?? 0),
            ],
            'filters'    => $filters,
            'nights'     => (int) ($totals['nights'] ?? 0),
            'firstNight' => isset($totals['first_night']) ? (string) $totals['first_night'] : null,
            'lastNight'  => isset($totals['last_night']) ? (string) $totals['last_night'] : null,
        ];
    }

    /**
     * The archive's optical train in the shape `client/utils/optics.ts` reads.
     *
     * @return array{focalLength: ?int, aperture: ?int, pixelSize: ?float, width: ?int, height: ?int, binning: ?int, scale: ?float, frames: int}|null
     */
    private static function optics(mixed $optics): ?array
    {
        if (!is_array($optics)) {
            return null;
        }

        $int   = static fn (string $key): ?int => isset($optics[$key]) ? (int) $optics[$key] : null;
        $float = static fn (string $key): ?float => isset($optics[$key]) ? (float) $optics[$key] : null;

        return [
            'focalLength' => $int('focal_length_mm'),
            'aperture'    => $int('aperture_mm'),
            'pixelSize'   => $float('pixel_size_um'),
            'width'       => $int('width_px'),
            'height'      => $int('height_px'),
            'binning'     => $int('binning'),
            'scale'       => $float('scale_arcsec_px'),
            'frames'      => (int) ($optics['frames'] ?? 0),
        ];
    }

    /** `2024-03-15T22:01:34Z` whatever UTC form the archive sends (`2024-03-15 22:01:34` too) */
    private static function isoTime(string $time): string
    {
        $time = str_replace(' ', 'T', trim($time));

        return preg_match('/(Z|[+-]\d{2}:?\d{2})$/', $time) ? $time : $time . 'Z';
    }
}
