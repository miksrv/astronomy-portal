import { render, screen } from '@testing-library/react'

import { FormField, FormSection } from './FormLayout'
import { numberFieldValue } from './utils'

describe('FormSection', () => {
    it('renders the heading as the legend of a fieldset', () => {
        render(<FormSection title={'Объект'} />)

        expect(screen.getByRole('group', { name: 'Объект' })).toBeDefined()
    })

    it('says that an optional group may be left empty', () => {
        render(
            <FormSection
                title={'Характеристики'}
                optional={true}
            />
        )

        expect(screen.getByText('необязательно')).toBeDefined()
    })

    it('disables every field inside', () => {
        render(
            <FormSection
                title={'Объект'}
                disabled={true}
            >
                <input aria-label={'name'} />
            </FormSection>
        )

        expect(screen.getByLabelText('name')).toBeDisabled()
    })
})

describe('FormField', () => {
    it('shows the hint under the field', () => {
        render(<FormField hint={'Как в каталоге: M_51'} />)

        expect(screen.getByText('Как в каталоге: M_51')).toBeDefined()
    })

    it('gives the place of the hint to the error of the field', () => {
        render(
            <FormField
                hint={'Как в каталоге: M_51'}
                error={{ message: 'Введите имя' }}
            />
        )

        expect(screen.queryByText('Как в каталоге: M_51')).toBeNull()
    })
})

describe('numberFieldValue', () => {
    it('shows an empty input for a field that is not filled in', () => {
        expect(numberFieldValue(NaN)).toBe('')
        expect(numberFieldValue(0)).toBe(0)
    })
})
