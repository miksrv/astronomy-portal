import { renderHook } from '@testing-library/react'

import { API } from '@/api'
import { subscribeToPush } from '@/utils/push'

import { usePushSubscribe } from './usePushSubscribe'

jest.mock('@/api')
jest.mock('@/utils/push')

const mockSubscribe = jest.fn()
const mockUnsubscribe = jest.fn()

const mockBrowserSubscription = (keys?: Record<string, string>) =>
    jest.mocked(subscribeToPush).mockResolvedValue({
        toJSON: () => ({ endpoint: 'https://push.example.com/1', keys }),
        unsubscribe: mockUnsubscribe
    } as unknown as PushSubscription)

describe('usePushSubscribe', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(API.usePushGetVapidKeyQuery as jest.Mock).mockReturnValue({ data: { publicKey: 'key' } })
        ;(API.usePushSubscribeMutation as jest.Mock).mockReturnValue([mockSubscribe, { isLoading: false }])
        mockBrowserSubscription({ auth: 'a', p256dh: 'p' })
    })

    it('records the browser subscription on the server', async () => {
        mockSubscribe.mockReturnValue({ unwrap: () => Promise.resolve() })
        const { result } = renderHook(() => usePushSubscribe())

        await result.current.subscribeBrowser()

        expect(mockSubscribe).toHaveBeenCalledWith(
            expect.objectContaining({ endpoint: 'https://push.example.com/1', keys: { auth: 'a', p256dh: 'p' } })
        )
        expect(mockUnsubscribe).not.toHaveBeenCalled()
    })

    it('rolls the browser subscription back when the server refuses it', async () => {
        mockSubscribe.mockReturnValue({ unwrap: () => Promise.reject(new Error('500')) })
        const { result } = renderHook(() => usePushSubscribe())

        await expect(result.current.subscribeBrowser()).rejects.toThrow('500')
        expect(mockUnsubscribe).toHaveBeenCalledTimes(1)
    })

    it('rolls back a subscription without its keys', async () => {
        mockBrowserSubscription(undefined)
        const { result } = renderHook(() => usePushSubscribe())

        await expect(result.current.subscribeBrowser()).rejects.toThrow('Incomplete push subscription')
        expect(mockSubscribe).not.toHaveBeenCalled()
        expect(mockUnsubscribe).toHaveBeenCalledTimes(1)
    })

    it('never asks the browser without the server key', async () => {
        ;(API.usePushGetVapidKeyQuery as jest.Mock).mockReturnValue({ data: undefined })
        const { result } = renderHook(() => usePushSubscribe())

        expect(result.current.hasKey).toBe(false)
        await expect(result.current.subscribeBrowser()).rejects.toThrow('No VAPID key available')
        expect(subscribeToPush).not.toHaveBeenCalled()
    })
})
