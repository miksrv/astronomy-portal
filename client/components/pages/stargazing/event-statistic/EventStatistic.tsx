import React, { useMemo } from 'react'
import dayjs from 'dayjs'
import type { EChartsReactProps } from 'echarts-for-react'
import { Container, Skeleton } from 'simple-react-ui-kit'

import dynamic from 'next/dynamic'
import { useTranslation } from 'next-i18next/pages'

import { API } from '@/api'
import { formatUTCDate } from '@/utils/dates'
import {
    CombinedStatus,
    getCombinedStatus,
    getStatusLabel,
    STATUS_COLORS,
    STATUS_ORDER
} from '@/utils/eventRegistrations'

import { getBarConfig, getPieConfig, getTimelineConfig } from './charts'
import { AGE_GROUP_LABELS, AGE_GROUP_ORDER, CHILD_AGE_GROUP_LABELS, CHILD_AGE_GROUP_ORDER } from './constants'
import { getChildAgeGroup } from './utils'

import styles from './styles.module.sass'

const ReactECharts = dynamic<EChartsReactProps>(() => import('echarts-for-react'), {
    ssr: false
})

interface EventStatisticProps {
    eventId: string
}

export const EventStatistic: React.FC<EventStatisticProps> = ({ eventId }) => {
    const { t, i18n } = useTranslation()

    const { data, isLoading } = API.useEventGetStatisticQuery(eventId)

    // Registration status breakdown is derived on the client from the same list
    // the "Регистрации" table already fetches (RTK Query dedupes the identical
    // request), since the /statistic endpoint intentionally counts only
    // pending/confirmed registrations and doesn't expose a per-status split.
    const { data: registrationsData, isLoading: isRegistrationsLoading } =
        API.useEventGetRegistrationsListQuery(eventId)

    // The page's getServerSideProps already fetched this event for the title,
    // so this dedupes against the same cached request rather than firing a
    // second one. Unlike `Events::upcoming()` (which turns `availableTickets`
    // into a remaining count), `Events::show()` — what this hook calls —
    // returns the raw `max_tickets` unmodified, so `availableTickets` here is
    // the event's total *capacity*. Remaining seats = capacity minus adults
    // already booked (tickets are only counted by adults — children are free
    // and don't consume capacity, mirroring `Events::upcoming()`'s own logic).
    const { data: eventData, isLoading: isEventLoading } = API.useEventGetItemQuery(eventId)

    const ticketsCapacity = eventData?.availableTickets
    const soldTickets = data?.totalAdults ?? 0
    const remainingTickets = ticketsCapacity != null ? Math.max(0, ticketsCapacity - soldTickets) : undefined
    const percentSold =
        ticketsCapacity && ticketsCapacity > 0 ? Math.round((soldTickets / ticketsCapacity) * 100) : null

    const seatsLoading = isEventLoading || isLoading

    const avgGroupSize = data && data.totalRegistrations > 0 ? data.totalParticipants / data.totalRegistrations : null

    const progressColor =
        percentSold == null ? undefined : percentSold >= 100 ? 'red' : percentSold >= 80 ? 'orange' : 'green'

    const statusCounts = useMemo(() => {
        const counts: Record<CombinedStatus, number> = {
            canceled: 0,
            confirmed: 0,
            failed: 0,
            pending: 0,
            refunded: 0
        }

        for (const item of registrationsData?.items ?? []) {
            counts[getCombinedStatus(item)] += 1
        }

        return counts
    }, [registrationsData])

    // Children's age distribution, bucketed from the same registrations list
    // (see `statusCounts` above for why — RTK Query dedupes the request).
    // Only 'pending'/'confirmed' bookings count, mirroring the adult
    // `ageGroups` breakdown the /statistic endpoint computes server-side, so
    // cancelled/failed/refunded registrations don't skew the distribution.
    const childrenAgeGroupCounts = useMemo(() => {
        const counts: Record<string, number> = {
            '11to12': 0,
            '13to14': 0,
            '15to17': 0,
            '5to6': 0,
            '7to8': 0,
            '9to10': 0
        }

        for (const item of registrationsData?.items ?? []) {
            const combinedStatus = getCombinedStatus(item)
            if (combinedStatus !== 'confirmed' && combinedStatus !== 'pending') {
                continue
            }

            for (const age of item.childrenAges ?? []) {
                const group = getChildAgeGroup(age)
                counts[group] = (counts[group] ?? 0) + 1
            }
        }

        return counts
    }, [registrationsData])

    // Registrations are bucketed into hourly bins and split by combined status
    // (client-side, from the same registrations list the status pie chart and
    // "Регистрации" table already fetch — RTK Query dedupes the identical
    // request) so the chart shows both *when* people register and *what
    // happened* to those bookings — e.g. a burst of registrations after a
    // mailing that mostly ended up unpaid. Bins with zero registrations are
    // simply absent rather than plotted as zero, since a real-time x-axis
    // already spaces sparse activity correctly.
    const hourlyStatusBuckets = useMemo(() => {
        const buckets = new Map<number, Record<CombinedStatus, number>>()

        for (const item of registrationsData?.items ?? []) {
            // The chart's axis is in the browser's time: it gets the Orenburg clock's hour
            const hourStart = dayjs(formatUTCDate(item.createdAt, 'YYYY-MM-DDTHH:00')).valueOf()

            if (!buckets.has(hourStart)) {
                buckets.set(hourStart, { canceled: 0, confirmed: 0, failed: 0, pending: 0, refunded: 0 })
            }

            buckets.get(hourStart)![getCombinedStatus(item)] += 1
        }

        const hours = Array.from(buckets.keys()).sort((a, b) => a - b)

        return { buckets, hours }
    }, [registrationsData])

    const timelineConfig = useMemo(
        () =>
            getTimelineConfig({
                hours: hourlyStatusBuckets.hours,
                series: STATUS_ORDER.map((status) => ({
                    color: STATUS_COLORS[status],
                    name: getStatusLabel(t, status),
                    values: hourlyStatusBuckets.hours.map((hour) => hourlyStatusBuckets.buckets.get(hour)![status])
                })),
                locale: i18n.language,
                formatTotal: (count) => t('pages.stargazing.statistic-hourly-total', 'Всего: {{count}}', { count })
            }),
        [hourlyStatusBuckets, i18n.language, t]
    )

    const genderConfig = useMemo(
        () =>
            getPieConfig([
                {
                    color: '#5470c6',
                    name: t('pages.stargazing.statistic-male', 'Мужчины'),
                    value: data?.genderStats.male ?? 0
                },
                {
                    color: '#ee6666',
                    name: t('pages.stargazing.statistic-female', 'Женщины'),
                    value: data?.genderStats.female ?? 0
                },
                {
                    color: '#fac858',
                    name: t('pages.stargazing.statistic-gender-unknown', 'Не указан'),
                    value: data?.genderStats.unknown ?? 0
                }
            ]),
        [data, t]
    )

    const statusConfig = useMemo(
        () =>
            getPieConfig(
                STATUS_ORDER.map((status) => ({
                    color: STATUS_COLORS[status],
                    name: getStatusLabel(t, status),
                    value: statusCounts[status]
                }))
            ),
        [statusCounts, t]
    )

    const ageGroupsConfig = useMemo(
        () =>
            getBarConfig(
                AGE_GROUP_ORDER.map((key) => AGE_GROUP_LABELS[key] ?? ''),
                AGE_GROUP_ORDER.map((key) => data?.ageGroups.find(({ group }) => group === key)?.count ?? 0),
                '#5470c6'
            ),
        [data]
    )

    const childrenAgeGroupsConfig = useMemo(
        () =>
            getBarConfig(
                CHILD_AGE_GROUP_ORDER.map((key) => CHILD_AGE_GROUP_LABELS[key] ?? ''),
                CHILD_AGE_GROUP_ORDER.map((key) => childrenAgeGroupCounts[key] ?? 0),
                '#91cc75'
            ),
        [childrenAgeGroupCounts]
    )

    return (
        <div className={styles.wrapper}>
            {/* KPI cards */}
            <div className={styles.kpiRow}>
                <Container className={styles.kpiCard}>
                    <div className={styles.kpiLabel}>
                        {t('pages.stargazing.statistic-registrations', 'Регистраций')}
                    </div>
                    <div className={styles.kpiValue}>
                        {isLoading ? (
                            <Skeleton style={{ height: '36px', width: '80px' }} />
                        ) : (
                            (data?.totalRegistrations ?? '—')
                        )}
                    </div>
                    {!isLoading && data && (
                        <div className={styles.kpiSub}>
                            {t('pages.stargazing.statistic-registrations-participants', '→ {{count}} участников', {
                                count: data.totalParticipants
                            })}
                        </div>
                    )}
                </Container>

                <Container className={styles.kpiCard}>
                    <div className={styles.kpiLabel}>{t('pages.stargazing.statistic-participants', 'Участников')}</div>
                    <div className={styles.kpiValue}>
                        {isLoading ? (
                            <Skeleton style={{ height: '36px', width: '80px' }} />
                        ) : (
                            (data?.totalParticipants ?? '—')
                        )}
                    </div>
                    {!isLoading && data && (
                        <div className={styles.kpiSub}>
                            {t(
                                'pages.stargazing.statistic-participants-breakdown',
                                '{{adults}} взрослых · {{children}} детей',
                                {
                                    adults: data.totalAdults,
                                    children: data.totalChildren
                                }
                            )}
                        </div>
                    )}
                </Container>

                <Container className={styles.kpiCard}>
                    <div className={styles.kpiLabel}>
                        {t('pages.stargazing.statistic-avg-group-size', 'Средний размер группы')}
                    </div>
                    <div className={styles.kpiValue}>
                        {isLoading ? (
                            <Skeleton style={{ height: '36px', width: '80px' }} />
                        ) : (
                            (avgGroupSize?.toFixed(1) ?? '—')
                        )}
                    </div>
                    {!isLoading && avgGroupSize != null && (
                        <div className={styles.kpiSub}>
                            {t('pages.stargazing.statistic-avg-group-size-unit', 'чел. на заявку')}
                        </div>
                    )}
                </Container>

                <Container className={styles.kpiCard}>
                    <div className={styles.kpiLabel}>
                        {t('pages.stargazing.statistic-seats-remaining', 'Осталось мест')}
                    </div>
                    <div className={styles.kpiValue}>
                        {seatsLoading ? (
                            <Skeleton style={{ height: '36px', width: '80px' }} />
                        ) : (
                            (remainingTickets ?? '—')
                        )}
                    </div>
                    {!seatsLoading && percentSold != null && (
                        <div className={styles.kpiProgress}>
                            <div
                                className={styles.kpiProgressTrack}
                                role='progressbar'
                                aria-valuenow={percentSold}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div
                                    className={styles.kpiProgressBar}
                                    data-color={progressColor}
                                    style={{ width: `${Math.min(percentSold, 100)}%` }}
                                />
                            </div>
                            <div className={styles.kpiSub}>
                                {t('pages.stargazing.statistic-percent-sold', 'Забронировано {{percent}}%', {
                                    percent: percentSold
                                })}
                            </div>
                        </div>
                    )}
                </Container>
            </div>

            {/* Registration timeline + status breakdown */}
            <div className={styles.chartsRow}>
                <Container className={styles.chartWide}>
                    <h3 className={styles.chartTitle}>
                        {t('pages.stargazing.statistic-timeline', 'Динамика регистраций')}
                    </h3>
                    {isRegistrationsLoading ? (
                        <Skeleton style={{ height: '300px', width: '100%' }} />
                    ) : (
                        <ReactECharts
                            option={timelineConfig}
                            style={{ height: '300px', width: '100%' }}
                        />
                    )}
                </Container>

                <Container className={styles.chartHalf}>
                    <h3 className={styles.chartTitle}>
                        {t('pages.stargazing.statistic-registration-status', 'Статусы регистраций')}
                    </h3>
                    {isRegistrationsLoading ? (
                        <Skeleton style={{ height: '300px', width: '100%' }} />
                    ) : (
                        <ReactECharts
                            option={statusConfig}
                            style={{ height: '300px', width: '100%' }}
                        />
                    )}
                </Container>
            </div>

            {/* Gender + Age groups (adults & children) */}
            <div className={styles.chartsRow}>
                <Container className={styles.chartHalf}>
                    <h3 className={styles.chartTitle}>
                        {t('pages.stargazing.statistic-gender', 'Распределение по полу')}
                    </h3>
                    {isLoading ? (
                        <Skeleton style={{ height: '260px', width: '100%' }} />
                    ) : (
                        <ReactECharts
                            option={genderConfig}
                            style={{ height: '260px', width: '100%' }}
                        />
                    )}
                </Container>

                <Container className={styles.chartHalf}>
                    <h3 className={styles.chartTitle}>
                        {t('pages.stargazing.statistic-age-groups-adults', 'Возрастные группы взрослых')}
                    </h3>
                    {isLoading ? (
                        <Skeleton style={{ height: '260px', width: '100%' }} />
                    ) : (
                        <ReactECharts
                            option={ageGroupsConfig}
                            style={{ height: '260px', width: '100%' }}
                        />
                    )}
                </Container>

                <Container className={styles.chartHalf}>
                    <h3 className={styles.chartTitle}>
                        {t('pages.stargazing.statistic-age-groups-children', 'Возрастные группы детей')}
                    </h3>
                    {isRegistrationsLoading ? (
                        <Skeleton style={{ height: '260px', width: '100%' }} />
                    ) : (
                        <ReactECharts
                            option={childrenAgeGroupsConfig}
                            style={{ height: '260px', width: '100%' }}
                        />
                    )}
                </Container>
            </div>
        </div>
    )
}
