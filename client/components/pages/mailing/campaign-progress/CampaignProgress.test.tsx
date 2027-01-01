import { render, screen } from '@testing-library/react'

import { CampaignProgress } from './CampaignProgress'

const labels = { errors: 'Ошибок', remaining: 'Осталось', sent: 'Отправлено', total: 'Всего' }

describe('CampaignProgress', () => {
    it('shows the counts and how many messages are left', () => {
        render(
            <CampaignProgress
                totalCount={10}
                sentCount={6}
                errorCount={1}
                labels={labels}
            />
        )

        expect(screen.getByText('Осталось').parentElement).toHaveTextContent('3')
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '6')
    })

    it('shows nothing for a draft with no recipients yet', () => {
        const { container } = render(
            <CampaignProgress
                totalCount={0}
                sentCount={0}
                errorCount={0}
                labels={labels}
            />
        )

        expect(container).toBeEmptyDOMElement()
    })
})
