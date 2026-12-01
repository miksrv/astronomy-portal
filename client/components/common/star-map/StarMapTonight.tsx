import React, { useEffect, useMemo, useState } from 'react'
import { Button, Container, Icon, Spinner } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { getShowerDisplayName, loadMeteorShowers, MeteorShower } from './meteorShowers'
import { ObjectIcon } from './ObjectIcon'
import { StarMapObject } from './StarMap'
import { formatPlaceClock } from './statusChip'
import { ResolvedTimeZone } from './timezone'
import {
    buildTonightPlan,
    buildUpcomingNightTimeline,
    loadTonightCatalog,
    TonightCatalogEntry,
    TonightItem
} from './tonight'
import { useBodyLabels } from './useBodyLabels'

import styles from './styles.module.sass'

interface StarMapTonightProps {
    open: boolean
    /** Observer position [lat, lon] in degrees */
    geopos: [number, number]
    /** Selected moment; null means the live "now" sky */
    date: Date | null
    /** The instant the map is currently drawn for */
    resolveDate: () => Date
    /** The portal's own objects: the ones the archive has a photo of are marked in the list */
    objects?: StarMapObject[]
    timeZone: ResolvedTimeZone | null
    /** Resolve the place's timezone, so the times are the place's and not the browser's */
    onEnsureTimeZone: () => void
    /** A row was chosen: go to the object at its best moment */
    onSelect: (item: TonightItem, name: string) => void
    onClose: () => void
}

type Catalogs = {
    catalog: TonightCatalogEntry[]
    showers: MeteorShower[]
}

/**
 * "What to see tonight": the Moon and planets, the best deep-sky objects and the active
 * meteor showers of the coming night at the visitor's place, each with the moment it stands
 * highest. Choosing a row takes the map there and to that moment. The planning itself is in
 * tonight.ts; the catalogs load the first time the panel opens.
 */
const StarMapTonight: React.FC<StarMapTonightProps> = ({
    open,
    geopos,
    date,
    resolveDate,
    objects,
    timeZone,
    onEnsureTimeZone,
    onSelect,
    onClose
}) => {
    const { t, i18n } = useTranslation()
    const bodyLabels = useBodyLabels()

    const [catalogs, setCatalogs] = useState<Catalogs | null>(null)

    useEffect(() => {
        if (!open || catalogs) {
            return
        }

        let cancelled = false

        // Each loader answers with an empty list on a failed fetch, so this never rejects
        void Promise.all([loadTonightCatalog(), loadMeteorShowers()]).then(([catalog, showers]) => {
            if (!cancelled) {
                setCatalogs({ catalog, showers })
            }
        })

        return () => {
            cancelled = true
        }
    }, [open, catalogs])

    // The times below are the place's own once its timezone is known
    useEffect(() => {
        if (open) {
            onEnsureTimeZone()
        }
    }, [open, geopos, onEnsureTimeZone])

    const [lat, lon] = geopos
    const selectedTime = date?.getTime()

    // Planned for the day the map shows: recomputed when the panel opens, the place moves or
    // another moment is picked — not while the clock merely runs
    const plan = useMemo(() => {
        if (!open || !catalogs) {
            return null
        }

        return buildTonightPlan({
            timeline: buildUpcomingNightTimeline([lat, lon], resolveDate()),
            catalog: catalogs.catalog,
            portalObjects: objects,
            showers: catalogs.showers
        })
        // resolveDate is read on purpose only when one of the inputs below changes
    }, [open, catalogs, lat, lon, selectedTime, objects])

    // Literal t() calls so the locale scanner keeps the keys
    const typeLabels = useMemo<Record<string, string>>(() => {
        const galaxy = t('components.common.star-map.tonight.type-galaxy', 'Галактика')
        const nebula = t('components.common.star-map.tonight.type-nebula', 'Туманность')

        return {
            oc: t('components.common.star-map.tonight.type-open-cluster', 'Рассеянное скопление'),
            gc: t('components.common.star-map.tonight.type-globular-cluster', 'Шаровое скопление'),
            pn: t('components.common.star-map.tonight.type-planetary-nebula', 'Планетарная туманность'),
            snr: t('components.common.star-map.tonight.type-supernova-remnant', 'Остаток сверхновой'),
            s: galaxy,
            e: galaxy,
            i: galaxy,
            g: galaxy,
            sd: galaxy,
            s0: galaxy,
            gg: galaxy,
            bn: nebula,
            en: nebula,
            rn: nebula,
            sfr: nebula
        }
    }, [t])

    if (!open) {
        return null
    }

    const magnitudeLabel = (magnitude?: number) =>
        typeof magnitude === 'number' && Number.isFinite(magnitude)
            ? t('components.common.star-map.tonight.magnitude', '{{value}}ᵐ', {
                  // A real minus sign: the hyphen of toFixed() reads as a dash next to the name
                  value: magnitude.toFixed(1).replace('-', '−')
              })
            : undefined

    /** What a row is called, and the line under the name */
    const describe = (item: TonightItem): { name: string; detail: string } => {
        if (item.kind === 'moon') {
            return {
                name: bodyLabels[item.id] ?? item.id,
                detail: t('components.common.star-map.tonight.moon-lit', 'освещена на {{percent}}%', {
                    percent: Math.round(item.illumination ?? 0)
                })
            }
        }

        if (item.kind === 'planet') {
            return { name: bodyLabels[item.id] ?? item.id, detail: magnitudeLabel(item.magnitude) ?? '' }
        }

        if (item.kind === 'radiant') {
            const shower = catalogs?.showers.find((entry) => entry.id === item.id)

            return {
                name: shower ? getShowerDisplayName(shower, i18n?.language) : item.id,
                detail: t('components.common.star-map.tonight.shower-rate', 'до {{rate}} метеоров в час на пике', {
                    rate: item.zhr ?? 0
                })
            }
        }

        const proper = (i18n?.language === 'ru' ? item.nameRu : undefined) || item.name
        const designation = item.desig ?? item.id

        return {
            name: proper ? `${designation} · ${proper}` : designation,
            detail: [typeLabels[item.type ?? ''], magnitudeLabel(item.magnitude)].filter(Boolean).join(' · ')
        }
    }

    const renderSection = (title: string, items: TonightItem[]) =>
        items.length > 0 && (
            <section className={styles.tonightSection}>
                <h3 className={styles.tonightSectionTitle}>{title}</h3>
                <ul className={styles.tonightList}>
                    {items.map((item) => {
                        const { name, detail } = describe(item)

                        return (
                            <li key={`${item.kind}_${item.id}`}>
                                <Button
                                    unstyled={true}
                                    className={styles.tonightItem}
                                    onClick={() => onSelect(item, name)}
                                >
                                    <ObjectIcon
                                        kind={item.kind}
                                        body={item.id}
                                        dsoType={item.type}
                                        date={item.bestTime}
                                    />
                                    <span className={styles.searchResultText}>
                                        <span className={styles.searchResultName}>{name}</span>
                                        <span className={styles.searchResultKind}>
                                            {detail}
                                            {item.portalObject && (
                                                <span
                                                    className={styles.tonightBadge}
                                                    title={t(
                                                        'components.common.star-map.tonight.has-photo',
                                                        'Есть снимок обсерватории'
                                                    )}
                                                >
                                                    <Icon name={'Photo'} />
                                                </span>
                                            )}
                                            {item.moonNear && (
                                                <span
                                                    className={styles.tonightBadge}
                                                    title={t(
                                                        'components.common.star-map.tonight.moon-near',
                                                        'Рядом яркая Луна'
                                                    )}
                                                >
                                                    <Icon name={'Moon'} />
                                                </span>
                                            )}
                                        </span>
                                    </span>
                                    <span className={styles.tonightBest}>
                                        <span>{formatPlaceClock(item.bestTime, timeZone)}</span>
                                        <span
                                            className={styles.searchResultKind}
                                        >{`${Math.round(item.bestAltitude)}°`}</span>
                                    </span>
                                </Button>
                            </li>
                        )
                    })}
                </ul>
            </section>
        )

    const isEmpty = !!plan && !plan.solarSystem.length && !plan.deepSky.length && !plan.showers.length

    return (
        <Container className={styles.tonightPanel}>
            <div className={styles.tonightHeader}>
                <div>
                    <h2 className={styles.tonightTitle}>
                        {t('components.common.star-map.tonight.title', 'Что посмотреть этой ночью')}
                    </h2>
                    {plan?.darkFrom && plan.darkTo && (
                        <div className={styles.searchStatus}>
                            {plan.window && plan.window.sunLimit > -18
                                ? t(
                                      'components.common.star-map.tonight.twilight-hours',
                                      'Светлая ночь: сумерки с {{from}} до {{to}}',
                                      {
                                          from: formatPlaceClock(plan.darkFrom, timeZone),
                                          to: formatPlaceClock(plan.darkTo, timeZone)
                                      }
                                  )
                                : t('components.common.star-map.tonight.dark-hours', 'Темно с {{from}} до {{to}}', {
                                      from: formatPlaceClock(plan.darkFrom, timeZone),
                                      to: formatPlaceClock(plan.darkTo, timeZone)
                                  })}
                        </div>
                    )}
                </div>
                <Button
                    icon={'Close'}
                    size={'small'}
                    mode={'secondary'}
                    aria-label={t('components.common.star-map.close', 'Закрыть')}
                    className={styles.tonightClose}
                    onClick={onClose}
                />
            </div>

            {!plan && (
                <div className={styles.searchStatus}>
                    <Spinner className={styles.searchSpinner} />
                    {t('components.common.star-map.search.loading', 'Загрузка каталогов…')}
                </div>
            )}

            {plan && !plan.window && (
                <div className={styles.searchStatus}>
                    {t(
                        'components.common.star-map.tonight.no-night',
                        'В выбранном месте сейчас не темнеет: ночи слишком светлые'
                    )}
                </div>
            )}

            {plan?.window && isEmpty && (
                <div className={styles.searchStatus}>
                    {t(
                        'components.common.star-map.tonight.empty',
                        'Этой ночью ничего примечательного высоко не поднимается'
                    )}
                </div>
            )}

            {plan && !isEmpty && (
                <div className={styles.tonightBody}>
                    {renderSection(
                        t('components.common.star-map.tonight.solar-system', 'Луна и планеты'),
                        plan.solarSystem
                    )}
                    {renderSection(t('components.common.star-map.tonight.deep-sky', 'Глубокий космос'), plan.deepSky)}
                    {renderSection(t('components.common.star-map.tonight.showers', 'Метеорные потоки'), plan.showers)}
                    <p className={styles.tonightHint}>
                        {t(
                            'components.common.star-map.tonight.hint',
                            'Время и высота: когда объект выше всего. Нажмите на строку, и карта покажет его в этот момент.'
                        )}
                    </p>
                </div>
            )}
        </Container>
    )
}

export default StarMapTonight
