/** Older than this, the archive's figures on the site are stale: the archive has not answered for a while */
export const ARCHIVE_STALE_HOURS = 48

/**
 * Whether an editor should be told the archive's figures are old: fetched longer than
 * `ARCHIVE_STALE_HOURS` ago, or never (the archive has not answered since the site started).
 */
export const isArchiveStale = (updatedAt: string | null | undefined, now: Date): boolean =>
    !updatedAt || now.getTime() - new Date(updatedAt).getTime() > ARCHIVE_STALE_HOURS * 3_600_000
