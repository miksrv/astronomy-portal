<?php

namespace App\Models;

use App\Entities\PhotoAstrometryEntity;
use CodeIgniter\I18n\Time;

/**
 * PhotosAstrometryModel
 *
 * The plate solve of each photo (`photos_astrometry`, one row per photo, keyed by `photo_id`):
 * `enqueue()` starts one (`pending`), `AstrometrySolver::step()` moves it through `solving` to
 * `success` or `failed` and stores the result here.
 */
class PhotosAstrometryModel extends ApplicationBaseModel
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_SOLVING = 'solving';
    public const STATUS_SUCCESS = 'success';
    public const STATUS_FAILED  = 'failed';

    /**
     * Cache key of the star map's list of frames (`Photos::footprints()`). Named `photos_list_*`
     * so every photo write drops it with the photo list; the solve's own turns drop it here.
     */
    public const FOOTPRINTS_CACHE_KEY = 'photos_list_footprints';

    protected $table            = 'photos_astrometry';
    protected $primaryKey       = 'photo_id';
    protected $useAutoIncrement = false;
    protected $returnType       = PhotoAstrometryEntity::class;
    protected $useSoftDeletes   = false;
    protected $protectFields    = true;

    protected $allowedFields = [
        'photo_id',
        'status',
        'error',
        'submission_id',
        'job_id',
        'solved_width',
        'solved_height',
        'ra',
        'dec',
        'radius',
        'pixscale',
        'orientation',
        'parity',
        'wcs',
        'annotations',
        'solved_at',
    ];

    protected $useTimestamps = true;
    protected $createdField  = 'created_at';
    protected $updatedField  = 'updated_at';

    /**
     * Starts a solve: a new row, or an existing one back to `pending`. On a plain re-solve the
     * previous result stays until the new one arrives; with `$reset` (the picture was replaced)
     * it is cleared, since it describes pixels that no longer exist.
     */
    public function enqueue(string $photoId, bool $reset = false): void
    {
        if ($this->find($photoId)) {
            $data = ['status' => self::STATUS_PENDING, 'error' => null];

            if ($reset) {
                $data += [
                    'submission_id' => null,
                    'job_id'        => null,
                    'solved_width'  => null,
                    'solved_height' => null,
                    'ra'            => null,
                    'dec'           => null,
                    'radius'        => null,
                    'pixscale'      => null,
                    'orientation'   => null,
                    'parity'        => null,
                    'wcs'           => null,
                    'annotations'   => null,
                    'solved_at'     => null,
                ];
            }

            $this->update($photoId, $data);
            // A photo being solved again leaves the star map until it has its new place
            $this->dropFootprintsCache();

            return;
        }

        $this->insert(['photo_id' => $photoId, 'status' => self::STATUS_PENDING]);
    }

    /**
     * The list of frames changes whenever a solve starts over or ends, whoever drives it (the
     * editor's browser or `photos:solve`). A cache that cannot be reached must not fail a solve.
     */
    private function dropFootprintsCache(): void
    {
        try {
            \Config\Services::cache()->delete(self::FOOTPRINTS_CACHE_KEY);
        } catch (\Throwable $e) {
            log_message('warning', 'Footprints cache not dropped: {message}', ['message' => $e->getMessage()]);
        }
    }

    /**
     * The oldest photos with a solve under way, for `photos:solve`
     *
     * @return PhotoAstrometryEntity[]
     */
    public function getPending(int $limit): array
    {
        return $this->whereIn('status', [self::STATUS_PENDING, self::STATUS_SOLVING])
            ->orderBy('updated_at', 'ASC')
            ->findAll($limit);
    }

    /**
     * Photos that have no row at all (never solved), for the first run over the archive
     *
     * @return string[] Photo ids
     */
    public function getUnqueuedPhotoIds(): array
    {
        $rows = $this->db->table('photos')
            ->select('photos.id')
            ->join($this->table, "{$this->table}.photo_id = photos.id", 'left')
            ->where("{$this->table}.photo_id IS NULL")
            ->where('photos.deleted_at IS NULL')
            ->get()
            ->getResultArray();

        return array_column($rows, 'id');
    }

    /**
     * The solved photos as frames on the sky, for the star map (`GET /photos/footprints`): where
     * each picture sits and how it is turned, without the heavy parts of the solve (the SIP
     * polynomials, the annotations). Newest photo first.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getFootprints(): array
    {
        $rows = $this->db->table($this->table)
            ->select("photos.id, photos.date, photos.dir_name, photos.file_name, photos.file_ext, {$this->table}.wcs, {$this->table}.solved_width, {$this->table}.solved_height")
            ->join('photos', "photos.id = {$this->table}.photo_id")
            ->where("{$this->table}.status", self::STATUS_SUCCESS)
            ->where("{$this->table}.wcs IS NOT NULL")
            ->where('photos.deleted_at IS NULL')
            ->orderBy('photos.date', 'DESC')
            ->orderBy('photos.id', 'DESC')
            ->get()
            ->getResultArray();

        if (empty($rows)) {
            return [];
        }

        $objects = [];
        $links   = $this->db->table('photos_objects')
            ->select('photo_id, object_id')
            ->whereIn('photo_id', array_column($rows, 'id'))
            ->orderBy('object_id', 'ASC')
            ->get()
            ->getResultArray();

        foreach ($links as $link) {
            $objects[$link['photo_id']][] = $link['object_id'];
        }

        $footprints = [];

        foreach ($rows as $row) {
            $footprint = self::formatFootprint($row, $objects[$row['id']] ?? []);

            if ($footprint !== null) {
                $footprints[] = $footprint;
            }
        }

        return $footprints;
    }

    /**
     * One row of getFootprints() in the API's shape, or null when its WCS cannot place a frame
     * (a broken JSON, a missing matrix, a zero size)
     *
     * @param array    $row     `id`, `date`, `dir_name`, `file_name`, `file_ext`, `wcs` (JSON),
     *                          `solved_width`, `solved_height`
     * @param string[] $objects Names of the objects on the photo
     */
    public static function formatFootprint(array $row, array $objects): ?array
    {
        $wcs = is_string($row['wcs'] ?? null) ? json_decode($row['wcs'], true) : ($row['wcs'] ?? null);

        $width  = (int) ($row['solved_width'] ?? 0);
        $height = (int) ($row['solved_height'] ?? 0);

        if (!is_array($wcs) || $width <= 0 || $height <= 0) {
            return null;
        }

        $crval = self::numbers($wcs['crval'] ?? null, 2);
        $crpix = self::numbers($wcs['crpix'] ?? null, 2);
        $cd    = is_array($wcs['cd'] ?? null) && count($wcs['cd']) === 2
            ? [self::numbers($wcs['cd'][0] ?? null, 2), self::numbers($wcs['cd'][1] ?? null, 2)]
            : null;

        if ($crval === null || $crpix === null || $cd === null || $cd[0] === null || $cd[1] === null) {
            return null;
        }

        // A matrix that cannot be inverted places nothing
        if (abs($cd[0][0] * $cd[1][1] - $cd[0][1] * $cd[1][0]) < 1e-18) {
            return null;
        }

        return [
            'photoId'  => (string) $row['id'],
            'date'     => $row['date'] ?? null,
            'objects'  => array_values($objects),
            'dirName'  => $row['dir_name'] ?? null,
            'fileName' => $row['file_name'] ?? null,
            'fileExt'  => $row['file_ext'] ?? null,
            'width'    => $width,
            'height'   => $height,
            'crval'    => $crval,
            'crpix'    => $crpix,
            'cd'       => $cd,
        ];
    }

    /**
     * A list of exactly `$count` finite numbers as floats, or null
     *
     * @return float[]|null
     */
    private static function numbers(mixed $value, int $count): ?array
    {
        if (!is_array($value) || count($value) !== $count) {
            return null;
        }

        $numbers = [];

        foreach (array_values($value) as $item) {
            if (!is_numeric($item) || !is_finite((float) $item)) {
                return null;
            }

            $numbers[] = (float) $item;
        }

        return $numbers;
    }

    /** The file went to the service: the solve is on its way, in this file's pixels */
    public function saveSubmission(string $photoId, int $submissionId, int $width, int $height): void
    {
        $this->update($photoId, [
            'status'        => self::STATUS_SOLVING,
            'submission_id' => $submissionId,
            'job_id'        => null,
            'solved_width'  => $width,
            'solved_height' => $height,
            'error'         => null,
        ]);
    }

    public function saveJob(string $photoId, int $jobId): void
    {
        $this->update($photoId, ['job_id' => $jobId]);
    }

    public function markFailed(string $photoId, string $error): void
    {
        $this->update($photoId, [
            'status' => self::STATUS_FAILED,
            'error'  => mb_substr($error, 0, 255),
        ]);
        $this->dropFootprintsCache();
    }

    /**
     * Stores a successful solve
     *
     * @param array $calibration `ra`, `dec`, `radius`, `pixscale`, `orientation`, `parity`
     *                           as the service returns them
     * @param array $wcs         The parsed WCS header (AstrometryClient::parseWcsHeader)
     * @param array $annotations The service's annotations, as returned
     */
    public function saveSolution(string $photoId, int $jobId, array $calibration, array $wcs, array $annotations): void
    {
        $this->update($photoId, [
            'status'      => self::STATUS_SUCCESS,
            'error'       => null,
            'job_id'      => $jobId,
            'ra'          => $calibration['ra'] ?? null,
            'dec'         => $calibration['dec'] ?? null,
            'radius'      => $calibration['radius'] ?? null,
            'pixscale'    => $calibration['pixscale'] ?? null,
            'orientation' => $calibration['orientation'] ?? null,
            'parity'      => isset($calibration['parity']) ? (int) $calibration['parity'] : null,
            'wcs'         => json_encode($wcs),
            'annotations' => json_encode($annotations),
            'solved_at'   => Time::now('UTC')->format('Y-m-d H:i:s'),
        ]);
        $this->dropFootprintsCache();
    }
}
