import { DEG, normalizeDegrees, shortestAngleDeg } from './angles'
import { clampView, HorizonView } from './horizonView'

/**
 * "Point the phone at the sky": turning the device's orientation sensors into the direction
 * its back camera looks at, so horizon mode can follow the phone instead of a finger.
 *
 * The W3C device frame is x to the right of the screen, y to its top, z out of the screen
 * towards the viewer; `alpha`/`beta`/`gamma` are the Z-X'-Y'' rotations that take the Earth
 * frame (x east, y north, z up) to it. The camera looks along −z, so its direction in the
 * Earth frame is minus the third column of that rotation matrix. The roll of the phone
 * around that direction is deliberately ignored: horizon mode always draws the horizon
 * level (horizonView.ts).
 *
 * Pure math, no DOM: the sensor wiring is in useDeviceOrientationView.
 */

/**
 * Where the back of the device points, from north-referenced Euler angles in degrees
 * (`alpha` counterclockwise from north, as `deviceorientationabsolute` reports it).
 */
export const orientationToView = (alpha: number, beta: number, gamma: number): HorizonView => {
    const cosA = Math.cos(alpha * DEG)
    const sinA = Math.sin(alpha * DEG)
    const cosB = Math.cos(beta * DEG)
    const sinB = Math.sin(beta * DEG)
    const cosG = Math.cos(gamma * DEG)
    const sinG = Math.sin(gamma * DEG)

    const east = -(cosG * sinA * sinB + cosA * sinG)
    const north = -(sinA * sinG - cosA * cosG * sinB)
    const up = -(cosB * cosG)

    return {
        azimuth: normalizeDegrees(Math.atan2(east, north) / DEG),
        altitude: Math.asin(Math.max(-1, Math.min(1, up))) / DEG
    }
}

export type OrientationReading = {
    alpha: number | null
    beta: number | null
    gamma: number | null
    /** True when `alpha` is already measured from north */
    absolute?: boolean
    /** iOS Safari: compass heading of the device's top, degrees clockwise from north */
    webkitCompassHeading?: number | null
}

/**
 * Up to this tilt the iOS compass heading is trustworthy. Past it — the phone raised towards
 * the sky — iOS reports the heading of the screen's top edge folded over, half a turn off, so
 * the offset learned while the phone was lower is kept and the gyroscope carries it.
 */
export const COMPASS_TRUST_BETA = 65

export type NorthState = {
    /** Degrees to add to a relative `alpha` to make it north-referenced; null until learned */
    offset: number | null
}

/**
 * The north-referenced `alpha` of a reading, or null when north is not known yet.
 *
 * Android's `deviceorientationabsolute` carries it directly. iOS gives an `alpha` with an
 * arbitrary zero plus a separate compass heading, so the difference between the two is
 * learned (and refreshed while the phone is held low enough for the compass to be right)
 * and applied to every reading. `state` is updated in place.
 */
export const resolveNorthAlpha = (reading: OrientationReading, state: NorthState): number | null => {
    if (reading.alpha == null) {
        return null
    }

    if (reading.absolute) {
        return normalizeDegrees(reading.alpha)
    }

    const heading = reading.webkitCompassHeading

    if (typeof heading === 'number' && Number.isFinite(heading) && Math.abs(reading.beta ?? 0) < COMPASS_TRUST_BETA) {
        const measured = normalizeDegrees(360 - heading - reading.alpha)

        if (state.offset == null) {
            state.offset = measured
        } else {
            // Ease towards the new measurement the short way round: the compass is noisy
            const delta = ((measured - state.offset + 540) % 360) - 180

            state.offset = normalizeDegrees(state.offset + delta * 0.1)
        }
    }

    return state.offset == null ? null : normalizeDegrees(reading.alpha + state.offset)
}

/** A reading turned into a view direction; null while north is unknown or the sensor is silent */
export const readingToView = (reading: OrientationReading, state: NorthState): HorizonView | null => {
    const alpha = resolveNorthAlpha(reading, state)

    if (alpha == null || reading.beta == null || reading.gamma == null) {
        return null
    }

    return clampView(orientationToView(alpha, reading.beta, reading.gamma))
}

/**
 * Move a view a fraction of the way towards a target, azimuth the short way round. The
 * sensors jitter by a degree or so; easing each frame hides that without a visible lag.
 */
export const easeView = (current: HorizonView, target: HorizonView, factor: number): HorizonView => {
    const delta = ((target.azimuth - current.azimuth + 540) % 360) - 180

    return clampView({
        azimuth: current.azimuth + delta * factor,
        altitude: current.altitude + (target.altitude - current.altitude) * factor
    })
}

/** Whether two views differ enough to be worth a redraw of the whole sky */
export const viewsDiffer = (a: HorizonView, b: HorizonView, threshold: number = 0.15): boolean =>
    shortestAngleDeg(a.azimuth - b.azimuth) > threshold || Math.abs(a.altitude - b.altitude) > threshold
