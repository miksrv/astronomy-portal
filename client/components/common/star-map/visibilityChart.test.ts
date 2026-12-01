import * as Astronomy from 'astronomy-engine'

import {
    BASELINE,
    buildVisibilityChart,
    CHART_WIDTH,
    hasVisibilityChart,
    MIN_USEFUL_ALTITUDE,
    toX,
    toY
} from './visibilityChart'

const ORENBURG: [number, number] = [51.82, 55.17]
const EVENING = new Date('2026-12-01T15:00:00Z')

describe('chart geometry', () => {
    it('spans the day left to right', () => {
        expect(toX(0)).toBe(0)
        expect(toX(1)).toBe(CHART_WIDTH)
    })

    it('puts the zenith on top and everything under the horizon on the baseline', () => {
        expect(toY(90)).toBeLessThan(toY(45))
        expect(toY(0)).toBe(BASELINE)
        expect(toY(-30)).toBe(BASELINE)
        expect(toY(120)).toBe(toY(90))
    })
})

describe('buildVisibilityChart', () => {
    it('charts a star through the night with its best moment in the dark', () => {
        // Capella: nearly overhead on a December night
        const chart = buildVisibilityChart({ kind: 'star', ra: 79.17, dec: 46.0 }, ORENBURG, EVENING)

        expect(chart.points.split(' ')).toHaveLength(145)
        expect(chart.best).toBeDefined()
        expect(chart.best!.altitude).toBeGreaterThan(80)
        expect(chart.best!.position).toBeGreaterThan(0.25)
        expect(chart.best!.position).toBeLessThan(0.75)
        expect(chart.momentPosition).toBeGreaterThan(0)
        expect(chart.momentPosition).toBeLessThan(1)
    })

    it('has no best moment for an object that stays down at night', () => {
        // Deep southern sky: never above the horizon from 52° N
        const chart = buildVisibilityChart({ kind: 'dso', ra: 80, dec: -69 }, ORENBURG, EVENING)

        expect(chart.best).toBeUndefined()
        expect(MIN_USEFUL_ALTITUDE).toBeGreaterThan(0)
    })

    it('shades day, twilight and night', () => {
        const chart = buildVisibilityChart({ kind: 'star', ra: 79.17, dec: 46.0 }, ORENBURG, EVENING)

        expect(chart.phases.map((span) => span.phase)).toStrictEqual(['day', 'twilight', 'night', 'twilight', 'day'])
    })

    it('marks whole hours inside the day', () => {
        const chart = buildVisibilityChart({ kind: 'star', ra: 79.17, dec: 46.0 }, ORENBURG, EVENING)

        expect(chart.ticks).toHaveLength(4)

        for (const tick of chart.ticks) {
            expect(tick.time.getTime() % 3_600_000).toBe(0)
            expect(tick.position).toBeGreaterThan(0)
            expect(tick.position).toBeLessThan(1)
        }
    })

    it('tells how far the Moon is, except for the Moon itself', () => {
        const star = buildVisibilityChart({ kind: 'star', ra: 79.17, dec: 46.0 }, ORENBURG, EVENING)
        const moon = buildVisibilityChart({ kind: 'moon', ra: 0, dec: 0, body: Astronomy.Body.Moon }, ORENBURG, EVENING)

        expect(star.moon!.separation).toBeGreaterThanOrEqual(0)
        expect(star.moon!.separation).toBeLessThanOrEqual(180)
        expect(star.moon!.illumination).toBeGreaterThanOrEqual(0)
        expect(star.moon!.illumination).toBeLessThanOrEqual(100)
        expect(moon.moon).toBeUndefined()
    })

    it('follows a planet by its body, not by the stored position', () => {
        const chart = buildVisibilityChart(
            { kind: 'planet', ra: 0, dec: -89, body: Astronomy.Body.Jupiter },
            ORENBURG,
            EVENING
        )

        // A point at −89° never rises here; Jupiter does, so the curve leaves the baseline
        const ys = chart.points.split(' ').map((point) => Number(point.split(',')[1]))

        expect(Math.min(...ys)).toBeLessThan(BASELINE)
    })
})

describe('hasVisibilityChart', () => {
    it('is drawn for everything but the Sun', () => {
        expect(hasVisibilityChart({ kind: 'sun' })).toBe(false)
        expect(hasVisibilityChart({ kind: 'star' })).toBe(true)
        expect(hasVisibilityChart({ kind: 'moon' })).toBe(true)
        expect(hasVisibilityChart({ kind: 'radiant' })).toBe(true)
    })
})
