import React from 'react'
import { Button, cn } from 'simple-react-ui-kit'

import Image from 'next/image'
import Link from 'next/link'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel } from '@/api'
import { Counter } from '@/components/ui'
import { createMediumPhotoUrl, createPhotoTitle } from '@/utils/photos'

import styles from './styles.module.sass'

interface MainSectionObservatoryProps {
    photos?: ApiModel.Photo[]
}

export const MainSectionObservatory: React.FC<MainSectionObservatoryProps> = ({ photos }) => {
    const { t } = useTranslation()

    // The observatory's archive, the same totals as the catalog (/objects)
    const { data: stats } = API.useStatisticGetObservatoryQuery()

    return (
        <section className={styles.section}>
            <div
                className={styles.sectionBg}
                style={{ backgroundImage: 'url(/images/index-observatory.webp)' }}
            />
            <div className={styles.sectionGrid}>
                <div className={cn(styles.sectionText, 'animate')}>
                    <span className={styles.sectionLabel}>
                        {t('components.pages.index.main-sections.kicker-observatory', '02 · Обсерватория')}
                    </span>
                    <h2 className={styles.sectionTitle}>
                        {t('components.pages.index.main-sections.observatory-title-start', 'Наш наблюдательный')}{' '}
                        <em>{t('components.pages.index.main-sections.observatory-title-accent', 'пункт')}</em>
                    </h2>
                    <p className={styles.sectionDesc}>
                        {t(
                            'components.pages.index.main-sections.observatory-description',
                            'Откройте для себя вселенную с нашего стационарного наблюдательного пункта, оборудованного передовыми телескопами.'
                        )}
                    </p>
                    <div className={styles.heroCta}>
                        <Button
                            mode={'primary'}
                            label={t('components.pages.index.main-sections.photos-button', 'Фотографии')}
                            link={'/photos'}
                        />
                        <Button
                            mode={'secondary'}
                            label={t('components.pages.index.main-sections.objects-button', 'Объекты наблюдения')}
                            link={'/objects'}
                        />
                    </div>
                </div>
                <div className={cn(styles.sectionRight, styles.sectionRightColumn, 'animate')}>
                    <div className={styles.statsRow}>
                        <div className={styles.statItem}>
                            <Counter
                                end={stats?.frames ?? 0}
                                className={styles.statValue}
                            />
                            <span className={styles.statLabel}>
                                {t('components.pages.index.main-sections.frames', 'Кадров')}
                            </span>
                        </div>
                        <div className={styles.statItem}>
                            <Counter
                                end={Math.round((stats?.exposure ?? 0) / 3600)}
                                className={styles.statValue}
                            />
                            <span className={styles.statLabel}>
                                {t('components.pages.index.main-sections.exposure', 'Часов выдержки')}
                            </span>
                        </div>
                        <div className={styles.statItem}>
                            <Counter
                                end={stats?.objects ?? 0}
                                className={styles.statValue}
                            />
                            <span className={styles.statLabel}>
                                {t('components.pages.index.main-sections.object-count', 'Объектов')}
                            </span>
                        </div>
                    </div>
                    {photos && photos.length > 0 && (
                        <div className={styles.photoRow}>
                            {photos.map((photo) => (
                                <Link
                                    key={photo.id}
                                    href={`/photos/${photo.id}`}
                                    title={createPhotoTitle(photo, t)}
                                    className={styles.photoThumb}
                                >
                                    <Image
                                        src={createMediumPhotoUrl(photo)}
                                        alt={createPhotoTitle(photo, t)}
                                        fill={true}
                                        style={{ objectFit: 'cover' }}
                                        sizes={'120px'}
                                    />
                                </Link>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </section>
    )
}
