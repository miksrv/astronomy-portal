import type { ServerResponse } from 'http'

import { setPageCacheControl } from './ssrCache'

const response = () => {
    const headers: Record<string, string> = {}
    const res = { setHeader: (name: string, value: string) => (headers[name] = value) } as unknown as ServerResponse

    return { res, headers }
}

describe('setPageCacheControl', () => {
    it('lets a guest render into the shared page cache', () => {
        const { res, headers } = response()

        setPageCacheControl(res, 'public, s-maxage=120', undefined)

        expect(headers['Cache-Control']).toBe('public, s-maxage=120')
    })

    it('keeps a signed-in render out of every shared cache', () => {
        const { res, headers } = response()

        setPageCacheControl(res, 'public, s-maxage=120', 'jwt')

        expect(headers['Cache-Control']).toBe('private, no-store')
    })
})
