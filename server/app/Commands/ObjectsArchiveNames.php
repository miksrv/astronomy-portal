<?php

namespace App\Commands;

use App\Libraries\ObjectArchiveNames;
use App\Libraries\ObservatoryArchiveClient;
use CodeIgniter\CLI\BaseCommand;
use CodeIgniter\CLI\CLI;
use Config\Database;
use Config\ObservatoryArchive;
use Throwable;

/**
 * Renames the portal's objects to the names the observatory's archive keeps their frames under
 * (`M31` → `M_31`): the portal reads an object's frames and statistics by that name. Matches by
 * the name without separators, case and leading zeros (`ObjectArchiveNames::key()`). Only reports
 * unless `--apply` is given; `--map` renames by hand what the match can't decide.
 *
 * ```bash
 * php spark objects:archive-names                          # report
 * php spark objects:archive-names --apply                  # rename what matched
 * php spark objects:archive-names --map "M42=M_42,Sh2_155=Sh2-155" --apply
 * ```
 *
 * An object's address on the site is its name: a renamed object's old address redirects to the new
 * one for a while (`ObjectArchiveNames::renamedTo()`, temporary).
 */
class ObjectsArchiveNames extends BaseCommand
{
    protected $group       = 'Observatory';
    protected $name        = 'objects:archive-names';
    protected $description = 'Rename the objects to the names of the observatory archive (report only without --apply)';
    protected $options     = [
        '--apply' => 'Rename (without it the command only reports)',
        '--map'   => 'Renames by hand: "OLD=NEW,OLD2=NEW2"',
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

        $apply = array_key_exists('apply', $params);
        $map   = [];

        if (array_key_exists('map', $params)) {
            foreach (explode(',', (string) ($params['map'] ?? '')) as $pair) {
                [$from, $to] = array_map('trim', explode('=', $pair, 2) + [1 => '']);

                if ($from === '' || $to === '') {
                    CLI::error("--map: \"{$pair}\" is not OLD=NEW");

                    return;
                }

                $map[$from] = $to;
            }
        }

        try {
            $data = (new ObservatoryArchiveClient())->get('stats/objects', ['tz' => ObservatoryArchive::TIMEZONE]) ?? [];
        } catch (Throwable $e) {
            CLI::error('The archive did not answer: ' . $e->getMessage());

            return;
        }

        $archive = array_values(array_filter(array_map(
            static fn ($row) => (string) ($row['object'] ?? ''),
            (array) ($data['data'] ?? [])
        ), static fn ($name) => $name !== ''));

        $portal = array_map('strval', array_column(
            Database::connect()->table('objects')->select('catalog_name')->get()->getResultArray(),
            'catalog_name'
        ));

        foreach (array_keys($map) as $from) {
            if (!in_array($from, $portal, true)) {
                CLI::error("--map: there is no object {$from}");

                return;
            }
        }

        $plan = ObjectArchiveNames::plan($portal, $archive, $map);

        CLI::write(sprintf('Archive: %d names, portal: %d objects.', count($archive), count($portal)));
        CLI::write(sprintf('Already the archive\'s name: %d.', count($plan['same'])), 'green');

        foreach ($plan['rename'] as $from => $to) {
            $note = in_array($to, $archive, true) ? '' : ' (no frames under this name in the archive)';
            CLI::write("  rename  {$from} → {$to}{$note}", 'yellow');
        }

        foreach ($plan['ambiguous'] as $from => $candidates) {
            CLI::write("  ?       {$from}: " . implode(', ', $candidates) . ' — choose with --map', 'red');
        }

        foreach ($plan['invalid'] as $from => $to) {
            CLI::write("  invalid {$from} → \"{$to}\": not a name the object form accepts (2–40 characters, no spaces) — rename it in the archive", 'red');
        }

        foreach ($plan['conflict'] as $from => $to) {
            CLI::write("  taken   {$from} → {$to}: another object has this name", 'red');
        }

        if ($plan['missing']) {
            CLI::write('No frames in the archive: ' . implode(', ', $plan['missing']));
        }

        $unlinked = array_diff($archive, $portal, array_values($plan['rename']));

        if ($unlinked) {
            CLI::write('In the archive, no object on the portal: ' . implode(', ', $unlinked));
        }

        if (!$plan['rename']) {
            CLI::write('Nothing to rename.', 'green');

            return;
        }

        if (!$apply) {
            CLI::write('Report only: add --apply to rename.');

            return;
        }

        $renamer = new ObjectArchiveNames();
        $done    = 0;

        foreach ($plan['rename'] as $from => $to) {
            try {
                $renamer->rename($from, $to);
                $done++;
            } catch (Throwable $e) {
                CLI::error("{$from} → {$to}: " . $e->getMessage());
            }
        }

        CLI::write("Renamed: {$done} of " . count($plan['rename']) . '.', 'green');
    }
}
