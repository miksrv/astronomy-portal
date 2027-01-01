import { Provider } from 'react-redux'

import { combineReducers, configureStore } from '@reduxjs/toolkit'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { API } from '@/api'
import applicationSlice from '@/api/applicationSlice'
import authSlice from '@/api/authSlice'

import { EventReviews } from './EventReviews'

import 'whatwg-fetch'

// The real store and RTK Query, only the network is stubbed: a deleted review of an earlier page
// must leave the accumulated list, though the refetch brings only the last page
const rootReducer = combineReducers({
    application: applicationSlice,
    auth: authSlice,
    [API.reducerPath]: API.reducer
})

const user = { email: '', id: 'u1', name: 'Автор' }

const originalFetch = global.fetch
const originalObserver = global.IntersectionObserver

let reviews: Array<{ id: string; content: string }>
let scrollToEnd: () => void

beforeEach(() => {
    reviews = Array.from({ length: 25 }, (_, index) => ({ content: `Отзыв номер ${index}.`, id: `r${index}` }))

    global.fetch = jest.fn().mockImplementation((request: Request) => {
        const url = new URL(request.url, 'http://localhost')

        if (request.method === 'DELETE') {
            reviews = reviews.filter(({ id }) => !url.pathname.endsWith(`/${id}`))

            return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
        }

        const offset = Number(url.searchParams.get('offset') ?? 0)
        const limit = Number(url.searchParams.get('limit') ?? 10)

        return Promise.resolve(
            new Response(
                JSON.stringify({
                    canReview: false,
                    hasReviewed: true,
                    items: reviews.slice(offset, offset + limit).map((review) => ({
                        ...review,
                        author: { id: 'u1', name: 'Автор' },
                        createdAt: '2026-08-12 17:00:00'
                    })),
                    total: reviews.length
                }),
                { headers: { 'Content-Type': 'application/json' }, status: 200 }
            )
        )
    })

    global.IntersectionObserver = jest.fn((callback: (entries: Array<{ isIntersecting: boolean }>) => void) => {
        scrollToEnd = () => callback([{ isIntersecting: true }])

        return { disconnect: jest.fn(), observe: jest.fn() }
    }) as unknown as typeof IntersectionObserver
})

afterEach(() => {
    global.fetch = originalFetch
    global.IntersectionObserver = originalObserver
})

it('removes a deleted review of an earlier page and keeps every other one', async () => {
    const store = configureStore({
        middleware: (getDefault) => getDefault().concat(API.middleware),
        preloadedState: { auth: { isAuth: true, user } } as Partial<ReturnType<typeof rootReducer>>,
        reducer: rootReducer
    })

    render(
        <Provider store={store}>
            <EventReviews eventId={'e1'} />
        </Provider>
    )

    await screen.findByText('Отзыв номер 9.')
    act(() => scrollToEnd())
    await screen.findByText('Отзыв номер 19.')

    fireEvent.click(screen.getAllByRole('button', { name: 'Удалить' })[3]!)

    await waitFor(() => expect(screen.queryByText('Отзыв номер 3.')).toBeNull())
    await screen.findByText('Отзыв номер 20.')

    const shown = screen.getAllByText(/^Отзыв номер \d+\.$/).map(({ textContent }) => textContent)

    expect(shown).toStrictEqual(reviews.slice(0, 20).map(({ content }) => content))
})
