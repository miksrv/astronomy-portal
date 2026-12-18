import { TFunction } from 'i18next'
import { z } from 'zod'

// The numbers are edited as the inputs' text: empty is "not set", anything else must parse
const isNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value))
const isInteger = (value: string) => isNumber(value) && Number.isInteger(Number(value))

// The required fields and limits are those of Events::create().
//
// All four fields are `datetime-local`-compatible values ("YYYY-MM-DDTHH:mm")
// entered and compared as raw Orenburg wall-clock strings — no timezone
// conversion needed here since lexical order matches chronological order for
// that format, and both sides of every comparison are the same "Orenburg
// local" convention the backend's parseOrenburgDateTime() applies. Mirrors
// the checks Events::create()/update() enforce server-side (see
// Events.invalidRegistrationWindow/invalidEventEndDate) so a bad date
// combination is caught immediately instead of round-tripping to a 400 (or,
// if the front-end guard is ever the only line of defense, silently saving
// something the booking-status UI can't render — see the 2026-08-19 incident
// where registrationEnd fell after the event's own date and the
// "registration closed" panel simply never appeared).

export const createEventFormSchema = (t: TFunction) => {
    const optionalText = (max: number) =>
        z
            .string()
            .max(max, t('components.pages.stargazing.event-form.too-long', 'Не длиннее {{max}} символов', { max }))
            .optional()

    return z
        .object({
            title: z
                .string()
                .trim()
                .min(1, t('components.pages.stargazing.event-form.title-required', 'Введите заголовок'))
                .max(
                    250,
                    t('components.pages.stargazing.event-form.too-long', 'Не длиннее {{max}} символов', { max: 250 })
                ),
            content: z.string().optional(),
            date: z
                .string()
                .min(1, t('components.pages.stargazing.event-form.date-required', 'Укажите дату и время начала')),
            endDate: z.string().optional(),
            tickets: z
                .string()
                .refine(
                    (value) => isInteger(value) && Number(value) > 0 && Number(value) < 5000,
                    t('components.pages.stargazing.event-form.tickets-invalid', 'Целое число мест, от 1 до 4999')
                ),
            ticketPrice: z
                .string()
                .optional()
                .refine(
                    (value) => !value || (isNumber(value) && Number(value) >= 0),
                    t('components.pages.stargazing.event-form.price-invalid', 'Цена — число, 0 или больше')
                ),
            minAge: z
                .string()
                .optional()
                .refine(
                    (value) => !value || (isInteger(value) && Number(value) >= 0),
                    t('components.pages.stargazing.event-form.min-age-invalid', 'Возраст — целое число лет')
                ),
            requiresRegistration: z.boolean().optional(),
            registrationStart: z.string().optional(),
            registrationEnd: z.string().optional(),
            latitude: z
                .string()
                .optional()
                .refine(
                    (value) => !value || (isNumber(value) && Math.abs(Number(value)) <= 90),
                    t('components.pages.stargazing.event-form.latitude-invalid', 'Широта — от -90 до 90')
                ),
            longitude: z
                .string()
                .optional()
                .refine(
                    (value) => !value || (isNumber(value) && Math.abs(Number(value)) <= 180),
                    t('components.pages.stargazing.event-form.longitude-invalid', 'Долгота — от -180 до 180')
                ),
            location: optionalText(150),
            address: optionalText(255),
            upload: z.instanceof(File).optional()
        })
        .superRefine((data, ctx) => {
            if (data.endDate && data.date && data.endDate <= data.date) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['endDate'],
                    message: t(
                        'components.pages.stargazing.event-form.end-after-start',
                        'Время окончания мероприятия должно быть позже времени начала'
                    )
                })
            }

            if (data.requiresRegistration ?? true) {
                const required = t(
                    'components.pages.stargazing.event-form.registration-required',
                    'Укажите, когда регистрация открывается и закрывается'
                )

                if (!data.registrationStart) {
                    ctx.addIssue({ code: 'custom', path: ['registrationStart'], message: required })
                }

                if (!data.registrationEnd) {
                    ctx.addIssue({ code: 'custom', path: ['registrationEnd'], message: required })
                }

                if (data.registrationStart && data.registrationEnd && data.registrationStart >= data.registrationEnd) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['registrationEnd'],
                        message: t(
                            'components.pages.stargazing.event-form.registration-order',
                            'Регистрация должна открываться раньше, чем закрываться'
                        )
                    })
                } else if (data.registrationEnd && data.date && data.registrationEnd > data.date) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['registrationEnd'],
                        message: t(
                            'components.pages.stargazing.event-form.registration-before-event',
                            'Регистрация должна закрываться не позднее даты и времени проведения мероприятия'
                        )
                    })
                }
            }
        })
}

export type EventFormValues = z.infer<ReturnType<typeof createEventFormSchema>>
