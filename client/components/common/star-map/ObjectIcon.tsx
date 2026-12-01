import React from 'react'
import { Icon } from 'simple-react-ui-kit'

import { MoonPhaseIcon } from '@/components/common/moon-phase-icon'
import {
    ClusterIcon,
    ConstellationLinesIcon,
    DeepSkyIcon,
    GlobularIcon,
    NebulaIcon,
    PlanetaryNebulaIcon,
    PlanetDiscIcon,
    PlanetIcon,
    RadiantIcon,
    StarIcon
} from '@/components/icons'

import { DEEP_SKY_ICON_COLORS, OBJECT_ICON_COLORS, PLANET_ICON_COLORS } from './constants'
import { SearchItemKind } from './searchIndex'

import styles from './styles.module.sass'

/** Glyph of a deep-sky object by its catalog type code; anything else is drawn as a galaxy */
const DEEP_SKY_GLYPHS: Record<string, React.FC<React.SVGProps<SVGSVGElement>>> = {
    oc: ClusterIcon,
    gc: GlobularIcon,
    pn: PlanetaryNebulaIcon,
    snr: NebulaIcon,
    bn: NebulaIcon,
    en: NebulaIcon,
    rn: NebulaIcon,
    sfr: NebulaIcon
}

interface ObjectIconProps {
    kind: SearchItemKind
    /** Sun, Moon and planets: the astronomy-engine body name, which picks the planet's colour */
    body?: string
    /** Deep-sky objects: the catalog's type code ('oc', 'gc', 's', 'pn'…) */
    dsoType?: string
    /** The Moon is drawn in the phase it has at this moment; today's when not given */
    date?: Date
}

/**
 * The icon of a sky object in a round tinted badge — the one icon of the search results, the
 * "tonight" list and the info panel: the Moon in its phase, a planet in its own colour (rings for Saturn only), a
 * deep-sky object by what it is — a cluster, a nebula, a galaxy — and a meteor shower as
 * streaks out of its radiant; a constellation is its lines, a portal photo a picture. Decorative: the kind is spelled out in words next to it.
 */
export const ObjectIcon: React.FC<ObjectIconProps> = ({ kind, body, dsoType, date }) => {
    let color: string | undefined
    let glyph: React.ReactNode

    if (kind === 'moon') {
        glyph = <MoonPhaseIcon date={date ?? new Date()} />
    } else if (kind === 'sun') {
        color = OBJECT_ICON_COLORS.sun
        glyph = <Icon name={'Sun'} />
    } else if (kind === 'planet') {
        color = PLANET_ICON_COLORS[body ?? '']
        glyph = body === 'Saturn' ? <PlanetIcon /> : <PlanetDiscIcon />
    } else if (kind === 'radiant') {
        color = OBJECT_ICON_COLORS.radiant
        glyph = <RadiantIcon />
    } else if (kind === 'star') {
        color = OBJECT_ICON_COLORS.star
        glyph = <StarIcon />
    } else if (kind === 'constellation') {
        color = OBJECT_ICON_COLORS.constellation
        glyph = <ConstellationLinesIcon />
    } else if (kind === 'portal') {
        color = OBJECT_ICON_COLORS.portal
        glyph = <Icon name={'Photo'} />
    } else {
        const Glyph = DEEP_SKY_GLYPHS[dsoType ?? ''] ?? DeepSkyIcon

        color = DEEP_SKY_ICON_COLORS[dsoType ?? ''] ?? OBJECT_ICON_COLORS.galaxy
        glyph = <Glyph />
    }

    return (
        <span
            className={styles.objectIcon}
            aria-hidden={'true'}
            style={color ? { color } : undefined}
        >
            {glyph}
        </span>
    )
}
