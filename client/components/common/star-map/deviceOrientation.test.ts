import {
    COMPASS_TRUST_BETA,
    easeView,
    NorthState,
    orientationToView,
    readingToView,
    resolveNorthAlpha,
    viewsDiffer
} from './deviceOrientation'
import { MAX_VIEW_ALTITUDE, MIN_VIEW_ALTITUDE } from './horizonView'

describe('orientationToView', () => {
    it('looks at the ground when the phone lies screen up', () => {
        expect(orientationToView(0, 0, 0).altitude).toBeCloseTo(-90)
    })

    it('looks at the horizon when the phone stands upright', () => {
        const north = orientationToView(0, 90, 0)

        expect(north.altitude).toBeCloseTo(0)
        expect(north.azimuth).toBeCloseTo(0)
    })

    it('turns with the compass: alpha grows counterclockwise', () => {
        // Rotated a quarter turn to the left (counterclockwise seen from above): facing west
        expect(orientationToView(90, 90, 0).azimuth).toBeCloseTo(270)
        expect(orientationToView(270, 90, 0).azimuth).toBeCloseTo(90)
        expect(orientationToView(180, 90, 0).azimuth).toBeCloseTo(180)
    })

    it('rises as the top of the phone tips back', () => {
        const raised = orientationToView(0, 135, 0)

        expect(raised.altitude).toBeCloseTo(45)
        expect(raised.azimuth).toBeCloseTo(0)
    })

    it('looks straight up when the phone is held screen down overhead', () => {
        expect(orientationToView(0, 180, 0).altitude).toBeCloseTo(90)
    })

    it('swings sideways with gamma when upright', () => {
        // Upright, turned about its long axis: the camera swings to the east or the west
        const view = orientationToView(0, 90, 30)

        expect(view.altitude).toBeCloseTo(0)
        expect([30, 330]).toContainEqual(Math.round(view.azimuth))
    })
})

describe('resolveNorthAlpha', () => {
    it('takes an absolute reading as it is', () => {
        const state: NorthState = { offset: null }

        expect(resolveNorthAlpha({ alpha: 370, beta: 0, gamma: 0, absolute: true }, state)).toBeCloseTo(10)
        expect(state.offset).toBeNull()
    })

    it('answers nothing without an alpha or before north is known', () => {
        expect(resolveNorthAlpha({ alpha: null, beta: 0, gamma: 0 }, { offset: null })).toBeNull()
        expect(resolveNorthAlpha({ alpha: 20, beta: 0, gamma: 0 }, { offset: null })).toBeNull()
    })

    it('learns north from the iOS compass heading', () => {
        const state: NorthState = { offset: null }

        // Heading 90° (east) is alpha 270 from north; the sensor says 30
        const alpha = resolveNorthAlpha({ alpha: 30, beta: 40, gamma: 0, webkitCompassHeading: 90 }, state)

        expect(alpha).toBeCloseTo(270)
        expect(state.offset).toBeCloseTo(240)
    })

    it('keeps the learned north while the phone is raised to the sky', () => {
        const state: NorthState = { offset: 240 }

        // Raised past the trusted tilt: the heading has flipped, the offset must not follow it
        const alpha = resolveNorthAlpha(
            { alpha: 30, beta: COMPASS_TRUST_BETA + 30, gamma: 0, webkitCompassHeading: 270 },
            state
        )

        expect(alpha).toBeCloseTo(270)
        expect(state.offset).toBe(240)
    })

    it('eases towards a new measurement across the 0/360 seam', () => {
        const state: NorthState = { offset: 358 }

        resolveNorthAlpha({ alpha: 0, beta: 10, gamma: 0, webkitCompassHeading: 352 }, state)

        // Measured 8°, ten degrees ahead the short way: one tenth of it
        expect(state.offset).toBeCloseTo(359)
    })
})

describe('readingToView', () => {
    it('is a clamped view once north is known', () => {
        const down = readingToView({ alpha: 0, beta: 0, gamma: 0, absolute: true }, { offset: null })
        const up = readingToView({ alpha: 0, beta: 180, gamma: 0, absolute: true }, { offset: null })

        expect(down?.altitude).toBe(MIN_VIEW_ALTITUDE)
        expect(up?.altitude).toBe(MAX_VIEW_ALTITUDE)
    })

    it('answers nothing for a silent sensor', () => {
        expect(readingToView({ alpha: 10, beta: null, gamma: 0, absolute: true }, { offset: null })).toBeNull()
        expect(readingToView({ alpha: 10, beta: 20, gamma: 0 }, { offset: null })).toBeNull()
    })
})

describe('easeView and viewsDiffer', () => {
    it('moves part of the way, the short way round', () => {
        const eased = easeView({ azimuth: 350, altitude: 20 }, { azimuth: 10, altitude: 40 }, 0.5)

        expect(eased.azimuth).toBeCloseTo(0)
        expect(eased.altitude).toBeCloseTo(30)
    })

    it('arrives with a factor of one', () => {
        expect(easeView({ azimuth: 10, altitude: 20 }, { azimuth: 200, altitude: 60 }, 1)).toStrictEqual({
            azimuth: 200,
            altitude: 60
        })
    })

    it('tells jitter from a real move', () => {
        expect(viewsDiffer({ azimuth: 10, altitude: 20 }, { azimuth: 10.05, altitude: 20.05 })).toBe(false)
        expect(viewsDiffer({ azimuth: 359.95, altitude: 20 }, { azimuth: 0.02, altitude: 20 })).toBe(false)
        expect(viewsDiffer({ azimuth: 10, altitude: 20 }, { azimuth: 11, altitude: 20 })).toBe(true)
        expect(viewsDiffer({ azimuth: 10, altitude: 20 }, { azimuth: 10, altitude: 21 })).toBe(true)
    })
})
