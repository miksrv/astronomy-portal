import React, { useMemo } from 'react'
import type {
    DefaultLabelFormatterCallbackParams,
    EChartsOption,
    LineSeriesOption,
    TooltipComponentFormatterCallbackParams,
    YAXisComponentOption
} from 'echarts'
import type { EChartsReactProps } from 'echarts-for-react'

import dynamic from 'next/dynamic'
import { useTranslation } from 'next-i18next/pages'

import { ApiModel } from '@/api'
import {
    CHART_AXIS_POINTER_STYLE,
    CHART_COLORS,
    CHART_TOOLTIP_STYLE,
    getBaseChartConfig,
    WEATHER_SERIES_COLORS
} from '@/utils/charts'
import { getSensorColor } from '@/utils/colors'
import { formatDateFromUnixUTC } from '@/utils/dates'
import { round } from '@/utils/helpers'

import { ChartTypes } from './types'

import styles from './styles.module.sass'

const ReactECharts = dynamic<EChartsReactProps>(() => import('echarts-for-react'), {
    ssr: false
})

interface ChartProps {
    type: ChartTypes
    data?: ApiModel.Weather[]
    height?: string | number
    dateFormat?: string
}

/** A point of the axis tooltip: ECharts adds the axis value's label, its types don't */
type AxisTooltipParam = DefaultLabelFormatterCallbackParams & { axisValueLabel?: string }

/** The second item of a `[date, value]` point, or the placeholder when there is none */
const pointValue = (value: AxisTooltipParam['value']): string => {
    const y = Array.isArray(value) ? value[1] : undefined

    return y == null ? '---' : String(y)
}

export const Chart: React.FC<ChartProps> = ({ type, data, height, dateFormat }) => {
    const { t } = useTranslation()

    const { series: baseSeries, yAxis: baseYAxisOption, ...restBaseConfig } = getBaseChartConfig()
    const baseLine = (Array.isArray(baseSeries) ? baseSeries[0] : baseSeries) as LineSeriesOption

    const baseYAxis: YAXisComponentOption = {
        ...(baseYAxisOption as YAXisComponentOption),
        nameGap: 50,
        axisTick: {
            show: true
        },
        axisLine: {
            show: true,
            lineStyle: {
                color: CHART_COLORS.border
            }
        },
        axisLabel: {
            show: true,
            formatter: '{value}%',
            color: CHART_COLORS.textSecondary,
            fontSize: 12
        },
        splitLine: {
            show: true,
            lineStyle: {
                width: 1,
                color: CHART_COLORS.border
            }
        }
    } as YAXisComponentOption

    const withLabelFormatter = (formatter: string): YAXisComponentOption =>
        ({ ...baseYAxis, axisLabel: { ...baseYAxis.axisLabel, formatter } }) as YAXisComponentOption

    const baseConfig: EChartsOption = {
        ...restBaseConfig,
        tooltip: {
            trigger: 'axis',
            // Replaces the base tooltip as a whole, so it re-applies the shared crosshair style
            axisPointer: {
                type: 'cross',
                ...CHART_AXIS_POINTER_STYLE,
                label: {
                    ...CHART_AXIS_POINTER_STYLE.label,
                    formatter: function (params) {
                        if (params?.axisDimension === 'x') {
                            return formatDateFromUnixUTC(
                                params?.value as number,
                                t(
                                    'components.pages.observatory.widget-chart.chart-label_date-format',
                                    'D MMM YYYY, HH:mm'
                                )
                            )
                        }

                        return round(Number(params?.value), 2)?.toString() ?? ''
                    }
                }
            },
            ...CHART_TOOLTIP_STYLE,
            formatter: (tooltipParams: TooltipComponentFormatterCallbackParams) => {
                // The axis trigger hands over every series at the hovered date
                const params = (Array.isArray(tooltipParams) ? tooltipParams : [tooltipParams]) as AxisTooltipParam[]

                // An array of strings that will be concatenated and returned as the contents of the tooltip
                const tooltipContent: string[] = []

                // The header: the date of the x axis
                if (params.length > 0) {
                    const header = `<div class="${styles.chartTooltipTitle}">${params[0]?.axisValueLabel ?? ''}</div>`
                    tooltipContent.push(header)
                }

                // One row per series: its colour, name and value
                params.forEach((item) => {
                    const color = typeof item.color === 'string' ? item.color : ''
                    const colorSquare = `<span class="${styles.icon}" style="background-color: ${color};"></span>`
                    const seriesValue = `<span class="${styles.value}">${pointValue(item.value)}</span>`
                    const seriesName = `<span class="${styles.label}">${item.seriesName ?? ''}${seriesValue}</span>`

                    const row = `<div class="${styles.chartTooltipItem}">${colorSquare} ${seriesName}</div>`
                    tooltipContent.push(row)
                })

                // Return the merged contents of the tooltip
                return tooltipContent.join('')
            }
        },
        xAxis: {
            type: 'time',
            axisLabel: {
                show: true,
                hideOverlap: true,
                color: CHART_COLORS.textSecondary,
                fontSize: 12,
                formatter: (value: number) =>
                    formatDateFromUnixUTC(
                        value,
                        dateFormat ?? t('components.pages.observatory.widget-chart.only-hour_date-format', 'HH:mm')
                    )
            },
            axisTick: {
                show: true
            },
            axisLine: {
                show: true,
                lineStyle: {
                    color: CHART_COLORS.border
                }
            },
            splitLine: {
                show: true,
                lineStyle: {
                    width: 1,
                    color: CHART_COLORS.border
                }
            }
        },
        yAxis: baseYAxis
    }

    const getSeriesColor = (source: keyof ApiModel.Weather): string[] =>
        WEATHER_SERIES_COLORS[source] ?? getSensorColor(source)

    const getChartLineConfig = (
        source: keyof ApiModel.Weather,
        name?: string,
        axis?: number,
        area?: boolean
    ): LineSeriesOption => ({
        ...baseLine,
        // `[date, value]` points; a gap in the readings stays undefined, `connectNulls` joins the line over it
        data: data?.map(({ date, [source]: sensorData }) => [date, sensorData]) as LineSeriesOption['data'],
        name: name ?? '',
        yAxisIndex: axis ?? 0,
        lineStyle: {
            color: getSeriesColor(source)[0],
            width: 1.5
        },
        itemStyle: {
            color: getSeriesColor(source)[0]
        },
        areaStyle: area
            ? {
                  color: getSeriesColor(source)[1]
              }
            : undefined
    })

    const config: EChartsOption = useMemo(() => {
        switch (type) {
            default:
            case 'temperature':
                return {
                    ...baseConfig,
                    yAxis: [withLabelFormatter('{value}°C')],
                    series: [
                        getChartLineConfig(
                            'temperature',
                            t('components.pages.observatory.widget-chart.temperature', 'Температура')
                        ),
                        getChartLineConfig(
                            'feelsLike',
                            t('components.pages.observatory.widget-chart.feels-like', 'Ощущается как')
                        ),
                        getChartLineConfig(
                            'dewPoint',
                            t('components.pages.observatory.widget-chart.dew-point', 'Точка росы')
                        )
                    ]
                }

            case 'clouds':
                return {
                    ...baseConfig,
                    yAxis: [
                        withLabelFormatter('{value}%'),
                        withLabelFormatter(
                            `{value}${t('components.pages.observatory.widget-chart.meters-per-second', 'м/с')}`
                        )
                    ],
                    series: [
                        getChartLineConfig(
                            'clouds',
                            t('components.pages.observatory.widget-chart.clouds', 'Облачность'),
                            0,
                            true
                        ),
                        getChartLineConfig(
                            'windSpeed',
                            t('components.pages.observatory.widget-chart.wind-speed', 'Скорость ветра'),
                            1
                        )
                    ]
                }
        }
    }, [type, data])

    return (
        <ReactECharts
            option={config}
            style={{ height: height ?? '260px', width: '100%' }}
        />
    )
}
