import type { EChartsOption, LineSeriesOption, YAXisComponentOption } from 'echarts'

import { render } from '@testing-library/react'

import { Chart } from './Chart'

let lastOption: EChartsOption | undefined

// The chart itself is client-only: keep the option it would draw
jest.mock('next/dynamic', () => () => {
    const ReactECharts = ({ option }: { option: EChartsOption }) => {
        lastOption = option
        return null
    }
    return ReactECharts
})

const data = [
    { date: '2026-12-01 10:00:00', temperature: -5, feelsLike: -9, dewPoint: -7, clouds: 40, windSpeed: 3 },
    { date: '2026-12-01 11:00:00', temperature: -4, feelsLike: undefined, dewPoint: -6, clouds: 60, windSpeed: 4 }
]

type TooltipFormatter = (params: unknown) => string

describe('Chart', () => {
    it('renders the tooltip of every series at the hovered date', () => {
        render(
            <Chart
                type={'temperature'}
                data={data}
            />
        )

        const formatter = (lastOption?.tooltip as { formatter: TooltipFormatter }).formatter

        expect(
            formatter([
                { axisValueLabel: '1 дек', color: '#f00', seriesName: 'Температура', value: ['x', -5] },
                { color: '#0f0', seriesName: 'Ощущается как', value: ['x', undefined] }
            ])
        ).toBe(
            '<div class="chartTooltipTitle">1 дек</div>' +
                '<div class="chartTooltipItem"><span class="icon" style="background-color: #f00;"></span> ' +
                '<span class="label">Температура<span class="value">-5</span></span></div>' +
                '<div class="chartTooltipItem"><span class="icon" style="background-color: #0f0;"></span> ' +
                '<span class="label">Ощущается как<span class="value">---</span></span></div>'
        )
    })

    it('draws the temperature lines on a °C axis', () => {
        render(
            <Chart
                type={'temperature'}
                data={data}
            />
        )

        const yAxis = lastOption?.yAxis as YAXisComponentOption[]
        const series = lastOption?.series as LineSeriesOption[]

        expect(yAxis).toHaveLength(1)
        expect(yAxis[0]).toMatchObject({ type: 'value', nameGap: 50, axisLabel: { formatter: '{value}°C' } })
        expect(series.map(({ name }) => name)).toStrictEqual(['Температура', 'Ощущается как', 'Точка росы'])
        expect(series[0]).toMatchObject({ type: 'line', showSymbol: false, connectNulls: true, yAxisIndex: 0 })
        expect(series[1]?.data).toStrictEqual([
            ['2026-12-01 10:00:00', -9],
            ['2026-12-01 11:00:00', undefined]
        ])
    })

    it('draws clouds on a % axis and the wind on a second, m/s one', () => {
        render(
            <Chart
                type={'clouds'}
                data={data}
            />
        )

        const yAxis = lastOption?.yAxis as YAXisComponentOption[]
        const series = lastOption?.series as LineSeriesOption[]

        expect(yAxis.map((axis) => (axis.axisLabel as { formatter: string }).formatter)).toStrictEqual([
            '{value}%',
            '{value}м/с'
        ])
        expect(series[0]).toMatchObject({ name: 'Облачность', yAxisIndex: 0 })
        expect(series[0]?.areaStyle).toBeDefined()
        expect(series[1]).toMatchObject({ name: 'Скорость ветра', yAxisIndex: 1, areaStyle: undefined })
    })
})
