import { EChartsOption } from 'echarts'

import { CHART_COLORS, getBaseChartConfig } from '@/utils/charts'
import { formatDate } from '@/utils/dates'

const LEGEND: EChartsOption['legend'] = {
    type: 'plain',
    orient: 'horizontal',
    left: 5,
    bottom: 0,
    itemWidth: 14,
    itemHeight: 14,
    textStyle: { color: CHART_COLORS.textPrimary, fontSize: '12px' }
}

const TOOLTIP_STYLE = {
    backgroundColor: CHART_COLORS.background,
    borderColor: CHART_COLORS.border,
    textStyle: { color: CHART_COLORS.textPrimary, fontSize: 12 }
}

const AXIS_LABEL = { show: true, color: CHART_COLORS.textSecondary, fontSize: '11px' }
const AXIS_LINE = { show: true, lineStyle: { color: CHART_COLORS.border } }
const SPLIT_LINE = { show: true, lineStyle: { width: 1, color: CHART_COLORS.border } }

/** People are counted whole: no fractional ticks on the axis */
const COUNT_AXIS: EChartsOption['yAxis'] = {
    type: 'value',
    minInterval: 1,
    axisTick: { show: true },
    axisLine: AXIS_LINE,
    axisLabel: AXIS_LABEL,
    splitLine: SPLIT_LINE
}

interface PieSlice {
    name: string
    value: number
    color: string
}

export const getPieConfig = (slices: PieSlice[]): EChartsOption => ({
    backgroundColor: CHART_COLORS.background,
    legend: LEGEND,
    tooltip: { trigger: 'item', ...TOOLTIP_STYLE },
    series: [
        {
            type: 'pie',
            radius: ['40%', '70%'],
            center: ['50%', '45%'],
            data: slices.map(({ name, value, color }) => ({ name, value, itemStyle: { color } })),
            label: { show: false },
            emphasis: { label: { show: true, fontSize: 13, fontWeight: 'bold' } }
        }
    ]
})

export const getBarConfig = (categories: string[], values: number[], color: string): EChartsOption => ({
    backgroundColor: CHART_COLORS.background,
    grid: { left: 10, right: 10, top: 15, bottom: 25, containLabel: true },
    tooltip: { trigger: 'axis', ...TOOLTIP_STYLE },
    xAxis: {
        type: 'category',
        data: categories,
        axisLabel: AXIS_LABEL,
        axisLine: AXIS_LINE,
        axisTick: { show: true }
    },
    yAxis: COUNT_AXIS,
    series: [{ type: 'bar', data: values, itemStyle: { color } }]
})

interface TimelineOptions {
    /** Start of each hour with registrations, a timestamp */
    hours: number[]
    /** A count per hour, in the order of `hours` */
    series: Array<{ name: string; color: string; values: number[] }>
    locale: string
    formatTotal: (count: number) => string
}

/** Registrations per hour, stacked by status, over a real time axis */
export const getTimelineConfig = ({ hours, series, locale, formatTotal }: TimelineOptions): EChartsOption => ({
    ...getBaseChartConfig(),
    legend: LEGEND,
    xAxis: {
        type: 'time',
        axisLabel: { ...AXIS_LABEL, hideOverlap: true },
        axisTick: { show: true },
        axisLine: AXIS_LINE,
        splitLine: SPLIT_LINE
    },
    yAxis: COUNT_AXIS,
    tooltip: {
        trigger: 'axis',
        ...TOOLTIP_STYLE,
        formatter: (params) => {
            const points = (Array.isArray(params) ? params : [params]).map(({ marker, seriesName, value }) => {
                const [timestamp, count] = value as [number, number]

                return { count: count ?? 0, marker: String(marker), seriesName, timestamp }
            })

            const rows = points
                .filter(({ count }) => count > 0)
                .map(({ count, marker, seriesName }) => `${marker} ${seriesName}: ${count}`)

            return [
                formatDate(new Date(points[0]?.timestamp ?? 0), 'D MMM, HH:00', locale),
                ...rows,
                formatTotal(points.reduce((sum, { count }) => sum + count, 0))
            ].join('<br/>')
        }
    },
    series: series.map(({ name, color, values }) => ({
        name,
        type: 'bar',
        stack: 'registrations',
        barWidth: 18,
        itemStyle: { color },
        data: hours.map((hour, index) => [hour, values[index] ?? 0])
    }))
})
