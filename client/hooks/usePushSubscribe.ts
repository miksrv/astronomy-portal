import { useCallback } from 'react'

import { API } from '@/api'
import { subscribeToPush } from '@/utils/push'

/**
 * Subscribes this browser to push notifications and records the subscription on the server.
 * When the server refuses it, the browser's one is rolled back, so it never outlives the server
 * record (the toggle would show "on" with nothing ever delivered). Rejects on any failure: a
 * denied permission, an unsupported browser, the request itself.
 */
export const usePushSubscribe = () => {
    const { data: vapidData } = API.usePushGetVapidKeyQuery()
    const [subscribe, { isLoading }] = API.usePushSubscribeMutation()

    const publicKey = vapidData?.publicKey

    const subscribeBrowser = useCallback(async (): Promise<PushSubscription> => {
        if (!publicKey) {
            throw new Error('No VAPID key available')
        }

        const subscription = await subscribeToPush(publicKey)

        try {
            const { endpoint, keys } = subscription.toJSON()

            if (!endpoint || !keys?.p256dh || !keys?.auth) {
                throw new Error('Incomplete push subscription')
            }

            await subscribe({
                endpoint,
                keys: { auth: keys.auth, p256dh: keys.p256dh },
                userAgent: navigator.userAgent
            }).unwrap()
        } catch (err) {
            await subscription.unsubscribe()
            throw err
        }

        return subscription
    }, [publicKey, subscribe])

    return { hasKey: !!publicKey, isLoading, subscribeBrowser }
}
