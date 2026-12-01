<?php

use App\Models\PhotosAstrometryModel;
use CodeIgniter\Test\CIUnitTestCase;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * The star map's frame of a solved photo (`GET /photos/footprints`): the linear WCS only,
 * and nothing at all for a solve that cannot place a picture.
 *
 * @internal
 */
final class PhotosAstrometryFootprintTest extends CIUnitTestCase
{
    private function row(array $override = []): array
    {
        return $override + [
            'id'            => 'p1',
            'date'          => '2026-01-15',
            'dir_name'      => 'M31',
            'file_name'     => 'M31-2026',
            'file_ext'      => 'jpg',
            'solved_width'  => '2000',
            'solved_height' => '1500',
            'wcs'           => json_encode([
                'crval'  => [10.68, 41.27],
                'crpix'  => [1000.5, 750.5],
                'cd'     => [[-0.0005, 0.00001], [0.00001, 0.0005]],
                'width'  => 2000,
                'height' => 1500,
                'sip'    => ['a' => [[2, 0, 1.0e-7]]],
            ]),
        ];
    }

    public function testKeepsTheLinearWcsAndDropsTheRest(): void
    {
        $footprint = PhotosAstrometryModel::formatFootprint($this->row(), ['M31', 'M32']);

        $this->assertSame([
            'photoId'  => 'p1',
            'date'     => '2026-01-15',
            'objects'  => ['M31', 'M32'],
            'dirName'  => 'M31',
            'fileName' => 'M31-2026',
            'fileExt'  => 'jpg',
            'width'    => 2000,
            'height'   => 1500,
            'crval'    => [10.68, 41.27],
            'crpix'    => [1000.5, 750.5],
            'cd'       => [[-0.0005, 0.00001], [0.00001, 0.0005]],
        ], $footprint);
    }

    public function testAcceptsAnAlreadyDecodedWcs(): void
    {
        $row        = $this->row();
        $row['wcs'] = json_decode($row['wcs'], true);

        $this->assertNotNull(PhotosAstrometryModel::formatFootprint($row, []));
    }

    #[DataProvider('brokenRows')]
    public function testSkipsASolveThatCannotPlaceAPicture(array $override): void
    {
        $this->assertNull(PhotosAstrometryModel::formatFootprint($this->row($override), []));
    }

    public static function brokenRows(): array
    {
        $wcs = static fn (array $change): string => json_encode($change + [
            'crval' => [10.68, 41.27],
            'crpix' => [1000.5, 750.5],
            'cd'    => [[-0.0005, 0], [0, 0.0005]],
        ]);

        return [
            'no wcs'            => [['wcs' => null]],
            'broken json'       => [['wcs' => '{not json']],
            'zero width'        => [['solved_width' => 0]],
            'no height'         => [['solved_height' => null]],
            'short crval'       => [['wcs' => $wcs(['crval' => [10.68]])]],
            'text in crpix'     => [['wcs' => $wcs(['crpix' => ['a', 'b']])]],
            'no matrix'         => [['wcs' => $wcs(['cd' => null])]],
            'ragged matrix'     => [['wcs' => $wcs(['cd' => [[1, 2], [3]]])]],
            'singular matrix'   => [['wcs' => $wcs(['cd' => [[0.001, 0.002], [0.002, 0.004]]])]],
        ];
    }
}
