import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import styles from './styles.module.sass'

interface StarMapNightVisionProps {
    active: boolean
}

/**
 * Red night mode: a red sheet over the whole page, multiplied into everything beneath, so
 * only the red channel is left — the light that does not undo an hour of dark adaptation.
 * It covers the site header and any dialog as well (a white dialog at night is the very
 * thing the mode is for), which is why it is a child of <body> rather than of the map: the
 * blend only reaches what shares its stacking context. It takes no pointer events.
 */
const StarMapNightVision: React.FC<StarMapNightVisionProps> = ({ active }) => {
    // The portal target only exists in the browser
    const [mounted, setMounted] = useState(false)

    useEffect(() => {
        setMounted(true)
    }, [])

    if (!active || !mounted) {
        return null
    }

    return createPortal(
        <div
            className={styles.nightVision}
            aria-hidden={'true'}
        />,
        document.body
    )
}

export default StarMapNightVision
