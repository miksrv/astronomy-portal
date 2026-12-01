import * as Astronomy from 'astronomy-engine'

import { DEG, normalizeDegrees } from './angles'

/**
 * One day of sky over a place, noon to noon, sampled on a fixed step: the Sun's altitude at
 * every sample plus the rotation that turns a J2000 direction into the local horizontal
 * frame. It is the shared backbone of the two "when is it up" features — the visibility
 * chart of the info panel and the "what to see tonight" list — so both read the same night
 * and a list of a few hundred objects costs one matrix product per object and sample
 * instead of an ephemeris call.
 *
 * Altitudes here are geometric (no refraction): half a degree at the horizon does not
 * change when something is worth looking at.
 */

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

export const NIGHT_STEP_MINUTES = 10

export type NightTimeline = {
    geopos: [number, number]
    /** Local solar noon the day starts at */
    start: Date
    stepMs: number
    times: Date[]
    /** Altitude of the Sun at each sample, degrees */
    sun: number[]
    /** J2000 → horizontal rotation at each sample */
    rotations: Astronomy.RotationMatrix[]
}

/**
 * The local (mean solar) noon at or before a moment. Mean solar time is the longitude alone
 * — no timezone lookup — and is within a quarter of an hour of the true noon all year, which
 * is all a "noon to noon" window needs.
 */
export const solarNoonBefore = (longitude: number, moment: Date): Date => {
    const offsetMs = (longitude / 15) * HOUR_MS
    const local = moment.getTime() + offsetMs
    const noon = Math.floor((local - DAY_MS / 2) / DAY_MS) * DAY_MS + DAY_MS / 2

    return new Date(noon - offsetMs)
}

/** J2000 unit vector of an RA/Dec in degrees */
const toVector = (ra: number, dec: number, time: Astronomy.AstroTime): Astronomy.Vector =>
    new Astronomy.Vector(
        Math.cos(dec * DEG) * Math.cos(ra * DEG),
        Math.cos(dec * DEG) * Math.sin(ra * DEG),
        Math.sin(dec * DEG),
        time
    )

/** Altitude (degrees) of a J2000 direction under a J2000 → horizontal rotation: the frame's z axis is the zenith */
const altitudeOf = (rotation: Astronomy.RotationMatrix, vector: Astronomy.Vector): number =>
    Math.asin(Math.max(-1, Math.min(1, Astronomy.RotateVector(rotation, vector).z))) / DEG

/** J2000 RA/Dec (degrees) of a solar-system body as seen from the place */
export const bodyEquatorial = (
    body: Astronomy.Body,
    observer: Astronomy.Observer,
    date: Date
): { ra: number; dec: number } => {
    const equatorial = Astronomy.Equator(body, date, observer, false, true)

    return { ra: normalizeDegrees(equatorial.ra * 15), dec: equatorial.dec }
}

/** The day (noon to noon) that holds `moment`, sampled every `stepMinutes` */
export const buildNightTimeline = (
    geopos: [number, number],
    moment: Date,
    stepMinutes: number = NIGHT_STEP_MINUTES
): NightTimeline => {
    const observer = new Astronomy.Observer(geopos[0], geopos[1], 0)
    const start = solarNoonBefore(geopos[1], moment)
    const stepMs = stepMinutes * 60_000
    const count = Math.round(DAY_MS / stepMs)

    const times: Date[] = []
    const sun: number[] = []
    const rotations: Astronomy.RotationMatrix[] = []

    for (let index = 0; index <= count; index++) {
        const date = new Date(start.getTime() + index * stepMs)
        const time = Astronomy.MakeTime(date)
        const rotation = Astronomy.Rotation_EQJ_HOR(time, observer)
        const position = bodyEquatorial(Astronomy.Body.Sun, observer, date)

        times.push(date)
        rotations.push(rotation)
        sun.push(altitudeOf(rotation, toVector(position.ra, position.dec, time)))
    }

    return { geopos, start, stepMs, times, sun, rotations }
}

/** Altitude of a fixed J2000 position (a star, a deep-sky object) at every sample */
export const sampleFixedAltitudes = (timeline: NightTimeline, ra: number, dec: number): number[] => {
    const vector = toVector(ra, dec, Astronomy.MakeTime(timeline.start))

    return timeline.rotations.map((rotation) => altitudeOf(rotation, vector))
}

/**
 * Altitude of a solar-system body at every sample. The Moon crosses half a degree an hour
 * and the Sun moves too, so they are computed sample by sample; a planet barely moves in a
 * night and is taken where it is at the middle of the day.
 */
export const sampleBodyAltitudes = (timeline: NightTimeline, body: Astronomy.Body): number[] => {
    if (body === Astronomy.Body.Sun) {
        return timeline.sun
    }

    const observer = new Astronomy.Observer(timeline.geopos[0], timeline.geopos[1], 0)

    if (body === Astronomy.Body.Moon) {
        return timeline.times.map((date, index) => {
            const position = bodyEquatorial(body, observer, date)

            return altitudeOf(
                timeline.rotations[index] as Astronomy.RotationMatrix,
                toVector(position.ra, position.dec, Astronomy.MakeTime(date))
            )
        })
    }

    const middle = timeline.times[Math.floor(timeline.times.length / 2)] as Date
    const position = bodyEquatorial(body, observer, middle)

    return sampleFixedAltitudes(timeline, position.ra, position.dec)
}

/** Sun altitudes the night is looked for at, darkest first: astronomical, nautical, civil twilight */
export const DARK_SUN_LIMITS = [-18, -12, -6] as const

export type DarkWindow = {
    /** Sample indexes of the first and the last dark sample */
    from: number
    to: number
    /** The Sun altitude the window is measured at; above −18 means the night never gets fully dark */
    sunLimit: number
}

/** The longest unbroken run of samples with the Sun at or below `sunLimit` */
const longestRun = (sun: number[], sunLimit: number): { from: number; to: number } | null => {
    let best: { from: number; to: number } | null = null
    let from = -1

    sun.forEach((altitude, index) => {
        const dark = altitude <= sunLimit

        if (dark && from < 0) {
            from = index
        }

        if (from >= 0 && (!dark || index === sun.length - 1)) {
            const to = dark ? index : index - 1

            if (!best || to - from > best.to - best.from) {
                best = { from, to }
            }

            from = -1
        }
    })

    return best
}

/**
 * The dark hours of the day: astronomical night where there is one, otherwise the darkest
 * twilight the place gets (white nights). Null under the midnight sun.
 */
export const findDarkWindow = (timeline: NightTimeline): DarkWindow | null => {
    for (const sunLimit of DARK_SUN_LIMITS) {
        const run = longestRun(timeline.sun, sunLimit)

        if (run) {
            return { ...run, sunLimit }
        }
    }

    return null
}

export type BestMoment = { index: number; altitude: number; time: Date }

/**
 * When a body stands highest while the Sun is at or below `sunLimit`. Null when the Sun
 * never gets that low during the day.
 */
export const findBestMoment = (timeline: NightTimeline, altitudes: number[], sunLimit: number): BestMoment | null => {
    let best: BestMoment | null = null

    timeline.sun.forEach((sunAltitude, index) => {
        const altitude = altitudes[index]

        if (sunAltitude > sunLimit || altitude === undefined) {
            return
        }

        if (!best || altitude > best.altitude) {
            best = { index, altitude, time: timeline.times[index] as Date }
        }
    })

    return best
}

export type SkyPhase = 'day' | 'twilight' | 'night'

/** How dark it is at a Sun altitude: day above the horizon, night below nautical twilight */
export const skyPhase = (sunAltitude: number): SkyPhase =>
    sunAltitude > 0 ? 'day' : sunAltitude > -12 ? 'twilight' : 'night'

/** Runs of samples of one phase, as fractions of the day: [from, to, phase] */
export const getPhaseSpans = (timeline: NightTimeline): Array<{ from: number; to: number; phase: SkyPhase }> => {
    const last = timeline.sun.length - 1
    const spans: Array<{ from: number; to: number; phase: SkyPhase }> = []

    timeline.sun.forEach((altitude, index) => {
        const phase = skyPhase(altitude)
        const current = spans[spans.length - 1]

        if (current && current.phase === phase) {
            current.to = index / last
        } else {
            // A span starts where the previous one ended, so the bands leave no gap
            spans.push({ from: current ? current.to : 0, to: index / last, phase })
        }
    })

    return spans
}

/** Position of a moment within the day, 0 (noon) … 1 (next noon); clamped */
export const timelinePosition = (timeline: NightTimeline, date: Date): number =>
    Math.min(1, Math.max(0, (date.getTime() - timeline.start.getTime()) / DAY_MS))

/** Angular separation between two J2000 positions, degrees */
export const separation = (a: { ra: number; dec: number }, b: { ra: number; dec: number }): number => {
    const cosine =
        Math.sin(a.dec * DEG) * Math.sin(b.dec * DEG) +
        Math.cos(a.dec * DEG) * Math.cos(b.dec * DEG) * Math.cos((a.ra - b.ra) * DEG)

    return Math.acos(Math.max(-1, Math.min(1, cosine))) / DEG
}
