import { ApiModel } from '@/api'

import { getAdjacentEvents } from './adjacentEvents'

const event = (id: string, date: string): ApiModel.Event =>
    ({ id, title: `Event ${id}`, content: 'long text', date: { date } }) as ApiModel.Event

const events = [event('b', '2026-05-01'), event('a', '2026-01-01'), event('c', '2026-09-01')]

describe('getAdjacentEvents', () => {
    it('returns the newer event as prev and the older one as next', () => {
        const { prevEvent, nextEvent } = getAdjacentEvents(events, 'b')

        expect(prevEvent?.id).toBe('c')
        expect(nextEvent?.id).toBe('a')
    })

    it('keeps only the fields the links render, with null instead of undefined', () => {
        const { prevEvent } = getAdjacentEvents(events, 'b')

        expect(prevEvent).toStrictEqual({
            id: 'c',
            title: 'Event c',
            date: { date: '2026-09-01' },
            coverFileName: null,
            coverFileExt: null
        })
    })

    it('returns null at the ends of the list and for an unknown event', () => {
        expect(getAdjacentEvents(events, 'c').prevEvent).toBeNull()
        expect(getAdjacentEvents(events, 'a').nextEvent).toBeNull()
        expect(getAdjacentEvents(events, 'x')).toStrictEqual({ prevEvent: null, nextEvent: null })
        expect(getAdjacentEvents(undefined, 'a')).toStrictEqual({ prevEvent: null, nextEvent: null })
    })
})
