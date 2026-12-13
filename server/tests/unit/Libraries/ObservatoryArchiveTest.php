<?php

use App\Libraries\ObservatoryArchive;
use App\Libraries\ObservatoryArchiveClient;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\Mock\MockCache;
use Config\Services;

/**
 * The archive in the portal's shapes, cached for a day, the last good answer served while the
 * archive is down.
 *
 * @internal
 */
final class ObservatoryArchiveTest extends CIUnitTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Services::injectMock('cache', new MockCache());
    }

    /**
     * A client answering from a path => answer table; a Throwable answer is thrown.
     *
     * @param array<string, mixed> $answers
     */
    private function client(array $answers): ObservatoryArchiveClient
    {
        return new class ($answers) extends ObservatoryArchiveClient {
            public array $calls = [];

            public function __construct(private array $answers)
            {
            }

            public function get(string $path, array $query = [], bool $notFoundIsNull = false): ?array
            {
                $this->calls[] = [$path, $query, $notFoundIsNull];
                $answer        = $this->answers[$path] ?? null;

                if (is_callable($answer)) {
                    $answer = $answer($query);
                }

                if ($answer instanceof Throwable) {
                    throw $answer;
                }

                return $answer;
            }
        };
    }

    public function testObjectsAreKeyedByNameWithTheSitesFilterLetters(): void
    {
        $client = $this->client(['stats/objects' => ['data' => [[
            'object'             => 'M_51',
            'total_frames'       => 10,
            'total_exposure_sec' => 1200.0,
            'nights'             => 2,
            'first_night'        => '2024-01-15',
            'last_night'         => '2024-03-15',
            'by_filter'          => [
                ['filter' => 'Ha', 'frame_count' => 4, 'total_exposure_sec' => 600.0],
                ['filter' => 'Luminance', 'frame_count' => 5, 'total_exposure_sec' => 500.0],
                ['filter' => null, 'frame_count' => 1, 'total_exposure_sec' => 100.0],
            ],
        ]]]]);

        $objects = (new ObservatoryArchive($client))->objects();

        $this->assertSame(['frames' => 10, 'exposure' => 1200.0], $objects['M_51']['statistic']);
        $this->assertSame(['frames' => 4, 'exposure' => 600.0], $objects['M_51']['filters']['H']);
        $this->assertSame(['frames' => 5, 'exposure' => 500.0], $objects['M_51']['filters']['L']);
        $this->assertSame(['frames' => 1, 'exposure' => 100.0], $objects['M_51']['filters']['N']);
        $this->assertSame(2, $objects['M_51']['nights']);
        $this->assertSame('2024-03-15', $objects['M_51']['lastNight']);
        $this->assertSame('+05:00', $client->calls[0][1]['tz']);
    }

    public function testAnAnswerIsCachedForADay(): void
    {
        $client  = $this->client(['stats/nights' => ['data' => []]]);
        $archive = new ObservatoryArchive($client);

        $archive->nights();
        $archive->nights();

        $this->assertCount(1, $client->calls);
    }

    public function testAnObjectWithoutFramesIsCachedAsNull(): void
    {
        $client  = $this->client(['stats/object' => null]);
        $archive = new ObservatoryArchive($client);

        $this->assertNull($archive->object('M_1'));
        $this->assertNull($archive->object('M_1'));
        $this->assertCount(1, $client->calls);
        // Only here a 404 means "no frames"
        $this->assertTrue($client->calls[0][2]);
        $this->assertFalse($archive->failed());
    }

    public function testObjectGetsTheOpticsInTheSitesShape(): void
    {
        $client = $this->client(['stats/object' => [
            'summary'   => ['total_frames' => 3, 'total_exposure_sec' => 900.0, 'nights' => 1, 'first_night' => '2024-01-15', 'last_night' => '2024-01-15'],
            'by_filter' => [['filter' => 'L', 'frame_count' => 3, 'total_exposure_sec' => 900.0]],
            'optics'    => ['focal_length_mm' => 1000, 'aperture_mm' => 250, 'width_px' => 4656, 'height_px' => 3520, 'binning' => 1, 'scale_arcsec_px' => 0.78, 'pixel_size_um' => 3.76, 'frames' => 3],
        ]]);

        $object = (new ObservatoryArchive($client))->object('M_51');

        $this->assertSame([
            'focalLength' => 1000, 'aperture' => 250, 'pixelSize' => 3.76, 'width' => 4656,
            'height' => 3520, 'binning' => 1, 'scale' => 0.78, 'frames' => 3,
        ], $object['optics']);
        $this->assertSame(3, $object['statistic']['frames']);
    }

    public function testFramesArePagedUntilTheTotal(): void
    {
        $frame  = static fn (int $i) => ['obs_time' => sprintf('2024-01-15T20:%02d:00Z', $i), 'filter' => 'R', 'exptime' => 60, 'gain' => 100, 'offset' => 10, 'sensor_temp' => -10.04, 'filename' => "f{$i}.fits"];
        $client = $this->client(['frames' => static fn (array $query) => $query['offset'] === 0
            ? ['data' => array_map($frame, range(0, 999)), 'total' => 1002]
            : ['data' => [$frame(0), ['obs_time' => '2024-01-16 01:00:00', 'filter' => 'red', 'exptime' => 30]], 'total' => 1002]]);

        $frames = (new ObservatoryArchive($client))->frames('M_51');

        $this->assertCount(1002, $frames);
        $this->assertCount(2, $client->calls);
        $this->assertSame(1, $client->calls[0][1]['light']);
        $this->assertSame(['time' => '2024-01-15T20:00:00Z', 'filter' => 'R', 'exposure' => 60.0, 'gain' => 100, 'offset' => 10, 'ccdTemp' => -10.0, 'fileName' => 'f0.fits'], $frames[0]);
        $this->assertSame('2024-01-16T01:00:00Z', $frames[1001]['time']);
        $this->assertNull($frames[1001]['gain']);
    }

    public function testNightsComeNewestFirst(): void
    {
        $client = $this->client(['stats/nights' => ['data' => [
            ['night' => '2024-01-15', 'total_frames' => 2, 'total_exposure_sec' => 120.0, 'objects' => [['object' => 'M_51']]],
            ['night' => '2024-03-15', 'total_frames' => 1, 'total_exposure_sec' => 60.0, 'objects' => [['object' => 'M_1'], ['object' => 'M_51']]],
        ]]]);

        $nights = (new ObservatoryArchive($client))->nights();

        $this->assertSame('2024-03-15', $nights[0]['night']);
        $this->assertSame(['M_1', 'M_51'], $nights[0]['objects']);
        $this->assertSame(120.0, $nights[1]['exposure']);
    }

    public function testADownArchiveServesTheLastGoodAnswerAndIsNotAskedAgainAtOnce(): void
    {
        $good  = $this->client(['stats/nights' => ['data' => [['night' => '2024-03-15', 'total_frames' => 1, 'total_exposure_sec' => 60.0, 'objects' => []]]]]);
        (new ObservatoryArchive($good))->nights();

        // The day is over: the fresh copy is gone, the last good one stays
        Services::cache()->delete('archive_nights');

        $down   = $this->client(['stats/nights' => new RuntimeException('observatory-api: HTTP 503')]);
        $broken = new ObservatoryArchive($down);

        $this->assertSame('2024-03-15', $broken->nights()[0]['night']);
        $this->assertSame('2024-03-15', $broken->nights()[0]['night']);
        $this->assertCount(1, $down->calls);
    }

    public function testADownArchiveWithNothingCachedGivesTheEmptyValue(): void
    {
        $down = $this->client(['stats/objects' => new RuntimeException('observatory-api: observatoryApi.key is not set')]);

        $this->assertSame([], (new ObservatoryArchive($down))->objects());
    }

    public function testAListAnswerWithoutADataListIsAFailureNotNothing(): void
    {
        $good = $this->client(['stats/objects' => ['data' => [['object' => 'M_51', 'total_frames' => 1, 'by_filter' => []]]]]);
        (new ObservatoryArchive($good))->objects();
        Services::cache()->delete('archive_objects');

        // A 404 page of a proxy, a half-deployed archive: no `data` list
        $broken  = $this->client(['stats/objects' => ['error' => 'Not found']]);
        $archive = new ObservatoryArchive($broken);

        $this->assertArrayHasKey('M_51', $archive->objects());
        $this->assertTrue($archive->failed());
        $this->assertArrayHasKey('M_51', Services::cache()->get('archive_objects_last')['value']);
    }

    public function testABodyOfTheWrongShapeServesTheLastGoodAnswer(): void
    {
        $down = $this->client(['stats/objects' => ['data' => [['object' => 'M_51', 'by_filter' => [['filter' => ['not', 'a', 'string']]]]]]]);

        $archive = new ObservatoryArchive($down);

        $this->assertSame([], $archive->objects());
        $this->assertTrue($archive->failed());
    }

    public function testAnEmptyListWhereAFullOneWasIsAFailure(): void
    {
        $good = $this->client(['stats/nights' => ['data' => [['night' => '2024-03-15', 'total_frames' => 1, 'total_exposure_sec' => 60.0, 'objects' => []]]]]);
        (new ObservatoryArchive($good))->nights();
        Services::cache()->delete('archive_nights');

        $empty   = $this->client(['stats/nights' => ['data' => []]]);
        $archive = new ObservatoryArchive($empty);

        $this->assertCount(1, $archive->nights());
        $this->assertTrue($archive->failed());
    }

    public function testOneFailureMarksTheArchiveDownForEveryKey(): void
    {
        $down = $this->client([
            'stats/nights'  => new RuntimeException('observatory-api: timeout'),
            'stats/objects' => ['data' => []],
        ]);
        $archive = new ObservatoryArchive($down);

        $archive->nights();
        $archive->objects();
        $archive->frames('M_51');

        // Only the first call reached the archive
        $this->assertCount(1, $down->calls);
    }

    public function testFetchedAtIsTheOldestAnswerReturned(): void
    {
        $cache = Services::cache();
        $cache->save('archive_nights', ['value' => [], 'at' => 1_700_000_000], 3600);
        $cache->save('archive_objects', ['value' => [], 'at' => 1_700_100_000], 3600);

        $archive = new ObservatoryArchive($this->client([]));

        $this->assertNull($archive->fetchedAt());

        $archive->objects();
        $archive->nights();

        $this->assertSame(1_700_000_000, $archive->fetchedAt());
    }

    public function testTheStaleCopyKeepsItsOwnFetchTime(): void
    {
        Services::cache()->save('archive_nights_last', ['value' => [['night' => '2024-03-15']], 'at' => 1_700_000_000], 0);

        $archive = new ObservatoryArchive($this->client(['stats/nights' => new RuntimeException('observatory-api: timeout')]));
        $archive->nights();

        $this->assertSame(1_700_000_000, $archive->fetchedAt());
        $this->assertTrue($archive->failed());
    }

    public function testNothingFromTheArchiveHasNoFetchTime(): void
    {
        $archive = new ObservatoryArchive($this->client(['stats/nights' => new RuntimeException('observatory-api: timeout')]));
        $archive->nights();

        $this->assertNull($archive->fetchedAt());
    }

    public function testOnlyTheArchivesOwnAnswerIsAnObjectWithoutFrames(): void
    {
        $this->assertTrue(ObservatoryArchiveClient::isNoSuchObject('{"error":"Object not found in statistics","details":{"object":"M_1"}}'));
        // The 404 of an unknown route (a wrong address, an archive older than 1.7.0) and of a web server
        $this->assertFalse(ObservatoryArchiveClient::isNoSuchObject('{"error":"Not Found","details":[]}'));
        $this->assertFalse(ObservatoryArchiveClient::isNoSuchObject('<html>404 Not Found</html>'));
        $this->assertFalse(ObservatoryArchiveClient::isNoSuchObject(''));
    }

    public function testWarmFetchesAnswersCloseToExpiryAndLeavesFreshOnesAlone(): void
    {
        $client  = $this->client([
            'stats/objects' => ['data' => [['object' => 'M_51', 'total_frames' => 1, 'total_exposure_sec' => 60.0, 'by_filter' => []]]],
            'stats/nights'  => ['data' => []],
        ]);
        $archive = new ObservatoryArchive($client);
        $cache   = Services::cache();

        // Nothing cached yet: both are fetched
        $this->assertSame(['objects', 'nights'], $archive->warm());
        $this->assertCount(2, $client->calls);

        // Fresh: nothing to do
        $this->assertSame([], $archive->warm());
        $this->assertCount(2, $client->calls);

        // The catalog's answer is in its last hour: only it is fetched again
        $old = $cache->get('archive_objects');
        $old['at'] = time() - (86400 - 600);
        $cache->save('archive_objects', $old, 600);

        $this->assertSame(['objects'], $archive->warm());
        $this->assertCount(3, $client->calls);
        $this->assertGreaterThan(time() - 5, $cache->get('archive_objects')['at']);
    }

    public function testWarmLeavesADownArchiveAlone(): void
    {
        $client = $this->client([]);
        Services::cache()->save('archive_down', 1, 600);

        $this->assertSame([], (new ObservatoryArchive($client))->warm());
        $this->assertSame([], $client->calls);
    }

    public function testObjectsByLowerNameFindsAnObjectWithoutCase(): void
    {
        $client = $this->client(['stats/objects' => ['data' => [
            ['object' => 'M51', 'total_frames' => 3, 'total_exposure_sec' => 180.0, 'by_filter' => []],
        ]]]);

        $byName = (new ObservatoryArchive($client))->objectsByLowerName();

        $this->assertSame(['m51'], array_keys($byName));
        $this->assertSame(['frames' => 3, 'exposure' => 180.0], $byName['m51']['statistic']);
    }
}
