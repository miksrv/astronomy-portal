import React, { useMemo } from 'react'
import { cn } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { ObjectInfoData } from './objectInfo'
import { formatPlaceClock } from './statusChip'
import { ResolvedTimeZone } from './timezone'
import {
    BASELINE,
    buildVisibilityChart,
    CHART_AXIS_HEIGHT,
    CHART_HEIGHT,
    CHART_WIDTH,
    toX,
    toY,
    VisibilityChartData
} from './visibilityChart'

import styles from './styles.module.sass'

interface StarMapVisibilityChartProps {
    info: ObjectInfoData
    /** Observer position [lat, lon] in degrees */
    geopos: [number, number]
    /** The moment the panel was opened for */
    date: Date
    timeZone: ResolvedTimeZone | null
    /** Handed the computed chart, so the panel's rows (best time, the Moon) use the same numbers */
    children?: (chart: VisibilityChartData) => React.ReactNode
}

const PHASE_CLASS = {
    day: styles.chartDay,
    twilight: styles.chartTwilight,
    night: styles.chartNight
}

/** `HH` for a whole hour, `HH:mm` in a half-hour timezone */
const formatTick = (time: Date, timeZone: ResolvedTimeZone | null): string => {
    const clock = formatPlaceClock(time, timeZone)

    return clock.endsWith(':00') ? clock.slice(0, 2) : clock
}

/**
 * The object's altitude through the day the map shows, noon to noon: night shaded, the
 * selected moment as a line, the best moment as a dot. A sketch for the info panel —
 * 220 px wide, no axes beyond a few hour marks.
 */
const StarMapVisibilityChart: React.FC<StarMapVisibilityChartProps> = ({ info, geopos, date, timeZone, children }) => {
    const { t } = useTranslation()

    const [lat, lon] = geopos

    const chart = useMemo(
        () => buildVisibilityChart(info, [lat, lon], date),
        // `info` is a fresh object per click and carries everything the chart reads
        [info, lat, lon, date]
    )

    const bestLabel = chart.best
        ? t(
              'components.common.star-map.info.chart-best',
              'Высота {{name}} за сутки: выше всего в темноте в {{time}}, {{altitude}}°',
              {
                  name: info.name,
                  time: formatPlaceClock(chart.best.time, timeZone),
                  altitude: Math.round(chart.best.altitude)
              }
          )
        : t(
              'components.common.star-map.info.chart-low',
              'Высота {{name}} за сутки: в темноте над горизонтом не видно',
              {
                  name: info.name
              }
          )

    return (
        <>
            <svg
                className={styles.infoChart}
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                role={'img'}
                aria-label={bestLabel}
            >
                {chart.phases.map((span) => (
                    <rect
                        key={`${span.phase}_${span.from}`}
                        className={PHASE_CLASS[span.phase]}
                        x={toX(span.from)}
                        y={0}
                        width={Math.max(0, toX(span.to) - toX(span.from))}
                        height={BASELINE}
                    />
                ))}

                <polygon
                    className={styles.chartArea}
                    points={`0,${BASELINE} ${chart.points} ${CHART_WIDTH},${BASELINE}`}
                />
                <polyline
                    className={styles.chartCurve}
                    points={chart.points}
                />
                <line
                    className={styles.chartHorizon}
                    x1={0}
                    x2={CHART_WIDTH}
                    y1={BASELINE}
                    y2={BASELINE}
                />

                <line
                    className={styles.chartMoment}
                    x1={toX(chart.momentPosition)}
                    x2={toX(chart.momentPosition)}
                    y1={0}
                    y2={BASELINE}
                />

                {chart.best && (
                    <circle
                        className={styles.chartBest}
                        cx={toX(chart.best.position)}
                        cy={toY(chart.best.altitude)}
                        r={3}
                    />
                )}

                {chart.ticks.map((tick) => (
                    <text
                        key={tick.time.getTime()}
                        className={cn(styles.chartTick)}
                        x={toX(tick.position)}
                        y={BASELINE + CHART_AXIS_HEIGHT - 2}
                        textAnchor={'middle'}
                    >
                        {formatTick(tick.time, timeZone)}
                    </text>
                ))}
            </svg>

            {children?.(chart)}
        </>
    )
}

export default StarMapVisibilityChart
