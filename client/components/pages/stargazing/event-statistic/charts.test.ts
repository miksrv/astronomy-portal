import { getBarConfig, getPieConfig, getTimelineConfig } from './charts'

describe('event statistic charts', () => {
    it('gives every pie slice its own colour', () => {
        const config = getPieConfig([{ color: '#fff', name: 'Мужчины', value: 3 }])

        expect(config.series).toStrictEqual([
            expect.objectContaining({ data: [{ itemStyle: { color: '#fff' }, name: 'Мужчины', value: 3 }] })
        ])
    })

    it('puts the values over their categories', () => {
        const config = getBarConfig(['18–25', '26–35'], [2, 5], '#000')

        expect(config.xAxis).toMatchObject({ data: ['18–25', '26–35'] })
        expect(config.series).toStrictEqual([expect.objectContaining({ data: [2, 5] })])
    })

    it('lists only the statuses of the hour in the tooltip, with their total', () => {
        const hour = new Date(2026, 7, 12, 22).getTime()
        const config = getTimelineConfig({
            formatTotal: (count) => `Всего: ${count}`,
            hours: [hour],
            locale: 'ru',
            series: [
                { color: '#0f0', name: 'Подтверждена', values: [2] },
                { color: '#f00', name: 'Отменена', values: [0] }
            ]
        })

        const { formatter } = config.tooltip as unknown as { formatter: (params: unknown) => string }

        expect(
            formatter([
                { marker: '•', seriesName: 'Подтверждена', value: [hour, 2] },
                { marker: '•', seriesName: 'Отменена', value: [hour, 0] }
            ])
        ).toBe('12 авг., 22:00<br/>• Подтверждена: 2<br/>Всего: 2')
    })
})
