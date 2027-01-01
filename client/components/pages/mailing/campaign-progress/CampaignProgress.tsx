import React from 'react'
import { cn } from 'simple-react-ui-kit'

import styles from './styles.module.sass'

interface CampaignProgressProps {
    totalCount: number
    sentCount: number
    errorCount: number
    /** Each channel (emails, push) names its counts itself */
    labels: {
        total: string
        sent: string
        errors: string
        remaining: string
    }
}

/** How far a campaign has got: a bar of sent and failed messages over the four counts */
export const CampaignProgress: React.FC<CampaignProgressProps> = ({ totalCount, sentCount, errorCount, labels }) => {
    if (totalCount <= 0) {
        return null
    }

    const counts = [
        { className: styles.total, label: labels.total, value: totalCount },
        { className: styles.sent, label: labels.sent, value: sentCount },
        { className: styles.errors, label: labels.errors, value: errorCount },
        { className: styles.remaining, label: labels.remaining, value: totalCount - sentCount - errorCount }
    ]

    return (
        <>
            <div
                className={styles.progressBar}
                role={'progressbar'}
                aria-label={labels.sent}
                aria-valuenow={sentCount}
                aria-valuemax={totalCount}
            >
                <div
                    className={styles.progressSent}
                    style={{ width: `${(sentCount / totalCount) * 100}%` }}
                />
                <div
                    className={styles.progressErrors}
                    style={{ width: `${(errorCount / totalCount) * 100}%` }}
                />
            </div>

            <div className={styles.statsGrid}>
                {counts.map(({ className, label, value }) => (
                    <div
                        key={label}
                        className={styles.statCard}
                    >
                        <span className={cn(styles.statValue, className)}>{value}</span>
                        <span className={styles.statLabel}>{label}</span>
                    </div>
                ))}
            </div>
        </>
    )
}
