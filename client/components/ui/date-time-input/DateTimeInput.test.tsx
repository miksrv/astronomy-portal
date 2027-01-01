import { fireEvent, render, screen } from '@testing-library/react'

import { DateTimeInput } from './DateTimeInput'

describe('DateTimeInput', () => {
    it('empties an optional value', () => {
        const onChange = jest.fn()
        render(
            <DateTimeInput
                mode={'date'}
                testId={'day'}
                value={'1990-05-01'}
                clearable={true}
                onChange={onChange}
            />
        )

        fireEvent.click(screen.getByTestId('day-trigger'))
        fireEvent.click(screen.getByRole('button', { name: 'Очистить' }))

        expect(onChange).toHaveBeenCalledWith('')
    })

    it('offers nothing to clear while it is empty or required', () => {
        render(
            <DateTimeInput
                mode={'date'}
                testId={'day'}
                clearable={true}
            />
        )

        fireEvent.click(screen.getByTestId('day-trigger'))

        expect(screen.queryByRole('button', { name: 'Очистить' })).toBeNull()
    })
})
