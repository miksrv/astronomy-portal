<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Database;
use Config\Services;
use RuntimeException;

/**
 * Brings the names of the portal's objects to the ones the observatory's archive keeps its frames
 * under: the archive is read by name (`objects.catalog_name` = `frames.object`), so `M31` on the
 * portal sees nothing of `M_31` in the archive. `plan()` matches the names, `rename()` renames an
 * object everywhere the portal keeps its name. Used by `objects:archive-names`.
 */
class ObjectArchiveNames
{
    /**
     * The archive's name for frames without an object name. Never an object: no command creates or
     * renames to it, the object form refuses it (`isReserved()`).
     */
    public const UNKNOWN = '_UNKNOWN';

    /** Whether a name is the archive's placeholder for "no object" (any case) */
    public static function isReserved(string $name): bool
    {
        return strcasecmp(trim($name), self::UNKNOWN) === 0;
    }

    public function __construct(private readonly ?BaseConnection $db = null)
    {
    }

    /**
     * Whether a name can be an object's: what the object form and `POST /objects` accept (2 to 40
     * characters, no spaces), a single URL segment and not the archive's `_UNKNOWN`.
     */
    public static function isValidName(string $name): bool
    {
        $length = mb_strlen($name);

        return !self::isReserved($name) && $length >= 2 && $length <= 40 && !preg_match('~[\s/\\\\]~u', $name);
    }

    /**
     * A name reduced to what tells objects apart: `M_31`, `M 31`, `m31` and `M031` are all `M31`.
     */
    public static function key(string $name): string
    {
        $key = (string) preg_replace('/[^A-Z0-9]/', '', strtoupper($name));

        // Leading zeros of a catalog number: NGC0598 → NGC598
        return (string) preg_replace('/(?<=[A-Z])0+(?=\d)/', '', $key);
    }

    /**
     * TEMPORARY (4.19.0, remove after May 2027, with its use in `Objects::show()`): the object an
     * old name now belongs to — the only live object whose name differs from `$name` by separators,
     * case or leading zeros alone (`M_51` → `M51`). Null when there is none or more than one.
     */
    public static function renamedTo(string $name): ?string
    {
        $key = self::key($name);

        if ($key === '' || mb_strlen($name) > 40) {
            return null;
        }

        $found = [];

        foreach (Database::connect()->table('objects')->select('catalog_name')->where('deleted_at', null)->get()->getResultArray() as $row) {
            if (self::key((string) $row['catalog_name']) === $key) {
                $found[] = (string) $row['catalog_name'];
            }
        }

        return count($found) === 1 ? $found[0] : null;
    }

    /**
     * What to do with every portal object.
     *
     * @param list<string>          $portal  The portal's object names (deleted ones too).
     * @param list<string>          $archive The names the archive has frames under.
     * @param array<string, string> $map     Renames given by hand, old => new; they win over the match.
     * @return array{same: list<string>, rename: array<string, string>, ambiguous: array<string, list<string>>,
     *               conflict: array<string, string>, missing: list<string>, invalid: array<string, string>}
     */
    public static function plan(array $portal, array $archive, array $map = []): array
    {
        $plan    = ['same' => [], 'rename' => [], 'ambiguous' => [], 'conflict' => [], 'missing' => [], 'invalid' => []];
        // Without case, as the database compares names
        $taken   = array_fill_keys(array_map('mb_strtolower', $portal), true);
        $inArchive = array_fill_keys($archive, true);
        $byKey   = [];

        foreach ($archive as $name) {
            $byKey[self::key($name)][] = $name;
        }

        foreach ($portal as $name) {
            if (isset($map[$name])) {
                $target = $map[$name];
            } elseif (isset($inArchive[$name])) {
                $plan['same'][] = $name;

                continue;
            } else {
                $candidates = $byKey[self::key($name)] ?? [];

                if (count($candidates) > 1) {
                    $plan['ambiguous'][$name] = $candidates;

                    continue;
                }

                if (!$candidates) {
                    $plan['missing'][] = $name;

                    continue;
                }

                $target = $candidates[0];
            }

            if ($target === $name) {
                $plan['same'][] = $name;
            } elseif (!self::isValidName($target)) {
                // The form could never save the object again; the archive's name is fixed there
                $plan['invalid'][$name] = $target;
            } elseif (mb_strtolower($target) !== mb_strtolower($name) && isset($taken[mb_strtolower($target)])) {
                // Another object already has that name: a person decides which one is right
                $plan['conflict'][$name] = $target;
            } else {
                $plan['rename'][$name]            = $target;
                $taken[mb_strtolower($target)] = true;
            }
        }

        return $plan;
    }

    /**
     * Renames an object: the object row (a deleted one too), its categories, its photos, the
     * telescope jobs aimed at it and its star-map picture `<name>.png`. One transaction for the
     * rows; the picture is moved after it.
     */
    public function rename(string $from, string $to): void
    {
        $db = $this->db ?? Database::connect();

        // Another row: on MariaDB names compare without case, so `m_31` → `M_31` finds itself
        if ($db->table('objects')->where('catalog_name', $to)->where('catalog_name !=', $from)->countAllResults() > 0) {
            throw new RuntimeException("{$to} is taken by another object");
        }

        $object = $db->table('objects')->where('catalog_name', $from)->get()->getRowArray();

        if (!$object) {
            throw new RuntimeException("{$from}: no such object");
        }

        $oldImage = $object['image_file'] ?? null;
        $newImage = $oldImage === $from . '.png' ? $to . '.png' : $oldImage;

        try {
            $db->transException(true)->transStart();

            // The object first: `photos_objects` has a foreign key to it (ON UPDATE CASCADE on MariaDB)
            $db->table('objects')->where('catalog_name', $from)->update(['catalog_name' => $to, 'image_file' => $newImage]);
            $db->table('objects_categories')->where('object_name', $from)->update(['object_name' => $to]);
            $db->table('photos_objects')->where('object_id', $from)->update(['object_id' => $to]);

            if ($db->tableExists('telescope_jobs')) {
                $db->table('telescope_jobs')->where('object', $from)->update(['object' => $to]);
            }

            $db->transComplete();
        } finally {
            // The flag stays on the shared connection otherwise
            $db->transException(false);
        }

        if ($newImage !== $oldImage && is_file(UPLOAD_STAR_MAPS . $oldImage) && !is_file(UPLOAD_STAR_MAPS . $newImage)) {
            rename(UPLOAD_STAR_MAPS . $oldImage, UPLOAD_STAR_MAPS . $newImage);
        }

        $cache = Services::cache();
        $cache->deleteMatching('objects_list_*');
        $cache->deleteMatching('photos_list_*');
    }
}
