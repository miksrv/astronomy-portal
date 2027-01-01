import React, { useEffect, useState } from 'react'
import { Checkbox, Container, Message } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { API } from '@/api'
import { usePushSubscribe } from '@/hooks/usePushSubscribe'
import { getCurrentPushSubscription, getPushPermissionState, unsubscribeFromPush } from '@/utils/push'

import styles from './styles.module.sass'

export const PushNotificationToggle: React.FC = () => {
    const { t } = useTranslation()

    const { hasKey, isLoading: subscribeLoading, subscribeBrowser } = usePushSubscribe()
    const [unsubscribe, { isLoading: unsubscribeLoading }] = API.usePushUnsubscribeMutation()

    const [permission, setPermission] = useState<NotificationPermission>('default')
    const [subscription, setSubscription] = useState<PushSubscription | null>(null)
    const [initialized, setInitialized] = useState(false)
    const [isProcessing, setIsProcessing] = useState(false)
    const [error, setError] = useState<string | undefined>()

    useEffect(() => {
        setPermission(getPushPermissionState())

        void getCurrentPushSubscription().then((current) => {
            setSubscription(current)
            setInitialized(true)
        })
    }, [])

    // subscribeLoading/unsubscribeLoading only cover the RTK Query mutation
    // itself, not the browser's own (un)subscribe - the native
    // permission prompt and pushManager (un)subscribe calls that run before/
    // after it. Without isProcessing, the checkbox stayed enabled and
    // visibly unchanged during that gap, reading as "nothing happened" while
    // handleChange was in fact already running.
    const isBusy = subscribeLoading || unsubscribeLoading || isProcessing || !initialized

    const handleChange = async (checked: boolean) => {
        setError(undefined)
        setIsProcessing(true)

        try {
            if (checked) {
                if (!hasKey) {
                    setError(
                        t(
                            'pages.profile.push-error-no-key',
                            'Не удалось получить ключ для push-уведомлений, попробуйте позже'
                        )
                    )
                    return
                }

                setSubscription(await subscribeBrowser())
                setPermission(getPushPermissionState())
            } else {
                const previousSubscription = subscription

                // Tell the server first: if this fails, keep the browser
                // subscription intact so the two stay in sync (the toggle
                // remains "on", matching the still-present server row)
                // instead of silently orphaning the server-side record.
                if (previousSubscription?.endpoint) {
                    await unsubscribe({ endpoint: previousSubscription.endpoint }).unwrap()
                }

                await unsubscribeFromPush()

                setSubscription(null)
            }
        } catch {
            setError(t('pages.profile.push-error-generic', 'Не удалось изменить настройки push-уведомлений'))
        } finally {
            setIsProcessing(false)
        }
    }

    const isDenied = permission === 'denied'

    return (
        <Container className={styles.pushToggleContainer}>
            <Checkbox
                label={t('pages.profile.push-toggle-label', 'Push-уведомления в браузере')}
                checked={Boolean(subscription)}
                disabled={isDenied || isBusy}
                onChange={(e) => void handleChange(e.target.checked)}
            />

            <p className={styles.fieldNote}>
                {t('pages.profile.push-toggle-note', 'Получайте уведомления о ближайших астровыездах прямо в браузере')}
            </p>

            {isDenied && (
                <Message type={'info'}>
                    {t(
                        'pages.profile.push-blocked',
                        'Уведомления заблокированы в настройках браузера. Разрешите их, чтобы включить эту опцию.'
                    )}
                </Message>
            )}

            {error && <Message type={'error'}>{error}</Message>}
        </Container>
    )
}
