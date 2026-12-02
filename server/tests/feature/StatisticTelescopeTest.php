<?php

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;
use CodeIgniter\Test\Mock\MockCache;
use Config\Services;

/**
 * `GET /statistic/telescope`: the archive's nights in the shape the site has always read, one
 * month with `?period=MM-YYYY`. The archive's answer comes from the cache here, as it would for a day.
 *
 * @internal
 */
final class StatisticTelescopeTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    protected function setUp(): void
    {
        parent::setUp();

        $cache = new MockCache();
        $cache->save('archive_nights', ['value' => [
            ['night' => '2024-04-02', 'frames' => 3, 'exposure' => 900.0, 'objects' => ['M_51']],
            ['night' => '2024-03-15', 'frames' => 2, 'exposure' => 120.0, 'objects' => ['M_1', 'M_51']],
        ]], 3600);
        Services::injectMock('cache', $cache);
    }

    public function testEveryNightNewestFirst(): void
    {
        $result = $this->get('statistic/telescope');

        $result->assertStatus(200);
        $result->assertJSONExact([
            'count' => 2,
            'items' => [
                ['telescope_date' => '2024-04-02', 'total_exposure' => 900.0, 'frames_count' => 3, 'catalog_items' => ['M_51']],
                ['telescope_date' => '2024-03-15', 'total_exposure' => 120.0, 'frames_count' => 2, 'catalog_items' => ['M_1', 'M_51']],
            ],
        ]);
    }

    public function testPeriodNarrowsToAMonth(): void
    {
        $result = $this->get('statistic/telescope?period=03-2024');

        $data = json_decode($result->getJSON(), true);

        $this->assertSame(1, $data['count']);
        $this->assertSame('2024-03-15', $data['items'][0]['telescope_date']);
    }

    public function testABrokenPeriodIsIgnored(): void
    {
        $data = json_decode($this->get('statistic/telescope?period=13-2024')->getJSON(), true);

        $this->assertSame(2, $data['count']);
    }
}
