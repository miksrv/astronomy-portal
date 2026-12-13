import { ApiModel } from '@/api'
import { DateTime } from '@/api/types'

/**
 * The few fields the prev/next links render: the page props carry these, not the whole event with its text.
 * `null` instead of optional fields: JSON page props can't carry `undefined`.
 */
export interface EventNavItem {
    id: string
    title: string
    date: DateTime | null
    coverFileName: string | null
    coverFileExt: string | null
}

const toNavItem = ({ id, title, date, coverFileName, coverFileExt }: ApiModel.Event): EventNavItem => ({
    id,
    title,
    date: date ?? null,
    coverFileName: coverFileName ?? null,
    coverFileExt: coverFileExt ?? null
})

/**
 * The neighbours of an event as the archive lists them, newest first: `prevEvent` is the newer one
 * (above it in the list), `nextEvent` the older one.
 * Both are `null` when the event is not in the list.
 */
export const getAdjacentEvents = (
    events: ApiModel.Event[] | undefined,
    eventId: string
): { prevEvent: EventNavItem | null; nextEvent: EventNavItem | null } => {
    const sorted = [...(events || [])].sort((a, b) => {
        const dateA = a?.date?.date ? new Date(a.date.date).getTime() : 0
        const dateB = b?.date?.date ? new Date(b.date.date).getTime() : 0
        return dateA - dateB
    })

    const index = sorted.findIndex(({ id }) => id === eventId)

    if (index === -1) {
        return { prevEvent: null, nextEvent: null }
    }

    const prev = sorted[index + 1]
    const next = sorted[index - 1]

    return { prevEvent: prev ? toNavItem(prev) : null, nextEvent: next ? toNavItem(next) : null }
}
