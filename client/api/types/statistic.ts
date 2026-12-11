import { ApiModel } from '@/api'

/* Telescope */
export interface ResTelescope {
    count: number
    items: ApiModel.Telescope[]
}

export interface ReqTelescope {
    period?: string
}

/* Stargazing */
export interface ResStargazing {
    events: number
    members: number
}

/* Observatory: the catalog's objects with frames in the archive, their frames and exposure (seconds) */
export interface ResObservatory {
    objects: number
    frames: number
    exposure: number
}
