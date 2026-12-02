<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * The portal's own copy of the FITS archive goes (4.19.0): the objects' statistics, frames and
 * observing nights are read from observatory-api (`App\Libraries\ObservatoryArchive`). Nothing has
 * written to these tables since the archive moved there.
 *
 * Dump both tables before running it — `down()` brings the tables back empty, not their rows.
 */
class DropObjectsFits extends Migration
{
    public function up()
    {
        // Both have a foreign key to `objects` only, none to each other: any order works
        $this->forge->dropTable('objects_fits_filters', true);
        $this->forge->dropTable('objects_fits_files', true);
    }

    public function down()
    {
        // Migration files are named by date, so the autoloader can't find their classes
        require_once __DIR__ . '/2024-10-22-120000_AddObjectsFitsFiles.php';
        require_once __DIR__ . '/2024-10-23-111100_AddObjectsFitsFilters.php';

        (new CreateObjectsFitsFilesTable($this->forge))->up();
        (new CreateObjectsFitsFiltersTable($this->forge))->up();

        $this->forge->addKey(['object', 'date_obs'], false, false, 'object_date_obs');
        $this->forge->processIndexes('objects_fits_files');
    }
}
