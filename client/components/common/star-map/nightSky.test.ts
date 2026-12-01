import * as Astronomy from 'astronomy-engine'

import {
    buildNightTimeline,
    findBestMoment,
    findDarkWindow,
    getPhaseSpans,
    sampleBodyAltitudes,
    sampleFixedAltitudes,
    separation,
    skyPhase,
    solarNoonBefore,
    timelinePosition
} from './nightSky'
import { equatorialToHorizontal } from './objectInfo'

const ORENBURG: [number, number] = [51.82, 55.17]
const WINTER_EVENING = new Date('2026-12-01T15:00:00Z')

describe('solarNoonBefore', () => {
    it('is noon by the Sun at the longitude, at or before the moment', () => {
        // 55.17° E is 3 h 40 m 41 s ahead of Greenwich: local noon is 08:19:19 UTC
        const noon = solarNoonBefore(55.17, WINTER_EVENING)

        expect(noon.toISOString()).toBe('2026-12-01T08:19:19.200Z')
    })

    it('steps back a day before today’s noon', () => {
        const noon = solarNoonBefore(55.17, new Date('2026-12-01T02:00:00Z'))

        expect(noon.toISOString().slice(0, 10)).toBe('2026-11-30')
    })

    it('holds for western longitudes', () => {
        const moment = new Date('2026-06-10T03:00:00Z')
        const noon = solarNoonBefore(-120, moment)

        expect(noon.getTime()).toBeLessThanOrEqual(moment.getTime())
        expect(moment.getTime() - noon.getTime()).toBeLessThan(86_400_000)
        expect(noon.toISOString()).toBe('2026-06-09T20:00:00.000Z')
    })
})

describe('buildNightTimeline', () => {
    const timeline = buildNightTimeline(ORENBURG, WINTER_EVENING)

    it('covers one day on a ten minute step, ends included', () => {
        expect(timeline.times).toHaveLength(145)
        expect(timeline.sun).toHaveLength(145)
        expect(timeline.times[144]!.getTime() - timeline.times[0]!.getTime()).toBe(86_400_000)
    })

    it('has the Sun up at noon and far below the horizon at midnight', () => {
        expect(timeline.sun[0]).toBeGreaterThan(10)
        expect(timeline.sun[72]).toBeLessThan(-50)
    })

    it('agrees with the info panel’s altitude for a fixed star', () => {
        // Capella, high in a December night
        const altitudes = sampleFixedAltitudes(timeline, 79.17, 46.0)

        for (const index of [40, 72, 100]) {
            const expected = equatorialToHorizontal(79.17, 46.0, ORENBURG, timeline.times[index]!).altitude

            // The panel's value carries refraction, a few arcminutes this high up
            expect(altitudes[index]).toBeCloseTo(expected, 0)
        }
    })

    it('follows the Moon sample by sample', () => {
        const altitudes = sampleBodyAltitudes(timeline, Astronomy.Body.Moon)
        const observer = new Astronomy.Observer(ORENBURG[0], ORENBURG[1], 0)
        const date = timeline.times[72]!
        const equator = Astronomy.Equator(Astronomy.Body.Moon, date, observer, true, true)
        const expected = Astronomy.Horizon(date, observer, equator.ra, equator.dec).altitude

        expect(altitudes).toHaveLength(145)
        expect(altitudes[72]).toBeCloseTo(expected, 0)
    })

    it('hands back the Sun’s own samples for the Sun', () => {
        expect(sampleBodyAltitudes(timeline, Astronomy.Body.Sun)).toBe(timeline.sun)
    })
})

describe('findDarkWindow', () => {
    it('finds the astronomical night in winter', () => {
        const timeline = buildNightTimeline(ORENBURG, WINTER_EVENING)
        const window = findDarkWindow(timeline)

        expect(window?.sunLimit).toBe(-18)
        // A December night at 52° N is dark for well over ten hours
        expect((window!.to - window!.from) * 10).toBeGreaterThan(600)
        expect(timeline.sun[window!.from]).toBeLessThanOrEqual(-18)
        expect(timeline.sun[window!.to]).toBeLessThanOrEqual(-18)
    })

    it('falls back to twilight in the white nights', () => {
        const window = findDarkWindow(buildNightTimeline([59.94, 30.31], new Date('2026-06-21T12:00:00Z')))

        expect(window).not.toBeNull()
        expect(window!.sunLimit).toBeGreaterThan(-18)
    })

    it('finds nothing under the midnight sun', () => {
        expect(findDarkWindow(buildNightTimeline([69.65, 18.96], new Date('2026-06-21T12:00:00Z')))).toBeNull()
    })
})

describe('findBestMoment', () => {
    const timeline = buildNightTimeline(ORENBURG, WINTER_EVENING)

    it('is the highest point while it is dark', () => {
        const altitudes = sampleFixedAltitudes(timeline, 79.17, 46.0)
        const best = findBestMoment(timeline, altitudes, -18)

        expect(best).not.toBeNull()
        expect(best!.altitude).toBeGreaterThan(80)
        expect(timeline.sun[best!.index]).toBeLessThanOrEqual(-18)
        expect(best!.time).toBe(timeline.times[best!.index])
    })

    it('ignores a culmination in daylight', () => {
        // Opposite the midnight sky: culminates around noon, low at night
        const altitudes = sampleFixedAltitudes(timeline, 248, -22)
        const best = findBestMoment(timeline, altitudes, -18)

        expect(best!.altitude).toBeLessThan(Math.max(...altitudes))
    })

    it('answers nothing when the Sun never gets that low', () => {
        const summer = buildNightTimeline([69.65, 18.96], new Date('2026-06-21T12:00:00Z'))

        expect(findBestMoment(summer, sampleFixedAltitudes(summer, 79.17, 46.0), -6)).toBeNull()
    })
})

describe('phases and positions', () => {
    const timeline = buildNightTimeline(ORENBURG, WINTER_EVENING)

    it('names the phase of a Sun altitude', () => {
        expect(skyPhase(5)).toBe('day')
        expect(skyPhase(-3)).toBe('twilight')
        expect(skyPhase(-12)).toBe('night')
    })

    it('splits the day into bands without gaps', () => {
        const spans = getPhaseSpans(timeline)

        expect(spans.map((span) => span.phase)).toStrictEqual(['day', 'twilight', 'night', 'twilight', 'day'])
        expect(spans[0]!.from).toBe(0)
        expect(spans[spans.length - 1]!.to).toBe(1)

        for (let index = 1; index < spans.length; index++) {
            expect(spans[index]!.from).toBe(spans[index - 1]!.to)
        }
    })

    it('places a moment within the day', () => {
        expect(timelinePosition(timeline, timeline.start)).toBe(0)
        expect(timelinePosition(timeline, new Date(timeline.start.getTime() + 43_200_000))).toBe(0.5)
        expect(timelinePosition(timeline, new Date(timeline.start.getTime() - 1000))).toBe(0)
        expect(timelinePosition(timeline, new Date(timeline.start.getTime() + 2 * 86_400_000))).toBe(1)
    })

    it('measures the separation of two positions', () => {
        expect(separation({ ra: 10, dec: 0 }, { ra: 40, dec: 0 })).toBeCloseTo(30)
        expect(separation({ ra: 0, dec: 90 }, { ra: 123, dec: 0 })).toBeCloseTo(90)
        expect(separation({ ra: 350, dec: 10 }, { ra: 350, dec: 10 })).toBeCloseTo(0)
    })
})
