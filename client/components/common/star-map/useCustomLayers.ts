import { RefObject, useCallback, useLayoutEffect, useRef } from 'react'

import { POINT_RADIUS, stylePoint, styleText } from './constants'
import { drawHorizonOverlay } from './horizonOverlay'
import { computeZenith, HorizonView } from './horizonView'
import { drawMeteorRadiants, MeteorShower } from './meteorShowers'
import { isDaylight } from './nightPreset'
import { altitudeFromZenith, PreparedFootprint } from './photoFootprints'
import { FootprintLayer } from './photoFootprintsLayer'
import { StarMapTelescope } from './telescope'
import { drawTelescope } from './telescopeLayer'
import { HitResult, StarMapSettings } from './types'
import { useCompassLabels } from './useCompassLabels'

export interface UseCustomLayersOptions {
    /** Slot read by Celestial's end-of-redraw callback (see useCelestialDisplay) */
    drawCustomLayersRef: RefObject<() => void>
    showSettings?: boolean
    settingsRef: RefObject<StarMapSettings>
    /** Horizon mode: the direction the visitor is looking (see useHorizonNavigation) */
    viewRef: RefObject<HorizonView>
    showersRef: RefObject<MeteorShower[] | null>
    /** The observatory's photos placed on the sky (usePhotoFootprintsLayer) */
    footprintsRef: RefObject<PreparedFootprint[]>
    photoLayerRef: RefObject<FootprintLayer | null>
    /** Where the observatory's telescope points, if it is shown on the map */
    telescopeRef: RefObject<StarMapTelescope | null | undefined>
    /** The moment the map is currently computed for (useCelestialDisplay) */
    resolveDate: () => Date
    language?: string
}

/**
 * The portal's own layers drawn on top of Celestial's output: the portal objects
 * (`.sky-points`), meteor shower radiants (FE-9) and the horizon-mode ground/compass
 * overlay (FE-3). Publishes the drawer into `drawCustomLayersRef` so the once-registered
 * redraw callback always draws with the current props/settings.
 */
export const useCustomLayers = ({
    drawCustomLayersRef,
    showSettings,
    settingsRef,
    viewRef,
    showersRef,
    footprintsRef,
    photoLayerRef,
    telescopeRef,
    resolveDate,
    language
}: UseCustomLayersOptions): void => {
    const compassLabels = useCompassLabels()

    // "Is it day" for the photo layer, per place and minute: asked on every redraw, and the
    // time flow redraws many times a second
    const daylightCacheRef = useRef<{ key: string; value: boolean }>({ key: '', value: false })

    const drawCustomLayersInner = useCallback(
        (currentSettings: StarMapSettings) => {
            // The observatory's photos first: markers and labels go on top of them. Under a
            // daylight sky (horizon mode with the atmosphere on) they are left out, like the stars.
            let photographed: Set<string> | undefined

            if (showSettings && currentSettings.photosShow && footprintsRef.current.length && photoLayerRef.current) {
                let daylight = false

                if (currentSettings.viewMode === 'horizon' && currentSettings.atmosphere) {
                    const when = resolveDate()
                    const key = `${currentSettings.geopos[0]}_${currentSettings.geopos[1]}_${Math.floor(when.getTime() / 60_000)}`

                    if (daylightCacheRef.current.key !== key) {
                        daylightCacheRef.current = { key, value: isDaylight(currentSettings.geopos, when) }
                    }

                    daylight = daylightCacheRef.current.value
                }

                if (daylight) {
                    photoLayerRef.current.reset()
                } else if (currentSettings.viewMode === 'horizon') {
                    // Frames under the horizon are behind the ground drawn below
                    const [ra, dec] = computeZenith(currentSettings.geopos, resolveDate())
                    const zenith = { ra, dec }

                    photographed = photoLayerRef.current.draw(
                        footprintsRef.current,
                        (footprint) => altitudeFromZenith(footprint.center, zenith) > -footprint.size / 2
                    )
                } else {
                    photographed = photoLayerRef.current.draw(footprintsRef.current)
                }
            } else {
                photoLayerRef.current?.reset()
            }

            if (!showSettings || currentSettings.customObjectsShow) {
                Celestial.container.selectAll('.sky-points').each((point: HitResult['point']) => {
                    // The picture itself stands for the object once it is drawn
                    if (photographed?.has(point.id)) {
                        return
                    }

                    if (Celestial.clip(point.geometry.coordinates)) {
                        const pointCoords = Celestial.mapProjection(point.geometry.coordinates)

                        Celestial.setStyle(stylePoint)
                        Celestial.context.beginPath()
                        Celestial.context.arc(pointCoords[0], pointCoords[1], POINT_RADIUS, 0, 2 * Math.PI)
                        Celestial.context.closePath()
                        Celestial.context.stroke()
                        Celestial.context.fill()
                        Celestial.setTextStyle(styleText)
                        Celestial.context.fillText(
                            point.properties.name,
                            pointCoords[0] + POINT_RADIUS - 1,
                            pointCoords[1] - POINT_RADIUS + 1
                        )
                    }
                })
            }

            if (showSettings && currentSettings.meteorShowersShow && showersRef.current?.length) {
                drawMeteorRadiants({
                    showers: showersRef.current,
                    date: resolveDate(),
                    language
                })
            }

            if (telescopeRef.current) {
                drawTelescope(telescopeRef.current)
            }

            if (showSettings && currentSettings.viewMode === 'horizon') {
                drawHorizonOverlay({
                    geopos: currentSettings.geopos,
                    date: resolveDate(),
                    view: viewRef.current,
                    labels: compassLabels
                })
            }
        },
        [
            showSettings,
            showersRef,
            footprintsRef,
            photoLayerRef,
            telescopeRef,
            viewRef,
            resolveDate,
            language,
            compassLabels
        ]
    )

    // Drawn from Celestial's end-of-redraw callback (addCallback), NOT from the layer's
    // own redraw hook: the built-in redraw cycle paints the daylight gradient and the
    // horizon fill AFTER user layers, which would bury everything drawn here under the
    // day-sky overlay in horizon mode. The addCallback runs at the very end.
    const drawCustomLayers = useCallback(() => {
        const currentSettings = settingsRef.current

        // Celestial's own redraw leaves the context in whatever state its last layer
        // used — in horizon mode the daylight pass exits with globalAlpha ≈ 0.09, which
        // would render everything below at 9% opacity (i.e. invisibly). Reset and
        // restore so custom layers always draw at full strength.
        const context = Celestial.context
        context.save()
        context.globalAlpha = 1

        try {
            drawCustomLayersInner(currentSettings)
        } finally {
            context.restore()
        }
    }, [settingsRef, drawCustomLayersInner])

    // Published before the display effect can redraw (layout effects run first), and
    // after commit rather than during render, which StrictMode may run twice and discard
    useLayoutEffect(() => {
        drawCustomLayersRef.current = drawCustomLayers
    }, [drawCustomLayersRef, drawCustomLayers])
}
