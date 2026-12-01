import * as Astronomy from 'astronomy-engine'

import {
    bodyEquatorial,
    buildNightTimeline,
    findBestMoment,
    findDarkWindow,
    getPhaseSpans,
    NightTimeline,
    sampleBodyAltitudes,
    sampleFixedAltitudes,
    separation,
    SkyPhase,
    timelinePosition
} from './nightSky'
import { ObjectInfoData } from './objectInfo'

/**
 * The small "how high through the night" chart of the info panel: the object's altitude over
 * the day the map shows (noon to noon at the place), the dark hours shaded, the selected
 * moment and the best one marked. Geometry and numbers only; StarMapVisibilityChart draws it.
 */

export const CHART_WIDTH = 220
export const CHART_HEIGHT = 64
/** Room for the hour labels under the plot */
export const CHART_AXIS_HEIGHT = 12

const PLOT_HEIGHT = CHART_HEIGHT - CHART_AXIS_HEIGHT
/** Headroom so the curve's stroke is not clipped at the zenith */
const PLOT_TOP = 3

export const toX = (position: number): number => position * CHART_WIDTH

/** y of an altitude; everything under the horizon sits on the baseline */
export const toY = (altitude: number): number =>
    PLOT_TOP + (1 - Math.max(0, Math.min(90, altitude)) / 90) * (PLOT_HEIGHT - PLOT_TOP)

export const BASELINE = toY(0)

/** A planet or the Moon is worth looking at in twilight already */
const BRIGHT_BODY_SUN_LIMIT = -6

/** Under this best altitude the object is not really up that night */
export const MIN_USEFUL_ALTITUDE = 5

export type VisibilityChartData = {
    /** SVG points of the altitude curve */
    points: string
    phases: Array<{ from: number; to: number; phase: SkyPhase }>
    /** Where the selected moment sits, 0..1 */
    momentPosition: number
    /** The best moment of the night, when the object gets usefully high in the dark */
    best?: { position: number; altitude: number; time: Date }
    /** Hour marks of the axis: position 0..1 and the instant, for a label in the place's clock */
    ticks: Array<{ position: number; time: Date }>
    /** Separation from the Moon at the selected moment and the Moon's lit share (not for the Moon itself) */
    moon?: { separation: number; illumination: number }
}

const HOUR_MS = 3_600_000

/** Whole UTC hours of the day, every six: 4 marks. The caller labels them in the place's clock. */
const buildTicks = (timeline: NightTimeline): VisibilityChartData['ticks'] => {
    const first = Math.ceil(timeline.start.getTime() / HOUR_MS) * HOUR_MS
    const ticks: VisibilityChartData['ticks'] = []

    for (let hour = 3; hour < 24; hour += 6) {
        const time = new Date(first + hour * HOUR_MS)

        ticks.push({ position: timelinePosition(timeline, time), time })
    }

    return ticks
}

/** Whether the panel shows the chart for this object: everything but the Sun, whose "night" is the day */
export const hasVisibilityChart = (info: Pick<ObjectInfoData, 'kind'>): boolean => info.kind !== 'sun'

export const buildVisibilityChart = (
    info: Pick<ObjectInfoData, 'kind' | 'ra' | 'dec' | 'body'>,
    geopos: [number, number],
    date: Date
): VisibilityChartData => {
    const timeline = buildNightTimeline(geopos, date)
    const isBody = (info.kind === 'moon' || info.kind === 'planet') && info.body !== undefined
    const altitudes = isBody
        ? sampleBodyAltitudes(timeline, info.body as Astronomy.Body)
        : sampleFixedAltitudes(timeline, info.ra, info.dec)

    const last = altitudes.length - 1
    const points = altitudes.map((altitude, index) => `${toX(index / last).toFixed(1)},${toY(altitude).toFixed(1)}`)

    const window = findDarkWindow(timeline)
    const sunLimit = isBody ? BRIGHT_BODY_SUN_LIMIT : (window?.sunLimit ?? BRIGHT_BODY_SUN_LIMIT)
    const best = findBestMoment(timeline, altitudes, sunLimit)

    const data: VisibilityChartData = {
        points: points.join(' '),
        phases: getPhaseSpans(timeline),
        momentPosition: timelinePosition(timeline, date),
        ticks: buildTicks(timeline)
    }

    if (best && best.altitude >= MIN_USEFUL_ALTITUDE) {
        data.best = { position: best.index / last, altitude: best.altitude, time: best.time }
    }

    if (info.kind !== 'moon') {
        const observer = new Astronomy.Observer(geopos[0], geopos[1], 0)

        data.moon = {
            separation: separation(info, bodyEquatorial(Astronomy.Body.Moon, observer, date)),
            illumination: Astronomy.Illumination(Astronomy.Body.Moon, date).phase_fraction * 100
        }
    }

    return data
}
