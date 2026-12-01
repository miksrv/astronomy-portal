import { RefObject, useCallback, useEffect, useRef, useState } from 'react'

import { easeView, NorthState, OrientationReading, readingToView, viewsDiffer } from './deviceOrientation'
import { HorizonView, isDomeView } from './horizonView'

/** How long the sensors may stay silent after being switched on before the mode gives up */
const SENSOR_TIMEOUT_MS = 2500

/** Share of the way the view moves towards the sensor's direction each frame */
const EASE_FACTOR = 0.25

/**
 * `denied` and `unavailable` end the attempt. `calibrate` does not: the sensors answer but
 * north is not known yet (iOS, the phone held too upright for its compass) — the mode stays
 * on and the hint goes away by itself once north is found.
 */
export type DeviceOrientationError = 'denied' | 'unavailable' | 'calibrate'

export interface UseDeviceOrientationViewOptions {
    /** Horizon mode with interaction enabled: the only place the phone can steer the view */
    enabled: boolean
    /** Where the visitor is looking; owned by useStarMapSettings */
    viewRef: RefObject<HorizonView>
    /** Points the map at `viewRef` — center plus level roll (useCelestialDisplay) */
    applyView: () => void
    /** Called when the view leaves the whole-sky dome, to fill the frame with sky */
    onLeaveDome: () => void
    /** Called before each redraw the sensors cause: a hand never holds still, an open card must stay */
    onBeforeRedraw?: () => void
}

export interface DeviceOrientationViewController {
    /** The device has orientation sensors worth offering (a phone or a tablet) */
    supported: boolean
    /** The view is following the phone */
    active: boolean
    /** Why the last attempt to switch it on failed; cleared by the next attempt or by `clearError` */
    error: DeviceOrientationError | null
    toggle: () => void
    /** Switch it off: the map is about to be pointed somewhere by hand (a search hit, a list row) */
    stop: () => void
    clearError: () => void
}

type PermissionedOrientationEvent = typeof DeviceOrientationEvent & {
    requestPermission?: () => Promise<'granted' | 'denied'>
}

type WebkitOrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number | null }

const detectSupport = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.DeviceOrientationEvent !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    // A desktop browser defines the event too but has no sensors behind it
    window.matchMedia('(pointer: coarse)').matches

/**
 * "Point the phone at the sky" for horizon mode: while active, the view follows the
 * direction the device's back camera looks at (deviceOrientation.ts), eased frame by frame.
 * Switching it on is always a tap — iOS only grants sensor access from a user gesture, and
 * a map that starts swinging by itself would be a surprise anywhere.
 *
 * It switches itself off when horizon mode is left, when the sensors never answer, and on
 * unmount. While it is active the drag navigation is expected to be off (StarMapRender
 * passes `enabled && !active` to useHorizonNavigation): two hands on one wheel.
 */
export const useDeviceOrientationView = ({
    enabled,
    viewRef,
    applyView,
    onLeaveDome,
    onBeforeRedraw
}: UseDeviceOrientationViewOptions): DeviceOrientationViewController => {
    const [supported, setSupported] = useState(false)
    const [active, setActive] = useState(false)
    const [error, setError] = useState<DeviceOrientationError | null>(null)

    // Sensor support is a property of the device: asked once on the client, so the server
    // render and the first client render agree
    useEffect(() => {
        setSupported(detectSupport())
    }, [])

    // Leaving horizon mode ends the session
    useEffect(() => {
        if (!enabled) {
            setActive(false)
        }
    }, [enabled])

    const requestingRef = useRef(false)

    const toggle = useCallback(() => {
        if (active) {
            setActive(false)
            setError(null)
            return
        }

        if (!enabled || requestingRef.current) {
            return
        }

        setError(null)

        const OrientationEvent = window.DeviceOrientationEvent as PermissionedOrientationEvent | undefined

        if (typeof OrientationEvent?.requestPermission !== 'function') {
            setActive(true)
            return
        }

        // iOS 13+: sensor access is a permission, asked from this tap
        requestingRef.current = true

        OrientationEvent.requestPermission()
            .then((state) => {
                if (state === 'granted') {
                    setActive(true)
                } else {
                    setError('denied')
                }
            })
            .catch(() => setError('denied'))
            .finally(() => {
                requestingRef.current = false
            })
    }, [active, enabled])

    useEffect(() => {
        if (!active || !enabled) {
            return
        }

        const north: NorthState = { offset: null }
        let target: HorizonView | null = null
        let gotAbsoluteEvent = false
        let gotEvent = false
        let gotReading = false
        let frame = 0

        const handle = (event: DeviceOrientationEvent, fromAbsoluteEvent: boolean) => {
            // Android fires both events: once the north-referenced one speaks, the relative one is noise
            if (fromAbsoluteEvent) {
                gotAbsoluteEvent = true
            } else if (gotAbsoluteEvent) {
                return
            }

            // A desktop-class browser fires one event with empty angles: that is not a sensor
            gotEvent ||= event.alpha != null || event.beta != null

            const reading: OrientationReading = {
                alpha: event.alpha,
                beta: event.beta,
                gamma: event.gamma,
                absolute: fromAbsoluteEvent || event.absolute,
                webkitCompassHeading: (event as WebkitOrientationEvent).webkitCompassHeading
            }

            const view = readingToView(reading, north)

            if (view) {
                if (!gotReading) {
                    gotReading = true
                    // North has been found: the "lower the phone" hint has done its job
                    setError((current) => (current === 'calibrate' ? null : current))
                }

                target = view
            }
        }

        const handleAbsolute = (event: Event) => handle(event as DeviceOrientationEvent, true)
        const handleRelative = (event: Event) => handle(event as DeviceOrientationEvent, false)

        const step = () => {
            frame = requestAnimationFrame(step)

            if (!target) {
                return
            }

            const next = easeView(viewRef.current, target, EASE_FACTOR)

            if (!viewsDiffer(viewRef.current, next)) {
                return
            }

            const leavingDome = isDomeView(viewRef.current) && !isDomeView(next)

            viewRef.current = next
            onBeforeRedraw?.()
            applyView()

            if (leavingDome) {
                onLeaveDome()
            }
        }

        window.addEventListener('deviceorientationabsolute', handleAbsolute)
        window.addEventListener('deviceorientation', handleRelative)
        frame = requestAnimationFrame(step)

        // Silence means a device without sensors (or sensors blocked by the browser): give up.
        // Events without a direction mean north is still unknown: keep listening and say how
        // to help the compass.
        const timeout = setTimeout(() => {
            if (gotReading) {
                return
            }

            if (gotEvent) {
                setError('calibrate')
            } else {
                setError('unavailable')
                setActive(false)
            }
        }, SENSOR_TIMEOUT_MS)

        return () => {
            clearTimeout(timeout)
            cancelAnimationFrame(frame)
            window.removeEventListener('deviceorientationabsolute', handleAbsolute)
            window.removeEventListener('deviceorientation', handleRelative)
        }
    }, [active, enabled, viewRef, applyView, onLeaveDome, onBeforeRedraw])

    const clearError = useCallback(() => setError(null), [])

    const stop = useCallback(() => {
        setActive(false)
        setError((current) => (current === 'calibrate' ? null : current))
    }, [])

    return { supported, active: active && enabled, error, toggle, stop, clearError }
}
