import { TFunction } from 'i18next'
import { z } from 'zod'

// The rules of Mailings::create() and PushNotifications::create()

const audience = z.string()

export const createMailingSchema = (t: TFunction) =>
    z.object({
        audience,
        subject: z
            .string()
            .trim()
            .min(1, t('components.pages.mailing.campaign-form.subject-required', 'Введите тему письма'))
            .max(
                255,
                t('components.pages.mailing.campaign-form.too-long', 'Не длиннее {{max}} символов', { max: 255 })
            ),
        content: z
            .string()
            .trim()
            .min(1, t('components.pages.mailing.campaign-form.content-required', 'Введите текст письма'))
    })

export type MailingFormValues = z.infer<ReturnType<typeof createMailingSchema>>

export const createPushSchema = (t: TFunction) =>
    z.object({
        audience,
        title: z
            .string()
            .trim()
            .min(1, t('components.pages.mailing.campaign-form.title-required', 'Введите заголовок уведомления'))
            .max(
                255,
                t('components.pages.mailing.campaign-form.too-long', 'Не длиннее {{max}} символов', { max: 255 })
            ),
        body: z
            .string()
            .trim()
            .min(1, t('components.pages.mailing.campaign-form.body-required', 'Введите текст уведомления')),
        url: z.union([
            z.literal(''),
            z
                .string()
                .trim()
                .pipe(
                    z.url({
                        protocol: /^https?$/,
                        error: t(
                            'components.pages.mailing.campaign-form.url-invalid',
                            'Введите ссылку целиком, с https://'
                        )
                    })
                )
        ])
    })

export type PushFormValues = z.infer<ReturnType<typeof createPushSchema>>
