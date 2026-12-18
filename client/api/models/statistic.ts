export interface Telescope {
    telescope_date: string
    total_exposure: number
    frames_count: number
    catalog_items: string[]
}

export interface Statistic {
    frames?: number
    exposure?: number
    fileSize?: number
}
