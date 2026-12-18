import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { EventForm } from './EventForm'

jest.mock('@/api')
jest.mock('@/api/constants', () => ({ hosts: { stargazing: '' } }))

// react-markdown is ESM-only; the editor has its own tests
jest.mock('@/components/common/markdown-editor', () => ({
    MarkdownEditor: ({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) => (
        <textarea
            name={name}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    )
}))

// Drives one DateTimeInput instance (identified by its `testId`) through the
// mocked Calendar + hour/minute Selects — the calendar must be set first,
// since the real component only commits an hour/minute change once a date
// already exists (see DateTimeInput.tsx).
const setDateTime = (testId: string, date: string, hour: string, minute: string) => {
    const calendarInput = within(screen.getByTestId(`${testId}-calendar`)).getByLabelText('calendar')
    fireEvent.change(calendarInput, { target: { value: date } })

    const hourSelect = within(screen.getByTestId(`${testId}-hour`)).getByRole('combobox')
    fireEvent.change(hourSelect, { target: { value: hour } })

    const minuteSelect = within(screen.getByTestId(`${testId}-minute`)).getByRole('combobox')
    fireEvent.change(minuteSelect, { target: { value: minute } })
}

// The fields every event needs besides its dates (the registration window is set per test)
const fillTitleAndTickets = () => {
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Астровыезд' } })
    fireEvent.change(screen.getByLabelText('Количество доступных мест'), { target: { value: '30' } })
}

describe('EventForm', () => {
    it('renders the adult ticket price field', () => {
        render(<EventForm />)
        expect(screen.getByText(/Цена билета за взрослого/)).toBeDefined()
    })

    it('submits the entered ticket price', async () => {
        const onSubmit = jest.fn()
        const { container } = render(<EventForm onSubmit={onSubmit} />)

        // number inputs order: [0] tickets count, [1] ticket price
        const numberInputs = container.querySelectorAll('input[type="number"]')
        const ticketPriceInput = numberInputs[1]

        if (!ticketPriceInput) {
            throw new Error('Ticket price input not found')
        }

        fireEvent.change(ticketPriceInput, { target: { value: '750' } })
        fillTitleAndTickets()
        setDateTime('date', '2026-08-19', '22', '00')
        setDateTime('registration-start', '2026-08-16', '12', '00')
        setDateTime('registration-end', '2026-08-19', '21', '00')

        fireEvent.click(screen.getByText('Сохранить'))

        // react-hook-form's zod resolver validates asynchronously, so the
        // submit handler resolves a tick after the click event.
        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ ticketPrice: '750' }))
        })
    })

    it('prefills the ticket price from initialData when editing an event', () => {
        const { container } = render(
            <EventForm
                initialData={{
                    id: 'event-1',
                    title: 'Test Event',
                    ticketPrice: 750
                }}
            />
        )

        const numberInputs = container.querySelectorAll('input[type="number"]')
        expect((numberInputs[1] as HTMLInputElement).value).toBe('750')
    })

    it('prefills the date picker triggers with a formatted value when editing an event', () => {
        render(
            <EventForm
                initialData={{
                    id: 'event-1',
                    title: 'Test Event',
                    // Stored/returned as UTC; Orenburg (Asia/Yekaterinburg) is UTC+5.
                    date: { date: '2026-08-15 15:00:00.000000', timezone_type: 3, timezone: 'UTC' },
                    registrationStart: { date: '2026-08-01 00:00:00.000000', timezone_type: 3, timezone: 'UTC' },
                    registrationEnd: { date: '2026-08-14 00:00:00.000000', timezone_type: 3, timezone: 'UTC' }
                }}
            />
        )

        expect(screen.getByTestId('date-trigger').textContent).toContain('15.08.2026, 20:00')
        expect(screen.getByTestId('registration-start-trigger').textContent).toContain('01.08.2026, 05:00')
        expect(screen.getByTestId('registration-end-trigger').textContent).toContain('14.08.2026, 05:00')
    })

    // Regression coverage for the 2026-08-19 incident: registrationEnd was set
    // later than the event's own date, which the booking-status UI had no
    // state for (see EventUpcoming.tsx) — caught here before it ever reaches
    // the backend's identical Events.invalidRegistrationWindow check.
    it('blocks submit and shows an error when registrationEnd is later than the event date', async () => {
        const onSubmit = jest.fn()
        render(<EventForm onSubmit={onSubmit} />)

        fillTitleAndTickets()
        setDateTime('date', '2026-08-19', '22', '00')
        setDateTime('registration-start', '2026-08-16', '12', '00')
        setDateTime('registration-end', '2026-08-20', '00', '00')

        fireEvent.click(screen.getByText('Сохранить'))

        await waitFor(() => {
            expect(screen.getByText(/закрываться не позднее даты и времени проведения/)).toBeDefined()
        })
        expect(onSubmit).not.toHaveBeenCalled()
    })

    it('blocks submit and shows an error when registrationStart is not before registrationEnd', async () => {
        const onSubmit = jest.fn()
        render(<EventForm onSubmit={onSubmit} />)

        fillTitleAndTickets()
        setDateTime('date', '2026-08-19', '22', '00')
        setDateTime('registration-start', '2026-08-19', '21', '00')
        setDateTime('registration-end', '2026-08-19', '20', '00')

        fireEvent.click(screen.getByText('Сохранить'))

        await waitFor(() => {
            expect(screen.getByText(/должна открываться раньше, чем закрываться/)).toBeDefined()
        })
        expect(onSubmit).not.toHaveBeenCalled()
    })

    it('allows submit once the registration window is fixed', async () => {
        const onSubmit = jest.fn()
        render(<EventForm onSubmit={onSubmit} />)

        fillTitleAndTickets()
        setDateTime('date', '2026-08-19', '22', '00')
        setDateTime('registration-start', '2026-08-16', '12', '00')
        setDateTime('registration-end', '2026-08-20', '00', '00')

        fireEvent.click(screen.getByText('Сохранить'))

        await waitFor(() => {
            expect(screen.getByText(/должна закрываться не позднее/)).toBeDefined()
        })
        expect(onSubmit).not.toHaveBeenCalled()

        setDateTime('registration-end', '2026-08-19', '21', '00')
        fireEvent.click(screen.getByText('Сохранить'))

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ registrationEnd: '2026-08-19T21:00' }))
        })
    })

    it('asks for the title, the start, the tickets and the registration window of a new event', async () => {
        const onSubmit = jest.fn()
        render(<EventForm onSubmit={onSubmit} />)

        fireEvent.click(screen.getByText('Сохранить'))

        await waitFor(() => {
            expect(screen.getByText('Введите заголовок')).toBeDefined()
        })
        expect(screen.getByText('Укажите дату и время начала')).toBeDefined()
        expect(screen.getByText('Целое число мест, от 1 до 4999')).toBeDefined()
        expect(onSubmit).not.toHaveBeenCalled()
    })

    // Regression coverage: a create/patch mutation's validation error must
    // surface next to the field it belongs to, not just in a generic banner
    // the admin has to cross-reference with the network tab.
    it('shows a server validation error next to the field it belongs to', () => {
        render(
            <EventForm error={{ message: 'Проверьте поля формы', errors: { title: 'Слишком длинный заголовок' } }} />
        )

        expect(screen.getByText('Слишком длинный заголовок')).toBeDefined()
    })

    // An error that belongs to no field (the server, the network, the cover upload) has nowhere
    // to show inline, so it goes above the actions
    it('shows an error with no field above the actions', () => {
        render(<EventForm error={{ message: 'Не удалось сохранить обложку' }} />)

        expect(screen.getByText('Не удалось сохранить обложку')).toBeDefined()
    })

    it('reports that the form was changed', async () => {
        const onDirtyChange = jest.fn()
        const { container } = render(<EventForm onDirtyChange={onDirtyChange} />)

        expect(onDirtyChange).toHaveBeenLastCalledWith(false)

        fireEvent.change(container.querySelector('input[name="title"]') as HTMLInputElement, {
            target: { value: 'Персеиды' }
        })

        await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true))
    })

    // Saving a new cover refetches the event before the fields are saved: a failed save after
    // that must leave the user's edits in the form, not the server's values
    it('keeps unsaved edits when the same event is refetched', async () => {
        const event = { id: 'event-1', title: 'Персеиды' }
        const { container, rerender } = render(<EventForm initialData={event} />)
        const title = () => container.querySelector('input[name="title"]') as HTMLInputElement

        await waitFor(() => expect(title().value).toBe('Персеиды'))

        fireEvent.change(title(), { target: { value: 'Геминиды' } })
        rerender(<EventForm initialData={{ ...event, coverFileName: 'cover' }} />)
        expect(title().value).toBe('Геминиды')

        rerender(<EventForm initialData={{ id: 'event-2', title: 'Леониды' }} />)
        await waitFor(() => expect(title().value).toBe('Леониды'))
    })
})
