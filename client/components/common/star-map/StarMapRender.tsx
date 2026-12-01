import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button, cn, Container, Skeleton } from 'simple-react-ui-kit'

import Image from 'next/image'
import Link from 'next/link'
import { useTranslation } from 'next-i18next/pages'

import { API } from '@/api'
import { FitViewIcon, ZoomInIcon, ZoomOutIcon } from '@/components/icons'
import { createMediumPhotoUrl } from '@/utils/photos'
import { formatObjectName } from '@/utils/strings'

import { readZoomFactor, withoutAnimations } from './celestialApi'
import { LIVE_TICK_HIDE_GRACE_MS, MOBILE_MAX_WIDTH, POPUP_ARROW_SIZE, POPUP_HEIGHT, POPUP_WIDTH } from './constants'
import { isDaylight } from './nightPreset'
import { equatorialToHorizontal } from './objectInfo'
import { findFootprintByObject } from './photoFootprints'
import { SearchItem } from './searchIndex'
import { StarMapProps } from './StarMap'
import StarMapGeoNudge from './StarMapGeoNudge'
import StarMapLinkPanel from './StarMapLinkPanel'
import StarMapLocationControl from './StarMapLocationControl'
import StarMapNightVision from './StarMapNightVision'
import StarMapNotice from './StarMapNotice'
import StarMapObjectInfo from './StarMapObjectInfo'
import StarMapQuickBar from './StarMapQuickBar'
import StarMapSearch from './StarMapSearch'
import StarMapSettingsForm from './StarMapSettingsForm'
import StarMapStatusChip from './StarMapStatusChip'
import StarMapTonight from './StarMapTonight'
import { TonightItem } from './tonight'
import { useBodyLabels } from './useBodyLabels'
import { useCanvasInteraction } from './useCanvasInteraction'
import { useCelestialDisplay } from './useCelestialDisplay'
import { useCustomLayers } from './useCustomLayers'
import { useDeviceOrientationView } from './useDeviceOrientationView'
import { useGeoNudge } from './useGeoNudge'
import { useHorizonNavigation } from './useHorizonNavigation'
import { useMeteorShowersLayer } from './useMeteorShowersLayer'
import { usePermalinkSync } from './usePermalinkSync'
import { usePhotoFootprintsLayer } from './usePhotoFootprintsLayer'
import { useStarMapPopup } from './useStarMapPopup'
import { useStarMapSettings } from './useStarMapSettings'
import { useTimeFlow } from './useTimeFlow'
import { dsoCatalogFile, getPopupArrowTop } from './utils'

import styles from './styles.module.sass'

/** A photo this low over the horizon is in the ground silhouette: not worth flying to in "Sky above you" */
const MIN_PHOTO_ALTITUDE = 5

const StarMapRender: React.FC<StarMapProps> = ({
    objects,
    zoom,
    interactive,
    className,
    config,
    showSettings,
    fitContainer,
    telescope,
    center,
    viewControls,
    onUiHiddenChange
}) => {
    const { t, i18n } = useTranslation()
    const bodyLabels = useBodyLabels()

    const ref = useRef<HTMLDivElement>(null)

    // Read by the end-of-redraw callback, so a new pointing needs a redraw, not a rebuild
    const telescopeRef = useRef(telescope)

    const {
        settings,
        settingsRef,
        centerRef,
        viewRef,
        permalinkZoomRef,
        location,
        date,
        dateRef,
        handleSettingsChange,
        updateSettings
    } = useStarMapSettings({ showSettings })

    // The time model: the map's clock and how fast it runs (the ×2/×8 buttons). Above real
    // time the animated flow in useCelestialDisplay advances the clock frame by frame.
    const { timeRate, nowRef, resolveDate, changeTimeRate, pauseTimeFlow, selectDate } = useTimeFlow({
        dateRef,
        setDate: location.setDate
    })

    // Closed on every screen: the map is what a visitor comes for, the panel is one tap away
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [searchOpen, setSearchOpen] = useState(false)
    // "What to see tonight" shares the search panel's spot: opening one closes the other
    const [tonightOpen, setTonightOpen] = useState(false)
    // "Hide UI" (screenshot mode): hides every overlay control, leaving only the sky
    // and a single restore button — the map itself stays fully interactive
    const [uiHidden, setUiHidden] = useState(false)

    // Let page-level overlays outside this element (the /starmap intro card) follow the toggle
    useEffect(() => {
        onUiHiddenChange?.(uiHidden)
    }, [uiHidden, onUiHiddenChange])

    const {
        popup,
        popupRef,
        hidePopup,
        openPendingPopup,
        scheduleAutoHideAfterRedraw,
        extendAutoHideGrace,
        clearPopupTimers
    } = useStarMapPopup({ containerRef: ref, settingsRef })

    const getPhotoData = API.usePhotosGetListQuery({ object: popup?.object, limit: 1 }, { skip: !popup?.object })

    const {
        initializedRef,
        drawCustomLayersRef,
        zoomIn,
        zoomOut,
        zoomBy,
        applyHorizonView,
        measureViewScale,
        ensureLookAroundZoom,
        lookAt,
        fitView,
        zoomToField
    } = useCelestialDisplay({
        containerRef: ref,
        objects,
        zoom,
        center,
        config,
        language: i18n?.language,
        showSettings,
        fitContainer,
        settings,
        settingsRef,
        centerRef,
        viewRef,
        permalinkZoomRef,
        date,
        dateRef,
        nowRef,
        resolveDate,
        timeRate,
        onRedraw: scheduleAutoHideAfterRedraw,
        clearPopupTimers,
        extendAutoHideGrace
    })

    // Horizon mode: looking around the local sky instead of Celestial's free equatorial
    // trackball, so the ground and the horizon always stay in the horizontal plane
    // Redraws the visitor did not ask for (a picture that has finished loading, the phone's
    // sensors turning the view) must not close an open popup
    const keepPopupOverRedraw = useCallback(
        () => extendAutoHideGrace(Date.now() + LIVE_TICK_HIDE_GRACE_MS),
        [extendAutoHideGrace]
    )

    const horizonInteractive = Boolean(showSettings) && interactive !== false && settings.viewMode === 'horizon'

    // "Point the phone at the sky": while it is on, the sensors steer the view and the drag
    // navigation below stands down
    const gyro = useDeviceOrientationView({
        enabled: horizonInteractive,
        viewRef,
        applyView: applyHorizonView,
        onLeaveDome: ensureLookAroundZoom,
        onBeforeRedraw: keepPopupOverRedraw
    })

    useHorizonNavigation({
        containerRef: ref,
        enabled: horizonInteractive,
        // The sensors steer the view while the gyro mode is on; the wheel and the pinch still zoom
        lookAround: !gyro.active,
        viewRef,
        applyView: applyHorizonView,
        measureScale: measureViewScale,
        onLeaveDome: ensureLookAroundZoom,
        zoomBy
    })

    const { showersRef } = useMeteorShowersLayer({
        showSettings,
        enabled: settings.meteorShowersShow,
        initializedRef
    })

    const {
        footprintsRef,
        layerRef: photoLayerRef,
        footprints
    } = usePhotoFootprintsLayer({
        showSettings,
        enabled: settings.photosShow,
        initializedRef,
        onBeforeRedraw: keepPopupOverRedraw
    })

    useCustomLayers({
        drawCustomLayersRef,
        showSettings,
        settingsRef,
        viewRef,
        showersRef,
        footprintsRef,
        photoLayerRef,
        telescopeRef,
        resolveDate,
        language: i18n?.language
    })

    useEffect(() => {
        telescopeRef.current = telescope

        if (initializedRef.current) {
            try {
                Celestial.redraw()
            } catch (error) {
                console.warn(error)
            }
        }
    }, [telescope, initializedRef])

    const { linkCopied, manualLinkUrl, closeManualLink, handleCopyLink } = usePermalinkSync({
        showSettings,
        settings,
        settingsRef,
        centerRef,
        viewRef,
        date,
        dateRef,
        initializedRef
    })

    // Horizon-mode geolocation nudge (Business Rule 3): the browser prompt fires only from
    // its explicit button, never from the mode switch itself
    const geoNudge = useGeoNudge({
        enabled: Boolean(showSettings),
        settings,
        requestBrowserLocation: location.requestBrowserLocation,
        onGeoposChange: (geopos) => updateSettings({ geopos })
    })

    const isHorizon = settings.viewMode === 'horizon'

    // Stable for the tonight panel's effect; the promise is the location hook's business
    const { ensureTimeZone: resolveTimeZone } = location
    const ensureTimeZone = useCallback(() => void resolveTimeZone(), [resolveTimeZone])

    // Back to where the telescope points, at the map's own zoom (the observatory's map, after
    // the visitor has dragged or zoomed it)
    const centerOnTelescope = () => {
        const current = telescopeRef.current

        if (!current || !initializedRef.current) {
            return
        }

        // One step without transitions: an animated rotate would finish after the zoom reset
        // and bring the old zoom back
        withoutAnimations(() => {
            Celestial.rotate({ center: [current.ra, current.dec, 0] })

            const zoomFactor = readZoomFactor()

            if (zoomFactor != null && Math.abs(zoomFactor - 1) > 0.001) {
                Celestial.zoomBy(1 / zoomFactor)
            }
        })
    }

    const { selectSearchItem } = useCanvasInteraction({
        containerRef: ref,
        interactive,
        showSettings,
        objects,
        settingsRef,
        showersRef,
        bodyLabels,
        language: i18n?.language,
        resolveDate,
        hidePopup,
        openPendingPopup,
        lookAt,
        photoLayerRef
    })

    // An object card shows times (rise and set, the best moment, the chart's hours): they are
    // the place's own only once its timezone is known, so opening a card resolves it
    const infoPopupOpen = Boolean(showSettings) && popup.visible && Boolean(popup.info)

    useEffect(() => {
        if (infoPopupOpen) {
            ensureTimeZone()
        }
    }, [infoPopupOpen, ensureTimeZone])

    // A "tonight" row is shown at its best moment: the moment is picked first, and the object
    // is brought into view once the map has been redrawn for it (this effect runs after the
    // display hook's own, which applies the new date)
    const pendingSelectionRef = useRef<SearchItem | null>(null)

    useEffect(() => {
        const item = pendingSelectionRef.current

        if (item) {
            pendingSelectionRef.current = null
            selectSearchItem(item)
        }
    }, [date, selectSearchItem])

    const handleTonightSelect = (item: TonightItem, name: string) => {
        // The map is about to be turned by hand: the phone's sensors would turn it straight back
        gyro.stop()

        // On a phone the panel is a bottom sheet over the very part of the map the object lands in
        if (window.innerWidth <= MOBILE_MAX_WIDTH) {
            setTonightOpen(false)
        }

        const searchItem: SearchItem =
            item.kind === 'dso' && item.portalObject
                ? {
                      kind: 'portal',
                      id: item.portalObject,
                      name: formatObjectName(item.portalObject),
                      keywords: [],
                      ra: item.ra,
                      dec: item.dec
                  }
                : {
                      kind: item.kind,
                      id: item.id,
                      name,
                      keywords: [],
                      ra: item.ra,
                      dec: item.dec,
                      magnitude: item.kind === 'dso' ? item.magnitude : undefined,
                      dsoType: item.kind === 'dso' ? item.type : undefined,
                      secondary: item.kind === 'radiant' || item.desig ? item.id : undefined,
                      info:
                          item.kind === 'radiant'
                              ? {
                                    isActive: true,
                                    peak: item.peak,
                                    activeFrom: item.activeFrom,
                                    activeTo: item.activeTo
                                }
                              : undefined
                  }

        if (date && date.getTime() === item.bestTime.getTime()) {
            selectSearchItem(searchItem)
            return
        }

        pendingSelectionRef.current = searchItem
        selectDate(item.bestTime)
    }

    // The frame of the photo in the open popup, when the archive has it placed on the sky
    const popupFootprint = settings.photosShow
        ? findFootprintByObject(footprints, popup.object, getPhotoData.data?.items?.[0]?.id)
        : undefined

    // "Sky above you" cannot show every photo: one below the horizon is behind the ground, and
    // under a daylight sky the photo layer is not drawn at all. The button is offered only
    // when pressing it will actually land on the picture.
    const canShowOnSky =
        !!popupFootprint &&
        popup.visible &&
        (!isHorizon ||
            (equatorialToHorizontal(popupFootprint.center.ra, popupFootprint.center.dec, settings.geopos, resolveDate())
                .altitude > MIN_PHOTO_ALTITUDE &&
                !(settings.atmosphere && isDaylight(settings.geopos, resolveDate()))))

    // A bottom sheet (settings / search / manual link) is open — on mobile it covers the
    // lower half of the map, where the popup would otherwise show through
    const sheetOpen = settingsOpen || searchOpen || tonightOpen || Boolean(manualLinkUrl)

    // Targets for the icon-only toolbar buttons' aria-controls
    const panelIdBase = useId()
    const settingsPanelId = `${panelIdBase}-settings`
    const searchPanelId = `${panelIdBase}-search`
    const tonightPanelId = `${panelIdBase}-tonight`

    const settingsTitle = t('components.common.star-map.settings.title', 'Настройки карты')
    const searchTitle = t('components.common.star-map.search.title', 'Поиск по небу')
    const tonightTitle = t('components.common.star-map.tonight.title', 'Что посмотреть этой ночью')
    const showOnSkyTitle = t('components.common.star-map.show-photo-on-sky', 'Показать снимок на небе')
    const linkTitle = linkCopied
        ? t('components.common.star-map.link-copied', 'Ссылка скопирована')
        : t('components.common.star-map.copy-link', 'Скопировать ссылку')

    // Docked settings sidebar (settings-page mode only). It lives OUTSIDE #celestial-map so
    // it takes real layout width and the map shrinks next to it, instead of covering the
    // sky as an overlay; the fitContainer ResizeObserver in useCelestialDisplay picks up
    // the width change. On mobile the same element is turned into a bottom sheet by CSS.
    const settingsSidebar = showSettings && !uiHidden && settingsOpen && (
        <aside
            id={settingsPanelId}
            className={styles.settingsSidebar}
        >
            <StarMapSettingsForm
                settings={settings}
                onChange={handleSettingsChange}
                locationControl={
                    <StarMapLocationControl
                        geopos={settings.geopos}
                        date={location.date}
                        timeZone={location.timeZone}
                        timeZonePending={location.timeZonePending}
                        geolocationPending={location.geolocationPending}
                        timeRate={timeRate}
                        resolveDate={resolveDate}
                        onGeoposChange={(geopos) => updateSettings({ geopos })}
                        onDateChange={selectDate}
                        onTimeRateChange={changeTimeRate}
                        onTimeFlowPause={pauseTimeFlow}
                        onEnsureTimeZone={location.ensureTimeZone}
                        onRequestBrowserLocation={location.requestBrowserLocation}
                    />
                }
            />
        </aside>
    )

    // Without the settings UI (object/photo pages) the map is rendered exactly as before:
    // #celestial-map is the root and receives the caller's className directly.
    const map = (
        <div
            ref={ref}
            id={'celestial-map'}
            className={cn(
                styles.starMap,
                fitContainer && styles.starMapFit,
                showSettings && settings.viewMode === 'horizon' && styles.starMapHorizon,
                uiHidden && styles.uiHidden,
                showSettings && sheetOpen && styles.starMapSheetOpen,
                !showSettings && className
            )}
        >
            {!showSettings && viewControls && (
                // A small map (the observatory's, a telescope job's): zoom, "back to the telescope", the full atlas
                <div className={styles.mapRail}>
                    <div
                        className={styles.viewControls}
                        role={'group'}
                    >
                        <Button
                            size={'small'}
                            mode={'secondary'}
                            title={viewControls.zoomIn}
                            aria-label={viewControls.zoomIn}
                            className={styles.railButton}
                            onClick={zoomIn}
                        >
                            <ZoomInIcon />
                        </Button>
                        <Button
                            size={'small'}
                            mode={'secondary'}
                            title={viewControls.zoomOut}
                            aria-label={viewControls.zoomOut}
                            className={styles.railButton}
                            onClick={zoomOut}
                        >
                            <ZoomOutIcon />
                        </Button>
                        {viewControls.toTelescope && telescope && (
                            <Button
                                icon={'Position'}
                                size={'small'}
                                mode={'secondary'}
                                title={viewControls.toTelescope}
                                aria-label={viewControls.toTelescope}
                                className={styles.railButton}
                                onClick={centerOnTelescope}
                            />
                        )}
                        {viewControls.openFull && (
                            <Button
                                icon={'External'}
                                size={'small'}
                                mode={'secondary'}
                                link={viewControls.openFull.href}
                                title={viewControls.openFull.label}
                                aria-label={viewControls.openFull.label}
                                className={styles.railButton}
                            />
                        )}
                    </div>
                </div>
            )}

            {showSettings && (
                // One rail for every map action, on every screen: a single vertical
                // column in the top-left corner (view controls, then the panel buttons).
                // Mobile only grows the buttons to a 44px thumb target. In hide-UI mode the
                // rail collapses to its single "show UI" toggle (.mapRailHidden).
                <div className={cn(styles.mapRail, uiHidden && styles.mapRailHidden)}>
                    <div
                        className={styles.viewControls}
                        role={'group'}
                    >
                        <Button
                            size={'small'}
                            mode={'secondary'}
                            tooltip={{
                                content: t('components.common.star-map.toolbar.zoom-in', 'Приблизить'),
                                placement: 'right'
                            }}
                            // The icon is a child, so the kit takes no name from the tooltip
                            aria-label={t('components.common.star-map.toolbar.zoom-in', 'Приблизить')}
                            className={cn(styles.railButton, styles.railZoom)}
                            onClick={zoomIn}
                        >
                            <ZoomInIcon />
                        </Button>
                        <Button
                            size={'small'}
                            mode={'secondary'}
                            tooltip={{
                                content: t('components.common.star-map.toolbar.zoom-out', 'Отдалить'),
                                placement: 'right'
                            }}
                            // The icon is a child, so the kit takes no name from the tooltip
                            aria-label={t('components.common.star-map.toolbar.zoom-out', 'Отдалить')}
                            className={cn(styles.railButton, styles.railZoom)}
                            onClick={zoomOut}
                        >
                            <ZoomOutIcon />
                        </Button>
                        {/* Sky mode only: there "fit view" resets a zoom the visitor can
                            otherwise only undo by hand. Horizon mode opens at its own fitted
                            zoom and cannot be zoomed out past it, and the whole-sky dome is
                            reached by simply looking up — so the button has nothing to fix. */}
                        {!isHorizon && (
                            <Button
                                size={'small'}
                                mode={'secondary'}
                                tooltip={{
                                    content: t('components.common.star-map.toolbar.fit-view', 'Вписать вид'),
                                    placement: 'right'
                                }}
                                // The icon is a child, so the kit takes no name from the tooltip
                                aria-label={t('components.common.star-map.toolbar.fit-view', 'Вписать вид')}
                                className={styles.railButton}
                                onClick={fitView}
                            >
                                <FitViewIcon />
                            </Button>
                        )}
                        {/* Screenshot mode toggle — the only rail button left visible while the
                            UI is hidden (see .mapRailHidden), otherwise there is no way back */}
                        <Button
                            icon={'Eye'}
                            size={'small'}
                            mode={uiHidden ? 'primary' : 'secondary'}
                            tooltip={{
                                content: uiHidden
                                    ? t('components.common.star-map.show-ui', 'Показать интерфейс')
                                    : t('components.common.star-map.hide-ui', 'Скрыть интерфейс'),
                                placement: 'right'
                            }}
                            aria-pressed={uiHidden}
                            className={cn(styles.railButton, styles.railToggleUi)}
                            onClick={() => setUiHidden((prev) => !prev)}
                        />
                    </div>

                    {/* Panels: settings, sky search, permalink */}
                    <div className={styles.mapToolbar}>
                        <Button
                            icon={'Settings'}
                            size={'small'}
                            mode={settingsOpen ? 'primary' : 'secondary'}
                            tooltip={{ content: settingsTitle, placement: 'right' }}
                            aria-expanded={settingsOpen}
                            aria-controls={settingsPanelId}
                            className={styles.railButton}
                            onClick={() => setSettingsOpen((prev) => !prev)}
                        />
                        <Button
                            icon={'Search'}
                            size={'small'}
                            mode={searchOpen ? 'primary' : 'secondary'}
                            tooltip={{ content: searchTitle, placement: 'right' }}
                            aria-expanded={searchOpen}
                            aria-controls={searchPanelId}
                            className={styles.railButton}
                            onClick={() => {
                                setTonightOpen(false)
                                setSearchOpen((prev) => !prev)
                            }}
                        />
                        <Button
                            icon={'Moon'}
                            size={'small'}
                            mode={tonightOpen ? 'primary' : 'secondary'}
                            tooltip={{ content: tonightTitle, placement: 'right' }}
                            aria-expanded={tonightOpen}
                            aria-controls={tonightPanelId}
                            className={styles.railButton}
                            onClick={() => {
                                setSearchOpen(false)
                                setTonightOpen((prev) => !prev)
                            }}
                        />
                        <Button
                            icon={linkCopied ? 'CheckCircle' : 'Link'}
                            size={'small'}
                            mode={'secondary'}
                            tooltip={{ content: linkTitle, placement: 'right' }}
                            className={styles.railButton}
                            onClick={handleCopyLink}
                        />
                    </div>
                </div>
            )}

            {showSettings && !uiHidden && (
                <StarMapQuickBar
                    settings={settings}
                    onChange={handleSettingsChange}
                    sheetOpen={sheetOpen}
                    gyro={{ supported: gyro.supported, active: gyro.active, onToggle: gyro.toggle }}
                />
            )}

            {showSettings && !uiHidden && (
                <StarMapGeoNudge
                    status={geoNudge.status}
                    geolocationPending={location.geolocationPending}
                    onLocate={() => void geoNudge.locate()}
                    onDismiss={geoNudge.dismiss}
                />
            )}

            {showSettings && !uiHidden && (
                <StarMapNotice
                    text={
                        gyro.error === 'denied'
                            ? t(
                                  'components.common.star-map.gyro.denied',
                                  'Нет доступа к датчикам движения: разрешите его в настройках браузера'
                              )
                            : gyro.error === 'unavailable'
                              ? t(
                                    'components.common.star-map.gyro.unavailable',
                                    'Датчики ориентации на этом устройстве недоступны'
                                )
                              : gyro.error === 'calibrate'
                                ? t(
                                      'components.common.star-map.gyro.calibrate',
                                      'Опустите телефон на пару секунд: компасу нужно найти север'
                                  )
                                : null
                    }
                    onDismiss={gyro.clearError}
                />
            )}

            {showSettings && <StarMapNightVision active={settings.nightVision} />}

            {showSettings && (
                <StarMapStatusChip
                    geopos={settings.geopos}
                    date={date}
                    timeZone={location.timeZone}
                    timeZonePending={location.timeZonePending}
                    timeRate={timeRate}
                    resolveDate={resolveDate}
                    onResetToNow={() => selectDate(null)}
                    onOpenSettings={() => setSettingsOpen(true)}
                />
            )}

            {showSettings && !uiHidden && (
                // display:contents — a box-less wrapper that only lends the search panel
                // the id the toolbar button's aria-controls points at
                <div
                    id={searchPanelId}
                    style={{ display: 'contents' }}
                >
                    <StarMapSearch
                        open={searchOpen}
                        objects={objects}
                        dsoCatalogFile={dsoCatalogFile(settings)}
                        onSelect={(item) => {
                            setSearchOpen(false)
                            gyro.stop()
                            selectSearchItem(item)
                        }}
                        onClose={() => setSearchOpen(false)}
                    />
                </div>
            )}

            {showSettings && !uiHidden && (
                <div
                    id={tonightPanelId}
                    style={{ display: 'contents' }}
                >
                    <StarMapTonight
                        open={tonightOpen}
                        geopos={settings.geopos}
                        date={date}
                        resolveDate={resolveDate}
                        objects={objects}
                        timeZone={location.timeZone}
                        onEnsureTimeZone={ensureTimeZone}
                        onSelect={handleTonightSelect}
                        onClose={() => setTonightOpen(false)}
                    />
                </div>
            )}

            {showSettings && !uiHidden && (
                <StarMapLinkPanel
                    url={manualLinkUrl}
                    onClose={closeManualLink}
                />
            )}

            <div
                className={cn(
                    styles.popupArrow,
                    popup.placement === 'above' ? styles.popupArrowDown : styles.popupArrowUp,
                    popup.visible && popup.positioned && styles.popupArrowVisible
                )}
                style={{
                    left: popup.x + popup.arrowOffset - POPUP_ARROW_SIZE,
                    top: getPopupArrowTop(popup.y, popup.height, popup.placement)
                }}
            />

            <Container
                ref={popupRef}
                className={cn(
                    styles.popup,
                    popup.info && styles.popupInfo,
                    popup.visible && popup.positioned && styles.popupVisible
                )}
                style={{
                    left: popup.x,
                    top: popup.y
                }}
            >
                <Button
                    icon={'Close'}
                    size={'small'}
                    mode={'secondary'}
                    tooltip={t('components.common.star-map.close', 'Закрыть')}
                    className={styles.popupClose}
                    onClick={hidePopup}
                />
                {popup.info ? (
                    <StarMapObjectInfo
                        info={popup.info}
                        date={popup.infoDate ?? new Date()}
                        geopos={settings.geopos}
                        timeZone={location.timeZone}
                    />
                ) : getPhotoData.isFetching || getPhotoData.isLoading ? (
                    <Skeleton style={{ width: '100%', height: '100%' }} />
                ) : (
                    <>
                        <Image
                            alt={popup.name || ''}
                            style={{ objectFit: 'cover', width: '100%', height: '100%' }}
                            src={
                                getPhotoData?.data?.items?.[0]?.fileName
                                    ? createMediumPhotoUrl(getPhotoData.data?.items?.[0])
                                    : '/images/no-photo.png'
                            }
                            width={POPUP_WIDTH}
                            height={POPUP_HEIGHT}
                        />
                        {popupFootprint && canShowOnSky && (
                            <Button
                                size={'small'}
                                mode={'secondary'}
                                tooltip={showOnSkyTitle}
                                aria-label={showOnSkyTitle}
                                className={styles.popupShowOnSky}
                                onClick={() => {
                                    hidePopup()
                                    gyro.stop()
                                    zoomToField(
                                        popupFootprint.center.ra,
                                        popupFootprint.center.dec,
                                        popupFootprint.size
                                    )
                                }}
                            >
                                <ZoomInIcon />
                            </Button>
                        )}
                        <div className={styles.popout}>
                            <Link
                                href={`/objects/${popup.object}`}
                                title={popup.name}
                                className={styles.popoutLink}
                            >
                                {popup.name}
                            </Link>
                        </div>
                    </>
                )}
            </Container>
        </div>
    )

    if (!showSettings) {
        return map
    }

    return (
        <div className={cn(styles.starMapShell, fitContainer && styles.starMapShellFit, className)}>
            {settingsSidebar}
            {map}
        </div>
    )
}

export default StarMapRender
