import { TFunction } from 'i18next'
import { z } from 'zod'

import { ApiModel } from '@/api'

// The rules of Roles::create()
export const createRoleSchema = (t: TFunction) =>
    z.object({
        name: z
            .string()
            .trim()
            .min(2, t('pages.roles.name-length', 'Название — от 2 до 50 символов'))
            .max(50, t('pages.roles.name-length', 'Название — от 2 до 50 символов')),
        permissions: z.array(z.enum(ApiModel.Permission))
    })

export type RoleFormValues = z.infer<ReturnType<typeof createRoleSchema>>
