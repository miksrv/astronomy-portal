import { toCelestialLon } from './angles'
import {
    affineFromCorners,
    footprintOpacity,
    isPlausibleFrameSize,
    LARGE_PHOTO_FROM_PX,
    MAX_LARGE_PHOTOS,
    MAX_PHOTO_LOADS,
    PreparedFootprint,
    SkyCoordinates,
    SkyCorners
} from './photoFootprints'

/**
 * Draws the observatory's photos over the sky (see photoFootprints.ts): every frame that is
 * big enough on screen gets its picture, laid over its projected corners. Runs at the end of
 * Celestial's redraw, before the portal's markers, so labels stay readable on top.
 *
 * The 500 px preview is drawn first; once a frame fills a good part of the screen the full
 * file is fetched and takes over. Images load on demand — only for frames in view — and a
 * finished load asks for one more redraw.
 */

type Point = [number, number]
type Quad = [Point, Point, Point, Point]

/** The map's pixel for a sky position, or null when it is behind the projection */
const project = ({ ra, dec }: SkyCoordinates): Point | null => {
    const coordinates: [number, number] = [toCelestialLon(ra), dec]

    if (!Celestial.clip(coordinates)) {
        return null
    }

    const point = Celestial.mapProjection(coordinates)

    return point && Number.isFinite(point[0]) && Number.isFinite(point[1]) ? [point[0], point[1]] : null
}

const projectCorners = (corners: SkyCorners): Quad | null => {
    const points = corners.map(project)

    return points.every((point) => point != null) ? (points as Quad) : null
}

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1])

/**
 * The map's scale at a sky position, pixels per degree: the larger of the scales along
 * declination and along right ascension (the flat chart stretches them differently away
 * from its middle). Null when the neighbourhood cannot be projected.
 */
const localScale = ({ ra, dec }: SkyCoordinates): number | null => {
    const step = 0.05
    const decStep = dec > 89 ? -step : step
    const raStep = step / Math.max(0.05, Math.cos((dec * Math.PI) / 180))
    const at = project({ ra, dec })
    const north = project({ ra, dec: dec + decStep })
    const east = project({ ra: ra + raStep, dec })

    if (!at || !north || !east) {
        return null
    }

    return Math.max(distance(at, north), distance(at, east)) / step
}

/** Whether a point is inside a convex quadrilateral (either winding) */
export const isInsideQuad = (quad: Quad, x: number, y: number): boolean => {
    let sign = 0

    for (let index = 0; index < quad.length; index++) {
        const from = quad[index] as Point
        const to = quad[(index + 1) % quad.length] as Point
        const cross = (to[0] - from[0]) * (y - from[1]) - (to[1] - from[1]) * (x - from[0])

        if (cross !== 0) {
            if (sign !== 0 && Math.sign(cross) !== sign) {
                return false
            }

            sign = Math.sign(cross)
        }
    }

    return sign !== 0
}

type ImageEntry = { image: HTMLImageElement; ready: boolean; large: boolean; usedAt: number }

export type FootprintLayer = {
    /**
     * Draw the frames `isVisible` lets through (horizon mode leaves out the ones under the
     * ground: they would be painted over, yet still downloaded and clickable); returns the names of the objects whose picture is on screen, so their
     * markers can be left out
     */
    draw: (footprints: PreparedFootprint[], isVisible?: (footprint: PreparedFootprint) => boolean) => Set<string>
    /** The frames drawn under a canvas point at the last redraw, topmost first */
    hitTest: (x: number, y: number) => PreparedFootprint[]
    /** Forget what the last redraw drew (the layer was switched off) */
    reset: () => void
}

/** How long a picture that failed to load is left alone before it may be asked for again */
const FAILED_LOAD_RETRY_MS = 30_000

const FRAME_COLOR = 'rgba(255, 255, 255, 0.35)'

/**
 * A layer instance: its image cache and the outlines of what it drew last. `requestRedraw`
 * is called when a picture finishes loading.
 */
export const createFootprintLayer = (requestRedraw: () => void): FootprintLayer => {
    const images = new Map<string, ImageEntry>()
    let drawn: Array<{ footprint: PreparedFootprint; quad: Quad }> = []

    let loading = 0
    let drawCount = 0

    /** Drop the sharp copies drawn longest ago, so a tour of the archive does not pile up decoded bitmaps */
    const evictLarge = () => {
        const large = [...images.entries()].filter(([, entry]) => entry.large && entry.ready)

        large
            .sort(([, a], [, b]) => b.usedAt - a.usedAt)
            .slice(MAX_LARGE_PHOTOS)
            .forEach(([url, entry]) => {
                // No more callbacks from a picture that is being let go
                entry.image.onload = null
                entry.image.onerror = null
                entry.image.src = ''
                images.delete(url)
            })
    }

    /**
     * The image once it is loaded; a first call starts the download, unless enough of them
     * are already under way — then the frame waits for a later redraw (every finished load
     * asks for one).
     */
    const getImage = (url: string, large: boolean): HTMLImageElement | null => {
        let entry = images.get(url)

        if (!entry) {
            if (loading >= MAX_PHOTO_LOADS) {
                return null
            }

            const image = new Image()
            const created: ImageEntry = { image, ready: false, large, usedAt: drawCount }
            const settle = () => {
                loading = Math.max(0, loading - 1)
                requestRedraw()
            }

            loading++
            image.decoding = 'async'
            image.onload = () => {
                created.ready = image.naturalWidth > 0 && image.naturalHeight > 0
                settle()
            }
            // A failed load keeps the frame on its outline (or its preview). The entry is
            // forgotten after a while, so a passing failure (the optimizer timing out on a
            // cold picture) is tried again instead of sticking for the whole visit.
            image.onerror = () => {
                settle()
                setTimeout(() => {
                    if (images.get(url) === created) {
                        images.delete(url)
                    }
                }, FAILED_LOAD_RETRY_MS)
            }
            image.src = url

            images.set(url, created)
            entry = created
        }

        entry.usedAt = drawCount

        return entry.ready ? entry.image : null
    }

    const drawImage = (
        context: CanvasRenderingContext2D,
        image: HTMLImageElement,
        quad: Quad,
        opacity: number
    ): boolean => {
        const transform = affineFromCorners(quad[0], quad[1], quad[3], image.naturalWidth, image.naturalHeight)

        if (!transform) {
            return false
        }

        context.save()
        context.globalAlpha = opacity
        // transform(), not setTransform(): the canvas is already scaled for the screen's pixel ratio
        context.transform(...transform)
        context.drawImage(image, 0, 0)
        context.restore()

        return true
    }

    const draw = (
        footprints: PreparedFootprint[],
        isVisible?: (footprint: PreparedFootprint) => boolean
    ): Set<string> => {
        const context: CanvasRenderingContext2D = Celestial.context
        const ratio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
        const width = context.canvas.width / ratio
        const height = context.canvas.height / ratio
        const names = new Set<string>()

        drawn = []
        drawCount++

        for (const footprint of footprints) {
            if (isVisible && !isVisible(footprint)) {
                continue
            }

            const full = projectCorners(footprint.corners)

            if (!full) {
                continue
            }

            const sizePx = Math.max(distance(full[0], full[1]), distance(full[0], full[3]))
            const opacity = footprintOpacity(sizePx)

            if (!opacity) {
                continue
            }

            // Corners on the opposite edges of the flat chart (the frame lies across its seam)
            const scale = localScale(footprint.center)

            if (scale == null || !isPlausibleFrameSize(sizePx, footprint.size, scale)) {
                continue
            }

            const xs = full.map((point) => point[0])
            const ys = full.map((point) => point[1])

            // Entirely off the canvas: nothing to draw, and nothing to download
            if (Math.max(...xs) < 0 || Math.min(...xs) > width || Math.max(...ys) < 0 || Math.min(...ys) > height) {
                continue
            }

            let outline: Quad | null = null

            if (sizePx >= LARGE_PHOTO_FROM_PX) {
                const large = getImage(footprint.largeUrl, true)

                if (large && drawImage(context, large, full, opacity)) {
                    outline = full
                }
            }

            if (!outline) {
                const medium = getImage(footprint.mediumUrl, false)
                const quad = medium ? projectCorners(footprint.mediumCorners) : null

                if (medium && quad && drawImage(context, medium, quad, opacity)) {
                    outline = quad
                }
            }

            // No picture yet (still loading, or the file is gone): the frame alone marks the field
            const frame = outline ?? full

            context.beginPath()
            frame.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)))
            context.closePath()
            context.lineWidth = 1
            context.strokeStyle = FRAME_COLOR
            context.stroke()

            if (outline) {
                drawn.push({ footprint, quad: outline })
                footprint.objects.forEach((name) => names.add(name))
            }
        }

        evictLarge()

        return names
    }

    const hitTest = (x: number, y: number): PreparedFootprint[] => {
        const hits: PreparedFootprint[] = []

        // Painted last = on top: a close-up inside a wide field comes first
        for (let index = drawn.length - 1; index >= 0; index--) {
            const entry = drawn[index]

            if (entry && isInsideQuad(entry.quad, x, y)) {
                hits.push(entry.footprint)
            }
        }

        return hits
    }

    return {
        draw,
        hitTest,
        reset: () => {
            drawn = []
        }
    }
}
