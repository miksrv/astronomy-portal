import { ApiModel } from '@/api'

export type Request = ApiModel.Object & {
    /** What the editor looked up in SIMBAD in the form, stored with the object */
    simbad?: SimbadFacts | null
}

/** `GET /objects/simbad/:name`: SIMBAD's answer for a name, nothing stored */
export interface SimbadFacts {
    simbadId: string
    /** J2000, degrees */
    ra: number
    dec: number
    type: string | null
    /** Arcminutes */
    majAxis: number | null
    minAxis: number | null
    /** V magnitude; null for a nebula (SIMBAD's would be its central star's) */
    magnitude: number | null
    aliases: string[]
}

export interface Response {
    count?: number
    items: ApiModel.Object[]
    /** `GET /objects`: when the frames and nights were fetched from the observatory's archive (UTC ISO); null — never */
    archiveUpdatedAt?: string | null
}

/** `GET /objects/:name/frames`: one light frame of the object in the observatory's archive */
export interface Frame {
    /** UTC, ISO 8601 */
    time: string
    filter: ApiModel.FilterTypes
    /** Seconds */
    exposure: number
    gain?: number | null
    offset?: number | null
    /** °C */
    ccdTemp?: number | null
    fileName?: string | null
}

/** `GET /objects/:name/frames`, oldest first */
export interface ResFrames {
    count?: number
    items: Frame[]
}

/** `GET /objects/archive/unlinked`: a name the archive has frames of and the catalog no object for */
export interface UnlinkedName {
    name: string
    frames: number
    /** Seconds */
    exposure: number
    /** `YYYY-MM-DD` */
    firstNight: string | null
    lastNight: string | null
}

/** `GET /objects/archive/unlinked`, latest shot first */
export interface ResUnlinked {
    count?: number
    items: UnlinkedName[]
}
