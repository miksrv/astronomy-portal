import { isArchiveStale } from './utils'

describe('isArchiveStale', () => {
    const now = new Date('2026-12-03T12:00:00Z')

    it('is fresh within two days', () => {
        expect(isArchiveStale('2026-12-01T12:30:00Z', now)).toBe(false)
    })

    it('is stale after two days', () => {
        expect(isArchiveStale('2026-12-01T11:00:00Z', now)).toBe(true)
    })

    it('is stale when nothing ever came from the archive', () => {
        expect(isArchiveStale(null, now)).toBe(true)
        expect(isArchiveStale(undefined, now)).toBe(true)
    })
})
