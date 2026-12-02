<?php

use App\Libraries\ObjectArchiveSync;
use App\Libraries\ObservatoryArchiveClient;
use App\Libraries\SimbadClient;
use CodeIgniter\Test\CIUnitTestCase;

/**
 * The catalog against the archive: what to create, what is only another spelling, what the
 * objects lack — and the row of a new object from SIMBAD and the archive.
 *
 * @internal
 */
final class ObjectArchiveSyncTest extends CIUnitTestCase
{
    private function sync(?array $simbad, ?array $position): ObjectArchiveSync
    {
        $archive = new class ($position) extends ObservatoryArchiveClient {
            public function __construct(private ?array $position)
            {
            }

            public function get(string $path, array $query = [], bool $notFoundIsNull = false): ?array
            {
                return ['summary' => [], 'position' => $this->position];
            }
        };

        $client = new class ($simbad) extends SimbadClient {
            public function __construct(private ?array $answer)
            {
            }

            public function lookup(string $name): ?array
            {
                return $this->answer;
            }
        };

        return new ObjectArchiveSync($archive, $client);
    }

    private const M106 = [
        'simbadId' => 'M 106', 'ra' => 184.74, 'dec' => 47.304, 'type' => 'Sy2',
        'majAxis' => 18.6, 'minAxis' => 7.2, 'magnitude' => 8.4, 'aliases' => ['NGC 4258'],
    ];

    public function testNewArchiveNamesAreCreatedOtherSpellingsAreNot(): void
    {
        $plan = ObjectArchiveSync::plan([
            ['name' => 'M_51', 'categories' => [1], 'simbadId' => 'M 51', 'description' => 'Текст', 'image' => 'M_51.png'],
            ['name' => 'NGC_7331', 'categories' => [1], 'simbadId' => 'NGC 7331', 'description' => 'Текст', 'image' => 'NGC_7331.png'],
            ['name' => 'M_1', 'deleted' => true],
        ], ['m_51', 'NGC7331', 'M_106', 'C/2023 A3', 'M_1', '_UNKNOWN']);

        $this->assertSame(['M_106'], $plan['create']);
        $this->assertSame(['NGC7331' => 'NGC_7331'], $plan['alike']);
        $this->assertSame(['C/2023 A3'], $plan['invalid']);
        $this->assertSame(['M_1'], $plan['deleted']);
        // NGC_7331 has its frames under another spelling: not "no frames"
        $this->assertSame([], $plan['noFrames']);
        $this->assertSame([], $plan['gaps']);
    }

    public function testWhatAnObjectLacks(): void
    {
        $plan = ObjectArchiveSync::plan([
            ['name' => 'IC_10', 'categories' => [], 'simbadId' => null, 'description' => ' ', 'image' => null],
            // A comet is never looked up in SIMBAD
            ['name' => 'C_2020_R4_ATLAS', 'categories' => [8], 'simbadId' => null, 'description' => 'Текст', 'image' => 'c.png'],
        ], ['IC_10']);

        $this->assertSame(['C_2020_R4_ATLAS'], $plan['noFrames']);
        $this->assertSame(['IC_10' => ['simbad', 'description', 'categories', 'image']], $plan['gaps']);
    }

    public function testCategoryFromTheSimbadTypeOrACometsName(): void
    {
        $this->assertSame(ObjectArchiveSync::CATEGORY_GALAXY, ObjectArchiveSync::categoryFor('Sy2', 'M_106'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_GALAXY, ObjectArchiveSync::categoryFor('StG', 'X'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_NEBULA, ObjectArchiveSync::categoryFor('HII', 'IC_1396'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_CLUSTER, ObjectArchiveSync::categoryFor('Cl*', 'M_45'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_SUPERNOVA, ObjectArchiveSync::categoryFor('SN*', '2023ixf'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_STAR, ObjectArchiveSync::categoryFor('PM*', '40_Eri'));
        $this->assertNull(ObjectArchiveSync::categoryFor('Rad', 'X'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_COMET, ObjectArchiveSync::categoryFor(null, 'C_2020_R4_ATLAS'));
        $this->assertSame(ObjectArchiveSync::CATEGORY_COMET, ObjectArchiveSync::categoryFor(null, '12P_Pons-Brooks'));
        $this->assertNull(ObjectArchiveSync::categoryFor(null, 'Vesta_A807_FA'));
        $this->assertNull(ObjectArchiveSync::categoryFor(null, 'M_106'));
    }

    public function testAnObjectSimbadKnowsGetsItsPositionAndFacts(): void
    {
        $draft = $this->sync(self::M106, ['ra' => 184.9, 'dec' => 47.1])->draft('M_106');

        $this->assertSame('simbad', $draft['source']);
        $this->assertSame([ObjectArchiveSync::CATEGORY_GALAXY], $draft['categories']);
        $this->assertSame('M_106', $draft['row']['catalog_name']);
        $this->assertSame('M 106', $draft['row']['title_ru']);
        $this->assertSame('M 106', $draft['row']['title_en']);
        // SIMBAD's position, not the frame's
        $this->assertSame(184.74, $draft['row']['ra']);
        $this->assertSame(47.304, $draft['row']['dec']);
        $this->assertSame('M 106', $draft['row']['simbad_id']);
        $this->assertSame('Sy2', $draft['row']['object_type']);
        $this->assertSame(8.4, $draft['row']['magnitude']);
        $this->assertNull($draft['note']);
    }

    public function testACometGetsThePositionOfItsLatestFrame(): void
    {
        $draft = $this->sync(null, ['ra' => 255.5, 'dec' => 4.25])->draft('C_2023_A3');

        $this->assertSame('archive', $draft['source']);
        $this->assertSame([ObjectArchiveSync::CATEGORY_COMET], $draft['categories']);
        $this->assertSame(255.5, $draft['row']['ra']);
        $this->assertSame(4.25, $draft['row']['dec']);
        $this->assertArrayNotHasKey('simbad_id', $draft['row']);
        $this->assertArrayHasKey('simbad_checked_at', $draft['row']);
    }

    public function testANameSimbadKnowsElsewhereKeepsTheFramesPosition(): void
    {
        $draft = $this->sync(self::M106, ['ra' => 10.0, 'dec' => -30.0])->draft('M_106');

        $this->assertSame('archive', $draft['source']);
        $this->assertSame(10.0, $draft['row']['ra']);
        $this->assertArrayNotHasKey('simbad_id', $draft['row']);
        $this->assertSame([], $draft['categories']);
        $this->assertStringContainsString('M 106', (string) $draft['note']);
    }

    public function testFramesWithoutAnObjectNameAreNeverAnObject(): void
    {
        $plan = ObjectArchiveSync::plan([], ['_UNKNOWN', '_unknown']);

        $this->assertSame([], $plan['create']);
        $this->assertSame([], $plan['invalid']);

        $this->expectException(RuntimeException::class);

        $this->sync(self::M106, ['ra' => 184.9, 'dec' => 47.1])->draft('_UNKNOWN');
    }

    public function testWithoutAnyPositionNothingIsDrafted(): void
    {
        $this->expectException(RuntimeException::class);

        $this->sync(null, null)->draft('Mystery_1');
    }
}
