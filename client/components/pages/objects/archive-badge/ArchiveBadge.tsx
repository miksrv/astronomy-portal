import React from 'react'
import { Badge } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { ApiModel, useAppSelector } from '@/api'
import { useNow } from '@/hooks/useNow'
import { formatDate } from '@/utils/dates'
import { hasPermission } from '@/utils/permissions'

import { isArchiveStale } from './utils'

interface ArchiveBadgeProps {
    /** When the figures were fetched from the observatory's archive (`GET /objects`), UTC ISO */
    updatedAt?: string | null
}

/**
 * For editors only: the frames and nights on the page come from a copy of the observatory's
 * archive older than two days — the archive has not answered (down, the key revoked, too slow).
 * Visitors see the copy as it is.
 */
export const ArchiveBadge: React.FC<ArchiveBadgeProps> = ({ updatedAt }) => {
    const { t, i18n } = useTranslation()

    const user = useAppSelector((state) => state.auth.user)
    // Undefined on the server: the badge never takes part in the cached HTML
    const now = useNow(10 * 60_000)

    if (!now || !hasPermission(user, ApiModel.Permission.OBJECTS_MANAGE) || !isArchiveStale(updatedAt, now)) {
        return null
    }

    return (
        <Badge
            icon={'Time'}
            size={'small'}
            label={
                updatedAt
                    ? t('pages.objects.archive-stale', 'Данные архива на {{date}}', {
                          date: formatDate(updatedAt, 'D MMMM YYYY, HH:mm', i18n.language)
                      })
                    : t('pages.objects.archive-none', 'Нет данных архива кадров')
            }
        />
    )
}
