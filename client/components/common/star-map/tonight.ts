import * as Astronomy from 'astronomy-engine'

import { fetchJson } from './catalogs'
import { isShowerActive, MeteorShower } from './meteorShowers'
import {
    bodyEquatorial,
    buildNightTimeline,
    DarkWindow,
    findBestMoment,
    findDarkWindow,
    NightTimeline,
    sampleBodyAltitudes,
    sampleFixedAltitudes,
    separation
} from './nightSky'

/**
 * "What to see tonight": the handful of objects worth pointing at during the coming night
 * at the visitor's place — the Moon and the planets, the best deep-sky objects and the
 * meteor showers that are active. Pure planning math on top of nightSky.ts; the panel that
 * shows it is StarMapTonight.
 */

/** One entry of /data/tonight-dsos.json: the Messier list plus the named bright objects */
export type TonightCatalogEntry = {
    /** Catalog id, the key of dsonames.json: 'NGC 224' */
    id: string
    /** d3-celestial's object type code: 'oc', 'gc', 's', 'pn'… */
    type: string
    mag: number
    /** J2000 degrees */
    ra: number
    dec: number
    /** Popular designation when it differs from the id: 'M 31' */
    desig?: string
    /** The longer side, arcminutes */
    size?: number
    /** Proper name, English and Russian, when the object has one */
    name?: string
    ru?: string
}

let catalogPromise: Promise<TonightCatalogEntry[]> | null = null

export const loadTonightCatalog = (): Promise<TonightCatalogEntry[]> => {
    catalogPromise ??= fetchJson<TonightCatalogEntry[]>('/data/tonight-dsos.json').catch((error) => {
        catalogPromise = null
        console.error(error)
        return []
    })

    return catalogPromise
}

export type TonightItemKind = 'moon' | 'planet' | 'dso' | 'radiant'

export type TonightItem = {
    kind: TonightItemKind
    /** astronomy-engine Body, catalog id or shower id */
    id: string
    /** J2000 degrees, where it is at its best moment */
    ra: number
    dec: number
    magnitude?: number
    /** Deep-sky objects: the type code and the popular designation */
    type?: string
    desig?: string
    /** Deep-sky objects: the proper name, English and Russian */
    name?: string
    nameRu?: string
    /** When it stands highest in the dark, and how high */
    bestTime: Date
    bestAltitude: number
    /** A bright Moon is up and close at that moment: faint detail will be washed out */
    moonNear?: boolean
    /** The Moon: lit fraction, percent. A shower: meteors per hour at the peak */
    illumination?: number
    zhr?: number
    /** A shower: its peak and activity window, 'MM-DD' */
    peak?: string
    activeFrom?: string
    activeTo?: string
    /** Name of the portal object at this place, when the archive has a photo of it */
    portalObject?: string
}

export type TonightPlan = {
    /** Null when the place has no dark hours at all (midnight sun) */
    window: DarkWindow | null
    darkFrom?: Date
    darkTo?: Date
    solarSystem: TonightItem[]
    deepSky: TonightItem[]
    showers: TonightItem[]
}

const PLANETS = [
    Astronomy.Body.Mercury,
    Astronomy.Body.Venus,
    Astronomy.Body.Mars,
    Astronomy.Body.Jupiter,
    Astronomy.Body.Saturn,
    Astronomy.Body.Uranus,
    Astronomy.Body.Neptune
] as const

/** A planet or the Moon is worth a look in twilight already; a deep-sky object needs the dark */
const BRIGHT_BODY_SUN_LIMIT = -6

/** Below these best altitudes an object stays in the haze over the horizon */
export const MIN_BODY_ALTITUDE = 10
export const MIN_DEEP_SKY_ALTITUDE = 25
export const MIN_RADIANT_ALTITUDE = 20

/** How many deep-sky objects the list offers: a plan for one evening, not a catalog */
export const DEEP_SKY_LIMIT = 12

/** The Moon spoils faint objects when it is this lit, above the horizon and this close */
const BRIGHT_MOON_FRACTION = 0.3
const MOON_NEAR_DEGREES = 30

/** A portal object this close to a catalog object is the same thing on the sky */
const SAME_OBJECT_DEGREES = 0.4

/** Galaxies and nebulae lose the most to moonlight; clusters hold up */
const DIFFUSE_TYPES = new Set(['s', 'e', 'i', 'sd', 's0', 'g', 'gg', 'bn', 'en', 'rn', 'sfr', 'pn', 'snr'])

/** A portal object as the objects list gives it; only one with photos earns the "has a photo" mark */
export type PortalObjectPosition = { name: string; ra?: number; dec?: number; photosCount?: number }

const DAY_MS = 86_400_000

/**
 * The day whose night is still ahead of (or around) a moment. The noon-to-noon day that
 * holds a morning moment is the one whose night has just ended, so once the Sun is up for
 * good (past the last sample of civil twilight) the plan moves on to the next day.
 */
export const buildUpcomingNightTimeline = (geopos: [number, number], moment: Date): NightTimeline => {
    const timeline = buildNightTimeline(geopos, moment)
    const lastTwilight = timeline.sun.findLastIndex((altitude) => altitude <= BRIGHT_BODY_SUN_LIMIT)

    if (lastTwilight >= 0 && moment.getTime() > (timeline.times[lastTwilight] as Date).getTime()) {
        return buildNightTimeline(geopos, new Date(timeline.start.getTime() + DAY_MS + 60_000))
    }

    return timeline
}

/**
 * How much an object deserves a place in tonight's list: brightness first, then how high it
 * climbs (nothing gained above 60°), a Messier number, a photo in our archive, and a penalty
 * for moonlight on the faint diffuse ones.
 */
export const scoreDeepSky = (item: TonightItem): number => {
    const brightness = (10 - (item.magnitude ?? 10)) * 6
    const height = Math.min(item.bestAltitude, 60) * 0.5
    const messier = item.desig?.startsWith('M ') || item.id.startsWith('M ') ? 6 : 0
    const photo = item.portalObject ? 8 : 0
    const moon = item.moonNear ? (DIFFUSE_TYPES.has(item.type ?? '') ? 25 : 8) : 0

    return brightness + height + messier + photo - moon
}

export type TonightInput = {
    timeline: NightTimeline
    catalog: TonightCatalogEntry[]
    portalObjects?: PortalObjectPosition[]
    showers?: MeteorShower[] | null
}

export const buildTonightPlan = ({ timeline, catalog, portalObjects, showers }: TonightInput): TonightPlan => {
    const window = findDarkWindow(timeline)

    if (!window) {
        return { window: null, solarSystem: [], deepSky: [], showers: [] }
    }

    const observer = new Astronomy.Observer(timeline.geopos[0], timeline.geopos[1], 0)
    const moonAltitudes = sampleBodyAltitudes(timeline, Astronomy.Body.Moon)
    const moonFraction = Astronomy.Illumination(
        Astronomy.Body.Moon,
        timeline.times[Math.floor((window.from + window.to) / 2)] as Date
    ).phase_fraction

    /** Whether moonlight gets in the way of a position at a sample */
    const isMoonNear = (position: { ra: number; dec: number }, index: number): boolean => {
        if (moonFraction < BRIGHT_MOON_FRACTION || (moonAltitudes[index] ?? -90) <= 0) {
            return false
        }

        const moon = bodyEquatorial(Astronomy.Body.Moon, observer, timeline.times[index] as Date)

        return separation(position, moon) < MOON_NEAR_DEGREES
    }

    const solarSystem: TonightItem[] = []

    const moonBest = findBestMoment(timeline, moonAltitudes, BRIGHT_BODY_SUN_LIMIT)

    if (moonBest && moonBest.altitude >= MIN_BODY_ALTITUDE) {
        const position = bodyEquatorial(Astronomy.Body.Moon, observer, moonBest.time)

        solarSystem.push({
            kind: 'moon',
            id: Astronomy.Body.Moon,
            ...position,
            magnitude: Astronomy.Illumination(Astronomy.Body.Moon, moonBest.time).mag,
            bestTime: moonBest.time,
            bestAltitude: moonBest.altitude,
            illumination: moonFraction * 100
        })
    }

    for (const body of PLANETS) {
        const best = findBestMoment(timeline, sampleBodyAltitudes(timeline, body), BRIGHT_BODY_SUN_LIMIT)

        if (!best || best.altitude < MIN_BODY_ALTITUDE) {
            continue
        }

        solarSystem.push({
            kind: 'planet',
            id: body,
            ...bodyEquatorial(body, observer, best.time),
            magnitude: Math.round(Astronomy.Illumination(body, best.time).mag * 10) / 10,
            bestTime: best.time,
            bestAltitude: best.altitude
        })
    }

    // The Moon leads, the planets follow brightest first
    solarSystem.sort(
        (a, b) => Number(b.kind === 'moon') - Number(a.kind === 'moon') || (a.magnitude ?? 99) - (b.magnitude ?? 99)
    )

    const portal = (portalObjects ?? []).filter(
        (object): object is Required<PortalObjectPosition> =>
            typeof object.ra === 'number' && typeof object.dec === 'number' && (object.photosCount ?? 0) > 0
    )

    const deepSky: TonightItem[] = []

    for (const entry of catalog) {
        const best = findBestMoment(timeline, sampleFixedAltitudes(timeline, entry.ra, entry.dec), window.sunLimit)

        if (!best || best.altitude < MIN_DEEP_SKY_ALTITUDE) {
            continue
        }

        deepSky.push({
            kind: 'dso',
            id: entry.id,
            ra: entry.ra,
            dec: entry.dec,
            magnitude: entry.mag,
            type: entry.type,
            desig: entry.desig,
            name: entry.name,
            nameRu: entry.ru,
            bestTime: best.time,
            bestAltitude: best.altitude,
            moonNear: isMoonNear(entry, best.index),
            portalObject: portal.find((object) => separation(entry, object) < SAME_OBJECT_DEGREES)?.name
        })
    }

    deepSky.sort((a, b) => scoreDeepSky(b) - scoreDeepSky(a))

    const active: TonightItem[] = []
    const middle = timeline.times[Math.floor((window.from + window.to) / 2)] as Date

    for (const shower of showers ?? []) {
        if (!isShowerActive(shower, middle)) {
            continue
        }

        const best = findBestMoment(timeline, sampleFixedAltitudes(timeline, shower.ra, shower.dec), window.sunLimit)

        if (!best || best.altitude < MIN_RADIANT_ALTITUDE) {
            continue
        }

        active.push({
            kind: 'radiant',
            id: shower.id,
            ra: shower.ra,
            dec: shower.dec,
            bestTime: best.time,
            bestAltitude: best.altitude,
            zhr: shower.zhr,
            peak: shower.peak,
            activeFrom: shower.activeFrom,
            activeTo: shower.activeTo,
            moonNear: moonFraction >= BRIGHT_MOON_FRACTION && (moonAltitudes[best.index] ?? -90) > 0
        })
    }

    active.sort((a, b) => (b.zhr ?? 0) - (a.zhr ?? 0))

    return {
        window,
        darkFrom: timeline.times[window.from],
        darkTo: timeline.times[window.to],
        solarSystem,
        deepSky: deepSky.slice(0, DEEP_SKY_LIMIT),
        showers: active
    }
}
