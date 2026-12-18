import { HOST_IMG } from '@/utils/constants'

/** The address of a user's avatar, stored under the user's id; none without one */
export const getUserAvatarUrl = (user?: { id?: string | number; avatar?: string | null } | null): string | undefined =>
    user?.id !== undefined && user.avatar ? `${HOST_IMG}/users/${user.id}/${user.avatar}` : undefined
