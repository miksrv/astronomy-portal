<?php

namespace App\Commands;

use App\Libraries\ObjectArchiveSync;
use App\Libraries\ObservatoryArchiveClient;
use CodeIgniter\CLI\BaseCommand;
use CodeIgniter\CLI\CLI;
use Config\Database;
use Config\ObservatoryArchive;
use Throwable;

/**
 * Compares the catalog with the observatory's archive and fills what is missing. Without options
 * it only reports: the archive's names the catalog has no object for, the objects the archive has
 * no frames of, and what the objects lack (SIMBAD facts, a description, categories, the star-map
 * picture).
 *
 * ```bash
 * php spark objects:archive-sync                       # report
 * php spark objects:archive-sync --create              # make an object of every new archive name
 * php spark objects:archive-sync --create --only "NGC_7331,M_106"
 * php spark objects:archive-sync --create --skip "Test_field"
 * php spark objects:archive-sync --refresh             # SIMBAD facts for the objects without them
 * ```
 *
 * A created object is public at once, with a title, a position, a category and the SIMBAD facts;
 * its description, picture and the rest are filled in the object form. An archive name that is
 * another spelling of an object (`NGC7331` / `NGC_7331`) is never created: that is a rename,
 * `objects:archive-names`.
 */
class ObjectsArchiveSync extends BaseCommand
{
    /** Between two SIMBAD lookups, microseconds: CDS asks for no more than a few requests a second */
    private const PAUSE = 400_000;

    protected $group       = 'Observatory';
    protected $name        = 'objects:archive-sync';
    protected $description = 'Compare the catalog with the observatory archive; create the missing objects (report only without options)';
    protected $options     = [
        '--create'  => 'Create an object for every archive name the catalog lacks',
        '--only'    => 'With --create: only these archive names, "A,B"',
        '--skip'    => 'With --create: not these archive names, "A,B"',
        '--refresh' => 'Look up in SIMBAD the objects that have no SIMBAD facts yet',
    ];

    public function run(array $params): void
    {
        // `--name=value` arrives as a key with the value inside it
        foreach ($params as $key => $value) {
            if (is_string($key) && str_contains($key, '=')) {
                [$name, $inline] = explode('=', $key, 2);
                $params[$name]   = $inline;
                unset($params[$key]);
            }
        }

        $list = static fn (string $option): array => array_values(array_filter(array_map(
            'trim',
            explode(',', (string) ($params[$option] ?? ''))
        ), static fn ($name) => $name !== ''));

        try {
            $data = (new ObservatoryArchiveClient())->get('stats/objects', ['tz' => ObservatoryArchive::TIMEZONE]) ?? [];
        } catch (Throwable $e) {
            CLI::error('The archive did not answer: ' . $e->getMessage());

            return;
        }

        if (!is_array($data['data'] ?? null)) {
            CLI::error('The archive did not answer with a list of objects.');

            return;
        }

        $frames = [];

        foreach ($data['data'] as $row) {
            $name = is_array($row) ? (string) ($row['object'] ?? '') : '';

            if ($name !== '') {
                $frames[$name] = sprintf('%d frames, last night %s', (int) ($row['total_frames'] ?? 0), (string) ($row['last_night'] ?? '—'));
            }
        }

        $archive = array_map('strval', array_keys($frames));
        $objects = $this->objects();
        $plan    = ObjectArchiveSync::plan(array_values($objects), $archive);
        $live    = count(array_filter($objects, static fn ($object) => !$object['deleted']));

        CLI::write(sprintf('Archive: %d names, catalog: %d objects.', count($archive), $live));

        $this->section('In the archive, no object in the catalog (--create makes them)', array_map(
            static fn ($name) => "{$name}: {$frames[$name]}",
            $plan['create']
        ), 'yellow');
        $this->section('Another spelling of an object (rename with objects:archive-names)', array_map(
            static fn ($name, $object) => "{$name} = {$object}",
            array_keys($plan['alike']),
            $plan['alike']
        ), 'red');
        $this->section('Not a name the object form accepts (2–40 characters, no spaces): rename in the archive', $plan['invalid'], 'red');
        $this->section('Frames of deleted objects', $plan['deleted']);
        $this->section('Objects without frames in the archive', $plan['noFrames']);

        foreach (['simbad' => 'no SIMBAD facts (--refresh looks them up)', 'description' => 'no description', 'categories' => 'no categories', 'image' => 'no star-map picture'] as $gap => $title) {
            $this->section('Objects with ' . $title, array_keys(array_filter($plan['gaps'], static fn ($gaps) => in_array($gap, $gaps, true))));
        }

        $sync = new ObjectArchiveSync();

        if (array_key_exists('create', $params)) {
            $this->create($sync, $plan['create'], $list('only'), $list('skip'));
        }

        if (array_key_exists('refresh', $params)) {
            $this->refresh($sync, $objects, array_keys(array_filter($plan['gaps'], static fn ($gaps) => in_array('simbad', $gaps, true))));
        }
    }

    /**
     * @param list<string> $names
     * @param list<string> $only
     * @param list<string> $skip
     */
    private function create(ObjectArchiveSync $sync, array $names, array $only, array $skip): void
    {
        foreach (array_diff($only, $names) as $unknown) {
            CLI::error("--only: {$unknown} is not a new archive name");
        }

        $names = array_values(array_filter(
            $names,
            static fn ($name) => (!$only || in_array($name, $only, true)) && !in_array($name, $skip, true)
        ));

        CLI::newLine();

        if (!$names) {
            CLI::write('Nothing to create.', 'green');

            return;
        }

        $done = 0;

        foreach ($names as $index => $name) {
            if ($index > 0) {
                usleep(self::PAUSE);
            }

            try {
                $draft = $sync->draft($name);
                $sync->create($draft);
                $done++;

                CLI::write(sprintf(
                    '  created %s: "%s", %.4f° %+.4f° (%s)%s%s',
                    $name,
                    $draft['row']['title_ru'],
                    $draft['row']['ra'],
                    $draft['row']['dec'],
                    $draft['source'] === 'simbad' ? 'SIMBAD ' . $draft['row']['simbad_id'] . ', type ' . ($draft['row']['object_type'] ?? '—') : 'the latest frame',
                    $draft['categories'] ? '' : ', no category',
                    $draft['note'] !== null ? ' — ' . $draft['note'] : ''
                ), 'green');
            } catch (Throwable $e) {
                CLI::error("  {$name}: " . $e->getMessage());
            }
        }

        CLI::write("Created: {$done} of " . count($names) . '. Titles, descriptions and pictures: the object form on the site.', 'green');
    }

    /**
     * @param array<string, array<string, mixed>> $objects
     * @param list<string>                        $names
     */
    private function refresh(ObjectArchiveSync $sync, array $objects, array $names): void
    {
        CLI::newLine();

        if (!$names) {
            CLI::write('Every object has its SIMBAD facts.', 'green');

            return;
        }

        foreach ($names as $index => $name) {
            if ($index > 0) {
                usleep(self::PAUSE);
            }

            $object = $objects[mb_strtolower($name)];

            try {
                $status = $sync->refresh($object['row'], $object['categories']);

                CLI::write("  {$name}: " . match ($status) {
                    'match'     => 'filled',
                    'far'       => 'SIMBAD knows the name elsewhere in the sky: check the coordinates',
                    'not_found' => 'not in SIMBAD',
                    default     => $status,
                }, $status === 'match' ? 'green' : 'yellow');
            } catch (Throwable $e) {
                CLI::error("  {$name}: " . $e->getMessage());
            }
        }
    }

    /**
     * Every object of the catalog, deleted ones too, by its lower-cased name.
     *
     * @return array<string, array{name: string, deleted: bool, categories: int[], simbadId: ?string, description: ?string, image: ?string, row: array<string, mixed>}>
     */
    private function objects(): array
    {
        $db         = Database::connect();
        $categories = [];

        foreach ($db->table('objects_categories')->select('object_name, category_id')->get()->getResultArray() as $row) {
            $categories[mb_strtolower((string) $row['object_name'])][] = (int) $row['category_id'];
        }

        $objects = [];

        foreach ($db->table('objects')->select('catalog_name, ra, dec, magnitude, simbad_id, description_ru, image_file, deleted_at')->get()->getResultArray() as $row) {
            $name = (string) $row['catalog_name'];

            $objects[mb_strtolower($name)] = [
                'name'        => $name,
                'deleted'     => $row['deleted_at'] !== null,
                'categories'  => $categories[mb_strtolower($name)] ?? [],
                'simbadId'    => $row['simbad_id'],
                'description' => $row['description_ru'],
                'image'       => $row['image_file'],
                'row'         => $row,
            ];
        }

        return $objects;
    }

    /** @param list<string> $lines */
    private function section(string $title, array $lines, string $color = 'white'): void
    {
        if (!$lines) {
            return;
        }

        CLI::newLine();
        CLI::write($title . ' — ' . count($lines) . ':', $color);

        // Bare names on one line, anything with details a line each
        if (!array_filter($lines, static fn ($line) => str_contains($line, ': ') || str_contains($line, ' = '))) {
            CLI::write('  ' . implode(', ', $lines));

            return;
        }

        foreach ($lines as $line) {
            CLI::write('  ' . $line);
        }
    }
}
