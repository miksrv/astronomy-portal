import { ApiModel } from '@/api'
import { hosts } from '@/api/constants'
import { pixelToSky, Wcs } from '@/utils/wcs'

import { angularSeparation } from './telescope'

/**
 * The observatory's own photos on the sky: every plate-solved picture knows where it sits
 * and how it is turned (the linear part of its WCS, `GET /photos/footprints`), so once the
 * visitor zooms in far enough the photo itself is drawn in place of the object's marker.
 * Pure data here: which frames to keep, their corners on the sky and the transform that
 * lays an image over three projected corners. The drawing is in photoFootprintsLayer.ts.
 */

export type SkyCoordinates = { ra: number; dec: number }

/** A picture's corners on the sky: top left, top right, bottom right, bottom left */
export type SkyCorners = [SkyCoordinates, SkyCoordinates, SkyCoordinates, SkyCoordinates]

export type PreparedFootprint = {
    photoId: string
    objects: string[]
    /** The whole frame (the `_large` file the solve was made on), screen-sized by the image optimizer */
    largeUrl: string
    /** The `_medium` preview: only the middle of the frame, see mediumCropRect */
    mediumUrl: string
    center: SkyCoordinates
    /** Corners of the whole frame (the `_large` file) */
    corners: SkyCorners
    /** Corners of the part of the frame the `_medium` preview shows */
    mediumCorners: SkyCorners
    /** The longer side of the frame, degrees */
    size: number
}

/** 2D affine transform as the canvas takes it: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type AffineTransform = [a: number, b: number, c: number, d: number, e: number, f: number]

type Point = [number, number]

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isPair = (value: unknown): value is [number, number] =>
    Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber)

/** A frame whose numbers can place a picture; anything else from the API is skipped */
const isUsable = (item: ApiModel.PhotoFootprint | null | undefined): item is ApiModel.PhotoFootprint =>
    !!item &&
    !!item.photoId &&
    !!item.dirName &&
    !!item.fileName &&
    !!item.fileExt &&
    isFiniteNumber(item.width) &&
    item.width > 0 &&
    isFiniteNumber(item.height) &&
    item.height > 0 &&
    isPair(item.crval) &&
    isPair(item.crpix) &&
    Array.isArray(item.cd) &&
    item.cd.length === 2 &&
    isPair(item.cd[0]) &&
    isPair(item.cd[1])

/**
 * Frames larger than this are not laid over the map: the affine placement (three corners)
 * stops matching the projection's curvature, and a picture that wide is a landscape shot
 * rather than a telescope frame.
 */
export const MAX_FOOTPRINT_SIZE_DEG = 12

const photoUrl = (item: ApiModel.PhotoFootprint, size: 'medium' | 'large'): string =>
    `${hosts.photo}${item.dirName}/${item.fileName}_${size}.${item.fileExt}`

/** Size the backend cuts the `_medium` preview to (PhotoUploadLibrary: `fit(500, 400, 'center')`) */
export const MEDIUM_PHOTO_SIZE = { width: 500, height: 400 }

export type PixelRect = { x: number; y: number; width: number; height: number }

/**
 * The part of a `width`×`height` picture its `_medium` preview shows. The preview is not the
 * whole frame scaled down: it is cut to 5:4 around the centre, so it has to be laid over that
 * middle part only, or a 3:2 frame would be squeezed sideways.
 */
export const mediumCropRect = (width: number, height: number): PixelRect => {
    const scale = Math.max(MEDIUM_PHOTO_SIZE.width / width, MEDIUM_PHOTO_SIZE.height / height)
    const cropWidth = Math.min(width, MEDIUM_PHOTO_SIZE.width / scale)
    const cropHeight = Math.min(height, MEDIUM_PHOTO_SIZE.height / scale)

    return { x: (width - cropWidth) / 2, y: (height - cropHeight) / 2, width: cropWidth, height: cropHeight }
}

/** Sky corners of a pixel rectangle of the picture (its outer edges, not the pixel centres) */
const rectCorners = (wcs: Wcs, rect: PixelRect): SkyCorners => {
    // Pixel centres are whole numbers, 0-based, so the outer edge is half a pixel out
    const left = rect.x - 0.5
    const top = rect.y - 0.5
    const right = rect.x + rect.width - 0.5
    const bottom = rect.y + rect.height - 0.5

    return [
        pixelToSky(wcs, { x: left, y: top }),
        pixelToSky(wcs, { x: right, y: top }),
        pixelToSky(wcs, { x: right, y: bottom }),
        pixelToSky(wcs, { x: left, y: bottom })
    ]
}

const prepare = (item: ApiModel.PhotoFootprint): PreparedFootprint | null => {
    const wcs: Wcs = { crval: item.crval, crpix: item.crpix, cd: item.cd, width: item.width, height: item.height }

    const corners = rectCorners(wcs, { x: 0, y: 0, width: item.width, height: item.height })
    const mediumCorners = rectCorners(wcs, mediumCropRect(item.width, item.height))
    const center = pixelToSky(wcs, { x: (item.width - 1) / 2, y: (item.height - 1) / 2 })

    const values = [center, ...corners, ...mediumCorners].flatMap((point) => [point.ra, point.dec])

    if (!values.every(isFiniteNumber)) {
        return null
    }

    const size = Math.max(
        angularSeparation(corners[0].ra, corners[0].dec, corners[1].ra, corners[1].dec),
        angularSeparation(corners[0].ra, corners[0].dec, corners[3].ra, corners[3].dec)
    )

    if (!(size > 0) || size > MAX_FOOTPRINT_SIZE_DEG) {
        return null
    }

    return {
        photoId: item.photoId,
        objects: item.objects ?? [],
        mediumUrl: photoUrl(item, 'medium'),
        largeUrl: optimizedPhotoUrl(photoUrl(item, 'large')),
        center,
        corners,
        mediumCorners,
        size
    }
}

/**
 * Two frames closer than this fraction of the smaller one's size show the same field:
 * only the newer photo is kept, or re-shoots of one object would be painted over each other.
 */
const SAME_FIELD_FRACTION = 0.25

/**
 * The frames worth drawing, from the API's list (newest photo first): unusable solves are
 * dropped, of several photos of one field the newest wins, and the result is ordered widest
 * first so that a close-up is painted over the wide field it sits in.
 */
export const prepareFootprints = (items?: Array<ApiModel.PhotoFootprint | null> | null): PreparedFootprint[] => {
    const kept: PreparedFootprint[] = []

    for (const item of items ?? []) {
        const footprint = isUsable(item) ? prepare(item) : null

        if (!footprint) {
            continue
        }

        const duplicate = kept.some(
            (other) =>
                angularSeparation(footprint.center.ra, footprint.center.dec, other.center.ra, other.center.dec) <
                    Math.min(footprint.size, other.size) * SAME_FIELD_FRACTION &&
                Math.max(footprint.size, other.size) / Math.min(footprint.size, other.size) < 1.5
        )

        if (!duplicate) {
            kept.push(footprint)
        }
    }

    return kept.sort((a, b) => b.size - a.size)
}

/**
 * The frame to show for an object's photo: that very photo's when it is placed on the sky,
 * otherwise the closest view of the object the archive has (the smallest frame it is on —
 * not a wide field it merely appears in).
 */
export const findFootprintByObject = (
    footprints: PreparedFootprint[] | null | undefined,
    objectName?: string,
    photoId?: string
): PreparedFootprint | undefined => {
    if (!objectName || !footprints) {
        return undefined
    }

    const candidates = footprints.filter((footprint) => footprint.objects.includes(objectName))

    return (
        candidates.find((footprint) => footprint.photoId === photoId) ??
        candidates.reduce<PreparedFootprint | undefined>(
            (closest, footprint) => (!closest || footprint.size < closest.size ? footprint : closest),
            undefined
        )
    )
}

/**
 * The transform that draws an image of `width`×`height` pixels so that its top-left,
 * top-right and bottom-left corners land on the three given screen points. Null when the
 * points are (nearly) on one line: nothing sensible can be drawn there.
 */
export const affineFromCorners = (
    topLeft: Point,
    topRight: Point,
    bottomLeft: Point,
    width: number,
    height: number
): AffineTransform | null => {
    if (!(width > 0) || !(height > 0)) {
        return null
    }

    const a = (topRight[0] - topLeft[0]) / width
    const b = (topRight[1] - topLeft[1]) / width
    const c = (bottomLeft[0] - topLeft[0]) / height
    const d = (bottomLeft[1] - topLeft[1]) / height

    const values = [a, b, c, d, topLeft[0], topLeft[1]]

    if (!values.every(Number.isFinite) || Math.abs(a * d - b * c) < 1e-12) {
        return null
    }

    return [a, b, c, d, topLeft[0], topLeft[1]]
}

/** Frames whose longer side is below this many pixels stay a marker: nothing to see yet */
export const MIN_FRAME_PX = 36

/** From this size on the picture is fully opaque; between the two it fades in */
export const FULL_OPACITY_PX = 140

/** How opaque the picture is drawn at a given on-screen size (0 = not drawn) */
export const footprintOpacity = (sizePx: number): number => {
    if (!(sizePx >= MIN_FRAME_PX)) {
        return 0
    }

    return Math.min(1, 0.35 + (0.65 * (sizePx - MIN_FRAME_PX)) / (FULL_OPACITY_PX - MIN_FRAME_PX))
}

/**
 * How much longer than its angular size predicts a frame's side may come out on screen.
 * In the flat sky chart a frame lying across the projection's seam gets its corners on the
 * opposite edges of the map: a "side" as wide as the whole world. Such a frame is skipped.
 */
export const MAX_FRAME_STRETCH = 2.5

/** Whether a frame's on-screen size is what its angular size and the local map scale predict */
export const isPlausibleFrameSize = (sizePx: number, sizeDeg: number, pixelsPerDegree: number): boolean =>
    pixelsPerDegree > 0 && sizePx <= sizeDeg * pixelsPerDegree * MAX_FRAME_STRETCH

/** Past this on-screen size the 500 px preview is visibly soft and a sharper copy is fetched */
export const LARGE_PHOTO_FROM_PX = 520

/**
 * Width of that sharper copy. The `_large` file itself is up to 4096 px and several megabytes
 * — 50 MB once decoded, redrawn on every frame of a drag — so it is asked from the Next image
 * optimizer at a screen-sized width instead (one of its `deviceSizes`, WebP/AVIF, cached).
 */
export const LARGE_PHOTO_WIDTH = 1920

/** How many sharp copies are kept decoded at once; the least recently drawn goes first */
export const MAX_LARGE_PHOTOS = 4

/** How many pictures may be downloading at once; the rest wait for the next redraw */
export const MAX_PHOTO_LOADS = 4

/** The image optimizer's URL of a remote picture at a width */
export const optimizedPhotoUrl = (url: string, width: number = LARGE_PHOTO_WIDTH): string =>
    `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=75`

/**
 * Altitude (degrees) of a sky position over the horizon, given the zenith's own position.
 * Plain trigonometry, for the per-frame "is this photo above the ground" test.
 */
export const altitudeFromZenith = (position: SkyCoordinates, zenith: SkyCoordinates): number =>
    90 - angularSeparation(position.ra, position.dec, zenith.ra, zenith.dec)

/**
 * Zoom factor (relative to the current zoom) that makes a frame of `sizeDeg` take
 * `fraction` of the visible area's smaller side. `pixelsPerDegree` is the map's scale at the
 * frame, measured at the current zoom.
 */
export const fitZoomFactor = (
    sizeDeg: number,
    pixelsPerDegree: number,
    viewport: { width: number; height: number },
    fraction: number = 0.6
): number | null => {
    const currentPx = sizeDeg * pixelsPerDegree
    const targetPx = Math.min(viewport.width, viewport.height) * fraction

    if (!(currentPx > 0) || !(targetPx > 0)) {
        return null
    }

    return targetPx / currentPx
}
