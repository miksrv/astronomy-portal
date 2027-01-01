import { ApiModel } from '@/api'

export type AuthServiceType = ApiModel.UserAuthType

export interface ResLogin {
    message?: string
    user?: ApiModel.User
    token?: string
    auth?: boolean
}

export interface ReqAuthService {
    service: AuthServiceType
    code?: string
    device_id?: string
    state?: string
}

export interface ResAuthService {
    session?: string
    redirect?: string
    token?: string
    auth?: boolean
    user?: ApiModel.User
}

export interface ReqUpdateProfile {
    name: string
    /** null clears the stored value, an omitted field keeps it */
    phone?: string | null
    birthday?: string | null
    sex?: 'm' | 'f' | null
}

export interface ResUpdateProfile {
    user: ApiModel.User
}

export interface ReqMagicLinkRequest {
    email: string
    returnPath?: string
}

export interface ResMagicLinkRequest {
    sent: boolean
}

export interface ReqMagicLinkVerify {
    token: string
}

export interface ResMagicLinkVerify extends ResLogin {
    isNewUser?: boolean
}

export interface ResUpcomingEvent {
    item: ApiModel.Event | null
}

export interface ResLogout {
    success: boolean
}
