<?php

namespace App\Libraries;

use App\Models\ObjectCategoryModel;
use App\Models\ObjectsModel;
use CodeIgniter\I18n\Time;
use Config\Database;
use Config\ObservatoryArchive as ArchiveConfig;
use Config\Services;
use RuntimeException;

/**
 * Keeps the catalog in step with the observatory's archive: what the archive has frames of and the
 * catalog no object for (`plan()`), an object made for such a name from SIMBAD and the archive
 * (`draft()`, `create()`), and what the existing objects still lack. Used by `objects:archive-sync`.
 *
 * A new object gets the archive's name, a title (the name as people write it), SIMBAD's position,
 * type, size, aliases and magnitude, and a category from the SIMBAD type. When SIMBAD doesn't know
 * the name (a comet, a minor planet) or means something elsewhere in the sky, the position is the
 * centre of the object's latest frame. The description is left to an editor.
 */
class ObjectArchiveSync
{
    /** `categories.id` of the seeded categories (CategoriesSeeder) */
    public const CATEGORY_GALAXY    = 1;
    public const CATEGORY_NEBULA    = 2;
    public const CATEGORY_STAR      = 3;
    public const CATEGORY_BINARY    = 4;
    public const CATEGORY_CLUSTER   = 5;
    public const CATEGORY_SUPERNOVA = 6;
    public const CATEGORY_COMET     = 8;
    public const CATEGORY_QUASAR    = 14;
    public const CATEGORY_PULSAR    = 15;
    public const CATEGORY_PROTOSTAR = 16;
    public const CATEGORY_BROWN     = 17;
    public const CATEGORY_WHITE     = 18;

    /** SIMBAD's short object types by category; anything else is decided by `categoryFor()`'s suffix rule */
    private const TYPE_CATEGORIES = [
        self::CATEGORY_NEBULA    => ['HII', 'PN', 'SNR', 'RNe', 'DNe', 'GNe', 'ISM', 'EmO', 'Cld', 'MoC', 'sh', 'bub', 'HH', 'SFR', 'glb', 'cor', 'CGb', 'HVC', 'PoC', 'out', 'of?'],
        self::CATEGORY_CLUSTER   => ['OpC', 'GlC', 'Cl*', 'As*', 'St*', 'MGr'],
        self::CATEGORY_SUPERNOVA => ['SN*'],
        self::CATEGORY_QUASAR    => ['QSO'],
        self::CATEGORY_PULSAR    => ['Psr'],
        self::CATEGORY_PROTOSTAR => ['Y*O', 'TT*', 'Or*', 'Ae*'],
        self::CATEGORY_BROWN     => ['BD*'],
        self::CATEGORY_WHITE     => ['WD*'],
        self::CATEGORY_BINARY    => ['**', 'SB*', 'EB*', 'El*', 'XB*', 'LXB', 'HXB', 'CV*'],
        self::CATEGORY_GALAXY    => [
            'G', 'GiG', 'GiC', 'GiP', 'BiC', 'IG', 'PaG', 'SBG', 'bCG', 'LSB', 'AGN', 'LIN', 'SyG', 'Sy1', 'Sy2',
            'H2G', 'EmG', 'rG', 'BLL', 'Bla', 'GrG', 'CGG', 'ClG', 'PCG', 'SCG',
        ],
    ];

    public function __construct(
        private readonly ObservatoryArchiveClient $archive = new ObservatoryArchiveClient(),
        private readonly SimbadClient $simbad = new SimbadClient(),
    ) {
    }

    /**
     * The category of a new object: from SIMBAD's type, or — without one — a comet by its name
     * (`C/2023 A3`, `C_2020_R4_ATLAS`, `12P_Pons-Brooks`). Null when neither tells.
     */
    public static function categoryFor(?string $type, string $name): ?int
    {
        if ($type !== null && $type !== '') {
            foreach (self::TYPE_CATEGORIES as $category => $types) {
                if (in_array($type, $types, true)) {
                    return $category;
                }
            }

            // The rest of SIMBAD's stars end with `*` (`PM*`, `V*`, `No*`…), of its galaxies with `G`
            if (str_ends_with($type, '*')) {
                return self::CATEGORY_STAR;
            }

            return str_ends_with($type, 'G') ? self::CATEGORY_GALAXY : null;
        }

        return preg_match('~^(?:[CPDX][/_ ]\d{4}[ _][A-Z]|\d{1,3}[PD](?:[/_ -]|$))~', $name) ? self::CATEGORY_COMET : null;
    }

    /**
     * What the archive and the catalog have of each other.
     *
     * @param list<array{name: string, deleted?: bool, categories?: int[], simbadId?: ?string, description?: ?string, image?: ?string}> $objects
     *        Every object of the catalog, deleted ones too.
     * @param list<string> $archive The names the archive has light frames under.
     *
     * @return array{create: list<string>, alike: array<string, string>, invalid: list<string>, deleted: list<string>,
     *               noFrames: list<string>, gaps: array<string, list<string>>}
     *         `create` — archive names to make objects of; `alike` — archive name => the object it is
     *         another spelling of (`objects:archive-names` renames it); `invalid` — names the object
     *         form can't take; `deleted` — names of deleted objects; `noFrames` — objects the archive
     *         has nothing of; `gaps` — object => what it lacks (`simbad`, `description`, `categories`, `image`).
     */
    public static function plan(array $objects, array $archive): array
    {
        $plan   = ['create' => [], 'alike' => [], 'invalid' => [], 'deleted' => [], 'noFrames' => [], 'gaps' => []];
        $byName = [];
        $byKey  = [];

        foreach ($objects as $object) {
            $byName[mb_strtolower($object['name'])] = $object;
            // A live object wins the key over a deleted one
            if (empty($object['deleted']) || !isset($byKey[ObjectArchiveNames::key($object['name'])])) {
                $byKey[ObjectArchiveNames::key($object['name'])] = $object['name'];
            }
        }

        $inArchive = [];

        foreach ($archive as $name) {
            // Frames without an object name
            if (ObjectArchiveNames::isReserved($name)) {
                continue;
            }

            $inArchive[mb_strtolower($name)] = true;
            $known = $byName[mb_strtolower($name)] ?? null;

            if ($known !== null) {
                if (!empty($known['deleted'])) {
                    $plan['deleted'][] = $name;
                }

                continue;
            }

            $key = ObjectArchiveNames::key($name);

            if ($key !== '' && isset($byKey[$key])) {
                $plan['alike'][$name] = $byKey[$key];
            } elseif (!ObjectArchiveNames::isValidName($name)) {
                $plan['invalid'][] = $name;
            } else {
                $plan['create'][] = $name;
            }
        }

        $alike = array_fill_keys(array_map('mb_strtolower', array_values($plan['alike'])), true);

        foreach ($objects as $object) {
            if (!empty($object['deleted'])) {
                continue;
            }

            $name       = $object['name'];
            $categories = array_map('intval', $object['categories'] ?? []);
            $gaps       = [];

            // Its frames are there under another spelling: a matter of the name, not of the frames
            if (!isset($inArchive[mb_strtolower($name)]) && !isset($alike[mb_strtolower($name)])) {
                $plan['noFrames'][] = $name;
            }

            if (empty($object['simbadId']) && !array_intersect($categories, ObjectSimbadLibrary::MOVING_CATEGORIES)) {
                $gaps[] = 'simbad';
            }

            if (trim((string) ($object['description'] ?? '')) === '') {
                $gaps[] = 'description';
            }

            if (!$categories) {
                $gaps[] = 'categories';
            }

            if (empty($object['image'])) {
                $gaps[] = 'image';
            }

            if ($gaps) {
                $plan['gaps'][$name] = $gaps;
            }
        }

        return $plan;
    }

    /**
     * The row of a new object for an archive name, nothing written.
     *
     * @return array{row: array<string, mixed>, categories: int[], source: string, note: ?string}
     *         `source` — where the position comes from: `simbad` or `archive`.
     *
     * @throws RuntimeException When SIMBAD or the archive can't be reached, or neither has a position.
     */
    public function draft(string $name): array
    {
        if (ObjectArchiveNames::isReserved($name)) {
            throw new RuntimeException('the archive\'s name for frames without an object is never an object');
        }

        $now      = Time::now('UTC')->toDateTimeString();
        $title    = self::title($name);
        $position = $this->position($name);
        $simbad   = $this->simbad->lookup($name);
        $row      = ['catalog_name' => $name, 'title_ru' => $title, 'title_en' => $title, 'simbad_checked_at' => $now];
        $note     = null;

        if ($simbad !== null) {
            $decision = ObjectSimbadLibrary::decide(
                ['catalog_name' => $name, 'ra' => $position['ra'] ?? null, 'dec' => $position['dec'] ?? null],
                $simbad,
                $now
            );

            if ($decision['status'] === 'match') {
                // The catalogue's position, not the frame's: a frame is centred where the picture looked best
                $row = array_merge($row, $decision['update'], ['ra' => round($simbad['ra'], 6), 'dec' => round($simbad['dec'], 6)]);

                return ['row' => $row, 'categories' => self::categories($simbad['type'], $name), 'source' => 'simbad', 'note' => null];
            }

            $note = sprintf('SIMBAD knows %s %.1f° away from the frames: not used', $simbad['simbadId'], $decision['offset']);
        }

        if ($position === null) {
            throw new RuntimeException('no position: SIMBAD does not know the name and the archive gave none');
        }

        $row['ra']  = $position['ra'];
        $row['dec'] = $position['dec'];

        return ['row' => $row, 'categories' => self::categories(null, $name), 'source' => 'archive', 'note' => $note];
    }

    /**
     * Stores a drafted object with its categories, in one transaction.
     *
     * @param array{row: array<string, mixed>, categories: int[]} $draft
     */
    public function create(array $draft): void
    {
        $db     = Database::connect();
        $model  = new ObjectsModel();
        $name   = (string) $draft['row']['catalog_name'];

        if (!ObjectArchiveNames::isValidName($name)) {
            throw new RuntimeException('not a name an object can have');
        }

        // Deleted ones too: their name can't be taken again
        if ($model->where('catalog_name', $name)->withDeleted()->first()) {
            throw new RuntimeException('the name is taken');
        }

        try {
            $db->transException(true)->transStart();

            if ($model->insert($draft['row']) === false) {
                $db->transRollback();

                throw new RuntimeException(implode('; ', $model->errors()));
            }

            $categoryModel = new ObjectCategoryModel();

            foreach ($draft['categories'] as $categoryId) {
                $categoryModel->insert(['object_name' => $name, 'category_id' => $categoryId]);
            }

            $db->transComplete();
        } finally {
            // The flag stays on the shared connection otherwise
            $db->transException(false);
        }

        Services::cache()->deleteMatching('objects_list_*');
    }

    /**
     * Fills the SIMBAD facts of an existing object that has none (`ObjectSimbadLibrary::check()`).
     *
     * @param int[] $categories
     * @return string `match`, `far`, `not_found` or `moving`
     */
    public function refresh(array $object, array $categories): string
    {
        $result = (new ObjectSimbadLibrary($this->simbad))->check($object, $categories);

        if ($result['update']) {
            (new ObjectsModel())->update($object['catalog_name'], $result['update']);
        }

        return $result['status'];
    }

    /** The name as people write it, the way SIMBAD is asked: `M_51` → `M 51`, `Sh2_103` → `Sh 2-103` */
    public static function title(string $name): string
    {
        return SimbadClient::queryName($name);
    }

    /** @return int[] */
    private static function categories(?string $type, string $name): array
    {
        $category = self::categoryFor($type, $name);

        return $category !== null ? [$category] : [];
    }

    /**
     * The centre of the object's latest light frame in the archive, degrees; null when the archive
     * gives none (older than 1.7.0).
     *
     * @return array{ra: float, dec: float}|null
     */
    private function position(string $name): ?array
    {
        $data     = $this->archive->get('stats/object', ['name' => $name, 'tz' => ArchiveConfig::TIMEZONE], true);
        $position = $data['position'] ?? null;

        if (!is_array($position) || !is_numeric($position['ra'] ?? null) || !is_numeric($position['dec'] ?? null)) {
            return null;
        }

        return ['ra' => round((float) $position['ra'], 6), 'dec' => round((float) $position['dec'], 6)];
    }
}
