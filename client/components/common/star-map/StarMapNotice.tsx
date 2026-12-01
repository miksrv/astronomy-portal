import React from 'react'
import { Button, Container } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import styles from './styles.module.sass'

interface StarMapNoticeProps {
    /** The message; nothing is rendered without one */
    text?: string | null
    onDismiss: () => void
}

/** A one-line in-map message with an "OK" (the same card as the geolocation nudge): why something the visitor asked for did not happen */
const StarMapNotice: React.FC<StarMapNoticeProps> = ({ text, onDismiss }) => {
    const { t } = useTranslation()

    if (!text) {
        return null
    }

    return (
        <Container
            className={styles.geoNudge}
            role={'status'}
        >
            <span className={styles.geoNudgeText}>{text}</span>
            <Button
                size={'small'}
                mode={'secondary'}
                onClick={onDismiss}
            >
                {t('components.common.star-map.geo-nudge.ok', 'Ок')}
            </Button>
        </Container>
    )
}

export default StarMapNotice
