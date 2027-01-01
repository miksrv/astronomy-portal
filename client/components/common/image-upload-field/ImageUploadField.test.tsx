import { render, screen } from '@testing-library/react'

import { ImageUploadField } from './ImageUploadField'

describe('ImageUploadField', () => {
    const props = { hint: 'JPEG, до 10 МБ', id: 'cover', label: 'Обложка', onChange: jest.fn() }

    it('shows the hint while there is no error', () => {
        render(<ImageUploadField {...props} />)

        expect(screen.getByText('JPEG, до 10 МБ')).toBeInTheDocument()
        expect(screen.getByLabelText('Обложка')).toHaveAttribute('aria-invalid', 'false')
    })

    it('shows why the file is not accepted and ties the text to the input', () => {
        render(
            <ImageUploadField
                {...props}
                error={'Файл слишком большой'}
            />
        )

        expect(screen.queryByText('JPEG, до 10 МБ')).toBeNull()
        expect(screen.getByLabelText('Обложка')).toHaveAccessibleDescription('Файл слишком большой')
    })
})
