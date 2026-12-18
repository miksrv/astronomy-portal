import React from 'react'

import { NextRouter, useRouter } from 'next/router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { API } from '@/api'
import MailingFormPage from '@/pages/admin/mailing/form'
import PushNotificationFormPage from '@/pages/admin/push-notifications/form'

jest.mock('@/api')

// The page's chrome is not what these tests check
jest.mock('@/components/common', () => ({
    AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    AppToolbar: () => null,
    AppFooter: () => null,
    useUnsavedChangesGuard: () => ({ dialog: null, navigate: jest.fn() })
}))

const draft = {
    id: 'm1',
    subject: 'Астровыезд в субботу',
    content: 'Ждём всех',
    status: 'draft',
    audienceType: 'all',
    audienceEventId: null
}

const createMailing = jest.fn()
const updateMailing = jest.fn()
const launchMailing = jest.fn()
const replace = jest.fn(() => Promise.resolve(true))
const push = jest.fn(() => Promise.resolve(true))

const mutation = (trigger: jest.Mock) => [trigger, { isLoading: false }]

const renderPage = (query: Record<string, string> = {}, item?: typeof draft) => {
    jest.mocked(useRouter).mockReturnValue({
        query,
        pathname: '/admin/mailing/form',
        replace,
        push
    } as unknown as NextRouter)
    ;(API.useMailingGetItemQuery as jest.Mock).mockReturnValue({ data: item, isLoading: false })

    return render(<MailingFormPage />)
}

beforeEach(() => {
    jest.clearAllMocks()
    ;(API.useMailingGetAudiencesQuery as jest.Mock).mockReturnValue({
        data: { items: [{ type: 'all', eventId: null, labelRu: 'Все', labelEn: 'Everyone', count: 10 }] },
        isLoading: false
    })
    createMailing.mockResolvedValue({ data: { ...draft } })
    updateMailing.mockResolvedValue({ data: { ...draft } })
    launchMailing.mockResolvedValue({ data: {} })
    ;(API.useMailingCreateMutation as jest.Mock).mockReturnValue(mutation(createMailing))
    ;(API.useMailingUpdateMutation as jest.Mock).mockReturnValue(mutation(updateMailing))
    ;(API.useMailingUploadImageMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))
    ;(API.useMailingTestSendMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))
    ;(API.useMailingLaunchMutation as jest.Mock).mockReturnValue(mutation(launchMailing))
})

describe('the mailing form (CampaignForm)', () => {
    it('asks for the subject and the text before saving a draft', async () => {
        renderPage()

        fireEvent.click(screen.getByText('Сохранить черновик'))

        await waitFor(() => {
            expect(screen.getByText('Введите тему письма')).toBeDefined()
        })
        expect(screen.getByText('Введите текст письма')).toBeDefined()
        expect(createMailing).not.toHaveBeenCalled()
    })

    it('creates the draft with the audience and gives it its own address', async () => {
        renderPage()

        fireEvent.change(screen.getByLabelText('Тема письма'), { target: { value: 'Тема' } })
        fireEvent.change(screen.getByLabelText('Содержимое письма'), { target: { value: 'Текст' } })
        fireEvent.click(screen.getByText('Сохранить черновик'))

        await waitFor(() => {
            expect(createMailing).toHaveBeenCalledWith({
                subject: 'Тема',
                content: 'Текст',
                audienceType: 'all',
                audienceEventId: null
            })
        })
        await waitFor(() => {
            expect(replace).toHaveBeenCalledWith({ pathname: '/admin/mailing/form', query: { id: 'm1' } }, undefined, {
                shallow: true
            })
        })
    })

    it('fills the form from the saved draft and launches it once confirmed', async () => {
        renderPage({ id: 'm1' }, draft)

        expect((screen.getByLabelText('Тема письма') as HTMLInputElement).value).toBe('Астровыезд в субботу')

        const launch = screen.getAllByText('Запустить')[0]!.closest('button') as HTMLButtonElement
        expect(launch.disabled).toBe(false)

        fireEvent.click(launch)
        fireEvent.click(screen.getAllByText('Запустить').at(-1)!.closest('button') as HTMLButtonElement)

        await waitFor(() => {
            expect(launchMailing).toHaveBeenCalledWith('m1')
        })
        expect(push).toHaveBeenCalledWith('/admin/mailing')
    })

    it('does not launch or test-send a draft with unsaved changes', () => {
        renderPage({ id: 'm1' }, draft)

        fireEvent.change(screen.getByLabelText('Тема письма'), { target: { value: 'Другая тема' } })

        const launch = screen.getAllByText('Запустить')[0]!.closest('button') as HTMLButtonElement
        const test = screen.getByText('Отправить тест').closest('button') as HTMLButtonElement

        expect(launch.disabled).toBe(true)
        expect(test.disabled).toBe(true)
    })

    it('keeps the edits when the same draft is fetched again', () => {
        const { rerender } = renderPage({ id: 'm1' }, draft)

        fireEvent.change(screen.getByLabelText('Тема письма'), { target: { value: 'Правка' } })

        ;(API.useMailingGetItemQuery as jest.Mock).mockReturnValue({ data: { ...draft }, isLoading: false })
        rerender(<MailingFormPage />)

        expect((screen.getByLabelText('Тема письма') as HTMLInputElement).value).toBe('Правка')
    })
})

describe('the push notification form (CampaignForm)', () => {
    it('clears a stored link that the editor emptied', async () => {
        const updatePush = jest.fn().mockResolvedValue({ data: {} })
        const push = { id: 'p1', title: 'Заголовок', body: 'Текст', url: 'https://example.com', status: 'draft' }

        jest.mocked(useRouter).mockReturnValue({
            query: { id: 'p1' },
            pathname: '/admin/push-notifications/form',
            replace,
            push: jest.fn()
        } as unknown as NextRouter)
        ;(API.usePushNotificationGetItemQuery as jest.Mock).mockReturnValue({ data: push, isLoading: false })
        ;(API.usePushNotificationGetAudiencesQuery as jest.Mock).mockReturnValue({
            data: { items: [] },
            isLoading: false
        })
        ;(API.usePushNotificationCreateMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))
        ;(API.usePushNotificationUpdateMutation as jest.Mock).mockReturnValue(mutation(updatePush))
        ;(API.usePushNotificationUploadIconMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))
        ;(API.usePushNotificationTestSendMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))
        ;(API.usePushNotificationLaunchMutation as jest.Mock).mockReturnValue(mutation(jest.fn()))

        render(<PushNotificationFormPage />)

        fireEvent.change(screen.getByLabelText('Ссылка при клике'), { target: { value: '' } })
        fireEvent.click(screen.getByText('Сохранить черновик'))

        await waitFor(() => {
            expect(updatePush).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', url: null }))
        })
    })
})
