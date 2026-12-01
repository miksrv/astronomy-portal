import React from 'react'
import dayjs from 'dayjs'

import { useTranslation } from 'next-i18next/pages'

import { MoonPhaseIcon } from '@/components/common/moon-phase-icon'
import { formatDEC, formatRA } from '@/utils/coordinates'

import { ObjectIcon } from './ObjectIcon'
import { azimuthToCompassKey, ObjectInfoData } from './objectInfo'
import StarMapVisibilityChart from './StarMapVisibilityChart'
import { formatPlaceClock } from './statusChip'
import { ResolvedTimeZone } from './timezone'
import { useCompassLabels } from './useCompassLabels'
import { useKindLabels } from './useKindLabels'
import { hasVisibilityChart, VisibilityChartData } from './visibilityChart'

import styles from './styles.module.sass'

interface StarMapObjectInfoProps {
    info: ObjectInfoData
    /** The moment the panel was computed for (the Moon phase icon, the visibility chart) */
    date: Date
    /** Observer position [lat, lon] in degrees, for the visibility chart */
    geopos: [number, number]
    /** The place's timezone once resolved: the clock the rise/set and best times are shown in */
    timeZone: ResolvedTimeZone | null
}

const formatDegrees = (value: number): string => `${value.toFixed(1)}°`

const StarMapObjectInfo: React.FC<StarMapObjectInfoProps> = ({ info, date, geopos, timeZone }) => {
    const { t, i18n } = useTranslation()

    const kindLabels = useKindLabels()
    const compassLabels = useCompassLabels()

    const rows: Array<{ label: string; value: React.ReactNode }> = []

    // typeof check (not just !== undefined): magnitudes originate in the bundled catalog
    // JSON files, where some entries store the value as a string
    if (typeof info.magnitude === 'number' && Number.isFinite(info.magnitude)) {
        rows.push({
            label: t('components.common.star-map.info.magnitude', 'Зв. величина'),
            value: info.magnitude.toFixed(2)
        })
    }

    // e.g. '182.1° (Ю)' — the compass point makes the direction readable at a glance
    const compassLabel = compassLabels[azimuthToCompassKey(info.azimuth)]

    rows.push(
        { label: 'RA', value: formatRA(info.ra) },
        { label: 'Dec', value: formatDEC(info.dec) },
        {
            label: t('components.common.star-map.info.altitude', 'Высота'),
            value: formatDegrees(info.altitude)
        },
        {
            label: t('components.common.star-map.info.azimuth', 'Азимут'),
            value: `${formatDegrees(info.azimuth)} (${compassLabel})`
        }
    )

    if (info.kind === 'moon') {
        rows.push(
            {
                label: t('components.common.star-map.info.moon-phase', 'Фаза'),
                value: (
                    <>
                        <MoonPhaseIcon date={date} /> {info.moonPhase?.toFixed(2)}
                    </>
                )
            },
            {
                label: t('components.common.star-map.info.illumination', 'Освещённость'),
                value: `${info.moonIllumination?.toFixed(0)}%`
            }
        )

        if (info.moonDistanceKm) {
            rows.push({
                label: t('components.common.star-map.info.distance', 'Расстояние'),
                value: `${Math.round(info.moonDistanceKm).toLocaleString(i18n?.language)} ${t(
                    'components.common.star-map.info.km',
                    'км'
                )}`
            })
        }
    }

    if (info.kind === 'planet') {
        if (info.phaseFraction !== undefined) {
            rows.push({
                label: t('components.common.star-map.info.illumination', 'Освещённость'),
                value: `${info.phaseFraction.toFixed(0)}%`
            })
        }

        if (info.distanceAu !== undefined) {
            rows.push({
                label: t('components.common.star-map.info.distance', 'Расстояние'),
                value: `${info.distanceAu.toFixed(2)} ${t('components.common.star-map.info.au', 'а.е.')}`
            })
        }
    }

    if (info.rise) {
        rows.push({
            label: t('components.common.star-map.info.rise', 'Восход'),
            value: formatPlaceClock(info.rise, timeZone)
        })
    }

    if (info.set) {
        rows.push({
            label: t('components.common.star-map.info.set', 'Заход'),
            value: formatPlaceClock(info.set, timeZone)
        })
    }

    if (info.kind === 'radiant') {
        if (info.activeFrom && info.activeTo) {
            const formatMonthDay = (monthDay: string) => {
                const [month = 1, day = 1] = monthDay.split('-').map(Number)
                return dayjs(new Date(2000, month - 1, day)).format('D MMM')
            }

            rows.push({
                label: t('components.common.star-map.info.active-period', 'Активность'),
                value: `${formatMonthDay(info.activeFrom)} — ${formatMonthDay(info.activeTo)}`
            })

            if (info.peak) {
                rows.push({
                    label: t('components.common.star-map.info.peak', 'Пик'),
                    value: formatMonthDay(info.peak)
                })
            }
        }
    }

    // Under the chart: when to look, and how much the Moon is in the way
    const nightRows = (chart: VisibilityChartData): Array<{ label: string; value: React.ReactNode }> => {
        const result: Array<{ label: string; value: React.ReactNode }> = [
            {
                label: t('components.common.star-map.info.best-time', 'Лучшее время'),
                value: chart.best
                    ? `${formatPlaceClock(chart.best.time, timeZone)}, ${Math.round(chart.best.altitude)}°`
                    : t('components.common.star-map.info.not-visible', 'ночью не видно')
            }
        ]

        if (chart.moon) {
            result.push(
                {
                    label: t('components.common.star-map.info.moon-distance', 'До Луны'),
                    value: `${Math.round(chart.moon.separation)}°`
                },
                {
                    label: t('components.common.star-map.info.moon-lit', 'Луна освещена'),
                    value: `${Math.round(chart.moon.illumination)}%`
                }
            )
        }

        return result
    }

    // Kind · designation · radiant status. The Sun and the Moon are named by their kind
    // ("Луна · Луна" otherwise), so the kind is dropped when it repeats the name.
    const kindLine = [
        kindLabels[info.kind] !== info.name ? kindLabels[info.kind] : undefined,
        info.designation,
        info.kind === 'radiant'
            ? info.isActive
                ? t('components.common.star-map.info.active-now', 'активен')
                : t('components.common.star-map.info.inactive', 'не активен')
            : undefined
    ]
        .filter(Boolean)
        .join(' · ')

    // The popup container itself lives in StarMapRender; this content announces itself
    // when it changes (the map click that opens it moves no focus)
    return (
        <div
            className={styles.infoPanel}
            aria-live={'polite'}
        >
            <div className={styles.infoPanelHeader}>
                <ObjectIcon
                    kind={info.kind}
                    body={info.body}
                    dsoType={info.dsoType}
                    date={date}
                />
                <div>
                    <h3 className={styles.infoPanelName}>{info.name}</h3>
                    {kindLine && <div className={styles.infoPanelKind}>{kindLine}</div>}
                </div>
            </div>

            <dl className={styles.infoPanelRows}>
                {rows.map((row, index) => (
                    <React.Fragment key={index}>
                        <dt>{row.label}</dt>
                        <dd>{row.value}</dd>
                    </React.Fragment>
                ))}
            </dl>

            {hasVisibilityChart(info) && (
                <StarMapVisibilityChart
                    info={info}
                    geopos={geopos}
                    date={date}
                    timeZone={timeZone}
                >
                    {(chart) => (
                        <dl className={styles.infoPanelRows}>
                            {nightRows(chart).map((row, index) => (
                                <React.Fragment key={index}>
                                    <dt>{row.label}</dt>
                                    <dd>{row.value}</dd>
                                </React.Fragment>
                            ))}
                        </dl>
                    )}
                </StarMapVisibilityChart>
            )}
        </div>
    )
}

// `info` is a fresh object per click and `date` a Date instance — the memo saves the
// re-renders in between (live clock, settings changes) while the same popup stays open
export default React.memo(StarMapObjectInfo)
