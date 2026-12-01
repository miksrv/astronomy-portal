import { ApiModel } from '@/api'

import {
    affineFromCorners,
    altitudeFromZenith,
    findFootprintByObject,
    fitZoomFactor,
    footprintOpacity,
    FULL_OPACITY_PX,
    isPlausibleFrameSize,
    mediumCropRect,
    MIN_FRAME_PX,
    prepareFootprints
} from './photoFootprints'

/** A 1°×0.75° frame around RA 100°, Dec 20°: north up, east left (the usual sky orientation) */
const footprint = (override: Partial<ApiModel.PhotoFootprint> = {}): ApiModel.PhotoFootprint => ({
    photoId: 'p1',
    date: '2026-01-15',
    objects: ['M1'],
    dirName: 'M1',
    fileName: 'M1-2026',
    fileExt: 'jpg',
    width: 2000,
    height: 1500,
    crval: [100, 20],
    crpix: [1000.5, 750.5],
    cd: [
        [-0.0005, 0],
        [0, -0.0005]
    ],
    ...override
})

describe('prepareFootprints', () => {
    it('puts the corners of the frame on the sky', () => {
        const [prepared] = prepareFootprints([footprint()])

        expect(prepared).toBeDefined()
        expect(prepared!.center.ra).toBeCloseTo(100, 6)
        expect(prepared!.center.dec).toBeCloseTo(20, 6)
        expect(prepared!.size).toBeCloseTo(1, 2)

        const [topLeft, topRight, bottomRight, bottomLeft] = prepared!.corners

        // Top of the picture is north, left is east (RA grows to the east)
        expect(topLeft.dec).toBeGreaterThan(20)
        expect(bottomLeft.dec).toBeLessThan(20)
        expect(topLeft.ra).toBeGreaterThan(100)
        expect(topRight.ra).toBeLessThan(100)
        expect(bottomRight.dec).toBeCloseTo(bottomLeft.dec, 2)
        expect(topLeft.dec - bottomLeft.dec).toBeCloseTo(0.75, 2)
    })

    it('builds the photo urls: the preview as is, the whole frame through the image optimizer', () => {
        const [prepared] = prepareFootprints([footprint()])

        expect(prepared!.mediumUrl).toMatch(/astrophotos\/M1\/M1-2026_medium\.jpg$/)
        expect(prepared!.largeUrl).toMatch(/^\/_next\/image\?url=.*M1-2026_large\.jpg&w=1920&q=75$/)
        expect(decodeURIComponent(prepared!.largeUrl)).toContain('astrophotos/M1/M1-2026_large.jpg')
    })

    it('keeps the middle of the frame for the cropped preview', () => {
        // 4:3 frame, 5:4 preview: the sides are cut, the height is whole
        const [prepared] = prepareFootprints([footprint()])
        const [fullTopLeft, fullTopRight] = prepared!.corners
        const [mediumTopLeft, mediumTopRight] = prepared!.mediumCorners

        expect(mediumTopLeft.dec).toBeCloseTo(fullTopLeft.dec, 3)
        expect(mediumTopLeft.ra).toBeLessThan(fullTopLeft.ra)
        expect(mediumTopRight.ra).toBeGreaterThan(fullTopRight.ra)
    })

    it('skips what cannot place a picture', () => {
        const broken = [
            null,
            footprint({ width: 0 }),
            footprint({ fileName: '' }),
            footprint({ crval: [Number.NaN, 20] }),
            footprint({ cd: [[1, 2]] as unknown as ApiModel.PhotoFootprint['cd'] }),
            // 40° wide: a landscape shot, not a telescope frame
            footprint({
                cd: [
                    [-0.02, 0],
                    [0, -0.02]
                ]
            })
        ]

        expect(prepareFootprints(broken)).toStrictEqual([])
        expect(prepareFootprints(undefined)).toStrictEqual([])
    })

    it('keeps the newest of several photos of one field', () => {
        const prepared = prepareFootprints([
            footprint({ photoId: 'new' }),
            footprint({ photoId: 'old', crval: [100.05, 20.02] }),
            footprint({ photoId: 'other', crval: [130, -5], objects: ['M42'] })
        ])

        expect(prepared.map((item) => item.photoId).sort()).toStrictEqual(['new', 'other'])
    })

    it('keeps a close-up inside a wide field, and paints it last', () => {
        const prepared = prepareFootprints([
            footprint({
                photoId: 'closeup',
                cd: [
                    [-0.0001, 0],
                    [0, -0.0001]
                ]
            }),
            footprint({ photoId: 'wide' })
        ])

        expect(prepared.map((item) => item.photoId)).toStrictEqual(['wide', 'closeup'])
    })
})

describe('findFootprintByObject', () => {
    const prepared = prepareFootprints([
        footprint(),
        footprint({ photoId: 'p2', crval: [130, -5], objects: ['M42', 'M43'] }),
        // A wide field M42 merely appears on
        footprint({
            photoId: 'wide',
            crval: [131, -4],
            objects: ['M42', 'Barnard_33'],
            cd: [
                [-0.003, 0],
                [0, -0.003]
            ]
        })
    ])

    it('finds the frame an object is on', () => {
        expect(findFootprintByObject(prepared, 'M43')?.photoId).toBe('p2')
        expect(findFootprintByObject(prepared, 'M1')?.photoId).toBe('p1')
    })

    it('prefers the closest view to a wide field', () => {
        expect(findFootprintByObject(prepared, 'M42')?.photoId).toBe('p2')
    })

    it('takes the very photo that is shown when it is placed', () => {
        expect(findFootprintByObject(prepared, 'M42', 'wide')?.photoId).toBe('wide')
        expect(findFootprintByObject(prepared, 'M42', 'not-solved')?.photoId).toBe('p2')
    })

    it('answers nothing for an object without a placed photo', () => {
        expect(findFootprintByObject(prepared, 'M99')).toBeUndefined()
        expect(findFootprintByObject(prepared, undefined)).toBeUndefined()
        expect(findFootprintByObject(null, 'M1')).toBeUndefined()
    })
})

describe('altitudeFromZenith', () => {
    it('is 90° at the zenith, 0° a quarter turn away and negative beyond', () => {
        const zenith = { ra: 100, dec: 50 }

        expect(altitudeFromZenith(zenith, zenith)).toBeCloseTo(90)
        expect(altitudeFromZenith({ ra: 100, dec: -40 }, zenith)).toBeCloseTo(0)
        expect(altitudeFromZenith({ ra: 280, dec: -50 }, zenith)).toBeCloseTo(-90)
    })
})

describe('mediumCropRect', () => {
    it('cuts the sides of a frame wider than 5:4', () => {
        expect(mediumCropRect(3000, 2000)).toStrictEqual({ x: 250, y: 0, width: 2500, height: 2000 })
    })

    it('cuts the top and bottom of a frame taller than 5:4', () => {
        expect(mediumCropRect(2000, 2000)).toStrictEqual({ x: 0, y: 200, width: 2000, height: 1600 })
    })

    it('keeps a 5:4 frame whole', () => {
        expect(mediumCropRect(2500, 2000)).toStrictEqual({ x: 0, y: 0, width: 2500, height: 2000 })
    })
})

describe('affineFromCorners', () => {
    it('maps the image corners onto the three screen points', () => {
        const transform = affineFromCorners([10, 20], [110, 40], [0, 120], 200, 100)

        expect(transform).not.toBeNull()

        const [a, b, c, d, e, f] = transform!
        const apply = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f]

        expect(apply(0, 0)).toStrictEqual([10, 20])
        expect(apply(200, 0)[0]).toBeCloseTo(110)
        expect(apply(200, 0)[1]).toBeCloseTo(40)
        expect(apply(0, 100)[0]).toBeCloseTo(0)
        expect(apply(0, 100)[1]).toBeCloseTo(120)
    })

    it('refuses corners on one line and empty images', () => {
        expect(affineFromCorners([0, 0], [10, 10], [20, 20], 100, 100)).toBeNull()
        expect(affineFromCorners([0, 0], [10, 0], [0, 10], 0, 100)).toBeNull()
        expect(affineFromCorners([0, 0], [Number.NaN, 0], [0, 10], 100, 100)).toBeNull()
    })
})

describe('footprintOpacity', () => {
    it('draws nothing while the frame is a speck', () => {
        expect(footprintOpacity(MIN_FRAME_PX - 1)).toBe(0)
        expect(footprintOpacity(Number.NaN)).toBe(0)
    })

    it('fades the picture in as it grows', () => {
        const small = footprintOpacity(MIN_FRAME_PX)
        const middle = footprintOpacity((MIN_FRAME_PX + FULL_OPACITY_PX) / 2)

        expect(small).toBeGreaterThan(0)
        expect(middle).toBeGreaterThan(small)
        expect(footprintOpacity(FULL_OPACITY_PX)).toBe(1)
        expect(footprintOpacity(5000)).toBe(1)
    })
})

describe('isPlausibleFrameSize', () => {
    it('accepts a frame about as big as its angular size predicts', () => {
        // 1° at 100 px per degree
        expect(isPlausibleFrameSize(100, 1, 100)).toBe(true)
        expect(isPlausibleFrameSize(180, 1, 100)).toBe(true)
    })

    it('rejects a frame torn across the seam of the flat chart', () => {
        // The same 1° frame with its corners on the opposite edges of a 1400 px map
        expect(isPlausibleFrameSize(1400, 1, 100)).toBe(false)
    })

    it('rejects everything when the scale is unknown', () => {
        expect(isPlausibleFrameSize(100, 1, 0)).toBe(false)
    })
})

describe('fitZoomFactor', () => {
    it('zooms until the frame takes the asked share of the smaller side', () => {
        // 1° is 20 px now; it should become 60% of 600 px = 360 px
        expect(fitZoomFactor(1, 20, { width: 1200, height: 600 })).toBeCloseTo(18)
        expect(fitZoomFactor(2, 20, { width: 1200, height: 600 }, 0.5)).toBeCloseTo(7.5)
    })

    it('answers nothing when the scale is unknown', () => {
        expect(fitZoomFactor(1, 0, { width: 1200, height: 600 })).toBeNull()
        expect(fitZoomFactor(0, 20, { width: 1200, height: 600 })).toBeNull()
        expect(fitZoomFactor(1, 20, { width: 0, height: 600 })).toBeNull()
    })
})
