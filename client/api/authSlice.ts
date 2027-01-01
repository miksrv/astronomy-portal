import { deleteCookie, setCookie } from 'cookies-next'

import { createSlice, PayloadAction } from '@reduxjs/toolkit'

import { ApiModel, ApiType } from '@/api'
import * as LocalStorage from '@/utils/localstorage'

type InitialStateProps = {
    isAuth?: boolean
    token?: string
    user?: ApiModel.User
}

const getStorageToken = (): string | undefined => {
    const token = typeof window !== 'undefined' ? LocalStorage.getItem('AUTH_TOKEN') : undefined
    return token ?? ''
}

/**
 * The token cookie is read by the server render. SameSite=Lax keeps it off cross-site
 * subrequests while top-level returns (OAuth, the bank's payment page) still carry it;
 * Secure wherever the site runs on HTTPS (not on the http://localhost dev server).
 */
const TOKEN_COOKIE_OPTIONS = {
    maxAge: 15552000, // 180 days
    sameSite: 'lax' as const,
    secure: typeof window !== 'undefined' && window.location.protocol === 'https:'
}

const authSlice = createSlice({
    initialState: {
        token: getStorageToken()
    } as InitialStateProps,
    name: 'auth',
    reducers: {
        setSSRToken: (state, { payload }: PayloadAction<string | undefined>) => {
            state.token = payload || ''
        },
        login: (state, { payload }: PayloadAction<ApiType.Auth.ResLogin>) => {
            state.user = payload?.user || undefined
            state.token = payload?.token || ''
            state.isAuth = true

            if (payload?.auth && !!payload?.token) {
                LocalStorage.setItem('AUTH_TOKEN', payload.token)
                void setCookie('token', payload.token, TOKEN_COOKIE_OPTIONS)
            } else {
                LocalStorage.removeItem('AUTH_TOKEN')
                void deleteCookie('token')
            }
        },
        /** What a saved profile or a booking changed on the server: the session is not re-read for it */
        updateUser: (state, { payload }: PayloadAction<Partial<ApiModel.User>>) => {
            if (state.user) {
                state.user = { ...state.user, ...payload }
            }
        },
        logout: (state) => {
            state.token = ''
            state.user = undefined
            state.isAuth = false

            LocalStorage.removeItem('AUTH_TOKEN')
            void deleteCookie('token')
        }
    }
})

export const { login, logout, setSSRToken, updateUser } = authSlice.actions

export default authSlice.reducer
