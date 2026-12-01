import { RefObject, useEffect, useMemo, useRef } from 'react'

import { API } from '@/api'

import { PreparedFootprint, prepareFootprints } from './photoFootprints'
import { createFootprintLayer, FootprintLayer } from './photoFootprintsLayer'

export interface UsePhotoFootprintsLayerOptions {
    showSettings?: boolean
    /** The "observatory photos on the sky" setting */
    enabled: boolean
    /** True once Celestial.display() has run (see useCelestialDisplay) */
    initializedRef: RefObject<boolean>
    /** Called right before a redraw this layer asks for (a picture has loaded) */
    onBeforeRedraw?: () => void
}

export interface PhotoFootprintsLayerController {
    /** The frames to draw; empty while the layer is off or the list has not arrived */
    footprintsRef: RefObject<PreparedFootprint[]>
    /** The drawer and hit-test, read by the once-registered Celestial callbacks */
    layerRef: RefObject<FootprintLayer | null>
    /** Same list as state, for the UI (the "show on the sky" button of the photo popup) */
    footprints: PreparedFootprint[]
}

/**
 * The observatory's photos as a layer of the star map: fetches the solved frames once (only
 * on the settings-page map, and only while the layer is on), keeps them in a ref for the
 * redraw callback and repaints when the list or a picture arrives.
 */
export const usePhotoFootprintsLayer = ({
    showSettings,
    enabled,
    initializedRef,
    onBeforeRedraw
}: UsePhotoFootprintsLayerOptions): PhotoFootprintsLayerController => {
    const active = Boolean(showSettings) && enabled

    const { data } = API.usePhotosGetFootprintsQuery(undefined, { skip: !active })

    const footprints = useMemo(() => (active ? prepareFootprints(data?.items) : []), [active, data?.items])

    const footprintsRef = useRef<PreparedFootprint[]>([])
    const layerRef = useRef<FootprintLayer | null>(null)
    const onBeforeRedrawRef = useRef(onBeforeRedraw)

    useEffect(() => {
        onBeforeRedrawRef.current = onBeforeRedraw
    }, [onBeforeRedraw])

    // One layer per mounted map: its image cache lives as long as the map does. Pictures
    // that finish loading in the same frame share one redraw.
    useEffect(() => {
        let frame = 0

        layerRef.current = createFootprintLayer(() => {
            if (frame) {
                return
            }

            frame = requestAnimationFrame(() => {
                frame = 0

                if (!initializedRef.current) {
                    return
                }

                try {
                    onBeforeRedrawRef.current?.()
                    Celestial.redraw()
                } catch (error) {
                    console.warn(error)
                }
            })
        })

        return () => {
            cancelAnimationFrame(frame)
            layerRef.current = null
        }
    }, [initializedRef])

    useEffect(() => {
        footprintsRef.current = footprints

        if (!footprints.length) {
            layerRef.current?.reset()
        }

        if (initializedRef.current) {
            try {
                Celestial.redraw()
            } catch (error) {
                console.warn(error)
            }
        }
    }, [footprints, initializedRef])

    return { footprintsRef, layerRef, footprints }
}
