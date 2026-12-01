import { MeteorShower } from './meteorShowers'
import { buildNightTimeline } from './nightSky'
import {
    buildTonightPlan,
    buildUpcomingNightTimeline,
    DEEP_SKY_LIMIT,
    MIN_BODY_ALTITUDE,
    MIN_DEEP_SKY_ALTITUDE,
    scoreDeepSky,
    TonightCatalogEntry,
    TonightItem
} from './tonight'

const ORENBURG: [number, number] = [51.82, 55.17]
const winter = buildNightTimeline(ORENBURG, new Date('2026-12-01T15:00:00Z'))

const CATALOG: TonightCatalogEntry[] = [
    { id: 'NGC 224', desig: 'M 31', type: 's', mag: 3.4, ra: 10.685, dec: 41.269 },
    { id: 'NGC 1976', desig: 'M 42', type: 'en', mag: 4, ra: 83.822, dec: -5.391 },
    { id: 'M 45', type: 'sfr', mag: 1.2, ra: 56.75, dec: 24.117 },
    // Scorpius: far too southern and a summer object
    { id: 'NGC 6475', desig: 'M 7', type: 'oc', mag: 3.3, ra: 268.463, dec: -34.793 },
    // Up in the daytime in December
    { id: 'NGC 6205', desig: 'M 13', type: 'gc', mag: 5.8, ra: 250.423, dec: 36.46 }
]

const GEMINIDS: MeteorShower = {
    id: 'GEM',
    name: 'Geminids',
    nameRu: 'Геминиды',
    ra: 112,
    dec: 33,
    activeFrom: '11-19',
    activeTo: '12-24',
    peak: '12-14',
    zhr: 150
}

const PERSEIDS: MeteorShower = { ...GEMINIDS, id: 'PER', activeFrom: '07-17', activeTo: '08-24', peak: '08-12' }

describe('buildTonightPlan', () => {
    const plan = buildTonightPlan({
        timeline: winter,
        catalog: CATALOG,
        portalObjects: [
            { name: 'M31_Andromeda', ra: 10.7, dec: 41.3, photosCount: 2 },
            // In the catalogue, but nothing published yet
            { name: 'M42_NoPhotos', ra: 83.8, dec: -5.4, photosCount: 0 },
            { name: 'NoCoordinates', photosCount: 1 }
        ],
        showers: [GEMINIDS, PERSEIDS]
    })

    it('reports the dark hours of the night', () => {
        expect(plan.window?.sunLimit).toBe(-18)
        expect(plan.darkFrom!.getTime()).toBeLessThan(plan.darkTo!.getTime())
    })

    it('offers the objects that climb high in the dark, and only those', () => {
        const ids = plan.deepSky.map((item) => item.id)

        expect(ids).toStrictEqual(expect.arrayContaining(['NGC 224', 'NGC 1976', 'M 45']))
        expect(ids).not.toContain('NGC 6475')

        for (const item of plan.deepSky) {
            expect(item.bestAltitude).toBeGreaterThanOrEqual(MIN_DEEP_SKY_ALTITUDE)
            expect(item.bestTime.getTime()).toBeGreaterThanOrEqual(plan.darkFrom!.getTime())
            expect(item.bestTime.getTime()).toBeLessThanOrEqual(plan.darkTo!.getTime())
        }
    })

    it('knows which objects the archive has a photo of', () => {
        expect(plan.deepSky.find((item) => item.id === 'NGC 224')?.portalObject).toBe('M31_Andromeda')
        expect(plan.deepSky.find((item) => item.id === 'M 45')?.portalObject).toBeUndefined()
        expect(plan.deepSky.find((item) => item.id === 'NGC 1976')?.portalObject).toBeUndefined()
    })

    it('lists only the showers active that night', () => {
        expect(plan.showers.map((item) => item.id)).toStrictEqual(['GEM'])
        expect(plan.showers[0]!.zhr).toBe(150)
        expect(plan.showers[0]).toMatchObject({ peak: '12-14', activeFrom: '11-19', activeTo: '12-24' })
    })

    it('puts the Moon first and keeps low bodies out', () => {
        for (const item of plan.solarSystem) {
            expect(item.bestAltitude).toBeGreaterThanOrEqual(MIN_BODY_ALTITUDE)
        }

        const moonIndex = plan.solarSystem.findIndex((item) => item.kind === 'moon')

        expect(moonIndex).toBeLessThanOrEqual(0)

        const planets = plan.solarSystem.filter((item) => item.kind === 'planet')
        const magnitudes = planets.map((item) => item.magnitude ?? 99)

        expect(magnitudes).toStrictEqual([...magnitudes].sort((a, b) => a - b))
    })

    it('caps the deep-sky list', () => {
        const many: TonightCatalogEntry[] = Array.from({ length: 40 }, (_, index) => ({
            id: `X ${index}`,
            type: 'oc',
            mag: 5 + index / 20,
            ra: 40 + index,
            dec: 40
        }))

        const crowded = buildTonightPlan({ timeline: winter, catalog: many })

        expect(crowded.deepSky).toHaveLength(DEEP_SKY_LIMIT)
        // Brightest first when everything else is equal
        expect(crowded.deepSky[0]!.magnitude).toBeLessThanOrEqual(crowded.deepSky[1]!.magnitude!)
    })

    it('has nothing to offer under the midnight sun', () => {
        const summer = buildNightTimeline([69.65, 18.96], new Date('2026-06-21T12:00:00Z'))

        expect(buildTonightPlan({ timeline: summer, catalog: CATALOG, showers: [GEMINIDS] })).toStrictEqual({
            window: null,
            solarSystem: [],
            deepSky: [],
            showers: []
        })
    })
})

describe('buildUpcomingNightTimeline', () => {
    // Local solar noon at 55.17° E is 08:19 UTC

    it('keeps the day whose night is ahead in the afternoon', () => {
        const timeline = buildUpcomingNightTimeline(ORENBURG, new Date('2026-12-01T10:00:00Z'))

        expect(timeline.start.toISOString().slice(0, 10)).toBe('2026-12-01')
    })

    it('keeps the running night after midnight', () => {
        const timeline = buildUpcomingNightTimeline(ORENBURG, new Date('2026-12-01T21:00:00Z'))

        expect(timeline.start.toISOString().slice(0, 10)).toBe('2026-12-01')
    })

    it('moves on to the coming night once the morning has come', () => {
        // 09:00 local on 2 December: the night of 1 → 2 December is over
        const timeline = buildUpcomingNightTimeline(ORENBURG, new Date('2026-12-02T04:00:00Z'))

        expect(timeline.start.toISOString().slice(0, 10)).toBe('2026-12-02')
    })

    it('stays on a best moment in the morning twilight', () => {
        const night = buildNightTimeline(ORENBURG, new Date('2026-12-01T15:00:00Z'))
        const lastTwilight = night.times[night.sun.findLastIndex((altitude) => altitude <= -6)]!

        expect(buildUpcomingNightTimeline(ORENBURG, lastTwilight).start.getTime()).toBe(night.start.getTime())
    })

    it('has no next night to move to under the midnight sun', () => {
        const moment = new Date('2026-06-21T12:00:00Z')

        expect(buildUpcomingNightTimeline([69.65, 18.96], moment).start.getTime()).toBe(
            buildNightTimeline([69.65, 18.96], moment).start.getTime()
        )
    })
})

describe('scoreDeepSky', () => {
    const item = (override: Partial<TonightItem>): TonightItem => ({
        kind: 'dso',
        id: 'NGC 1',
        ra: 0,
        dec: 0,
        magnitude: 6,
        type: 'oc',
        bestTime: new Date(0),
        bestAltitude: 50,
        ...override
    })

    it('prefers the brighter and the higher', () => {
        expect(scoreDeepSky(item({ magnitude: 4 }))).toBeGreaterThan(scoreDeepSky(item({ magnitude: 6 })))
        expect(scoreDeepSky(item({ bestAltitude: 55 }))).toBeGreaterThan(scoreDeepSky(item({ bestAltitude: 30 })))
        expect(scoreDeepSky(item({ bestAltitude: 85 }))).toBe(scoreDeepSky(item({ bestAltitude: 60 })))
    })

    it('favours Messier objects and the ones we have photographed', () => {
        expect(scoreDeepSky(item({ desig: 'M 13' }))).toBeGreaterThan(scoreDeepSky(item({})))
        expect(scoreDeepSky(item({ portalObject: 'M13' }))).toBeGreaterThan(scoreDeepSky(item({})))
    })

    it('marks a galaxy down harder than a cluster under a bright Moon', () => {
        const cluster = scoreDeepSky(item({ moonNear: true }))
        const galaxy = scoreDeepSky(item({ moonNear: true, type: 's' }))

        expect(cluster).toBeLessThan(scoreDeepSky(item({})))
        expect(galaxy).toBeLessThan(cluster)
    })
})
