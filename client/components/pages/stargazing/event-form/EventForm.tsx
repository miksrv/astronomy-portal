import React, { useMemo, useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { Button, Checkbox, Input } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { ApiModel } from '@/api'
import { hosts } from '@/api/constants'
import { DEFAULT_EVENT_COORDINATES, EventMap } from '@/components/common/event-map'
import { FormActions, FormField, FormGrid, FormLayout, FormSection } from '@/components/common/form-layout'
import { ImageUploadField } from '@/components/common/image-upload-field'
import { MarkdownEditor } from '@/components/common/markdown-editor'
import { DateTimeInput } from '@/components/ui/date-time-input'
import useEntityForm from '@/hooks/useEntityForm'
import { toDateTimeLocalValue } from '@/utils/dates'
import { reverseGeocode } from '@/utils/geocoding'

import { DATE_FIELD_ALIASES } from './constants'
import { createEventFormSchema, EventFormValues } from './schema'
import { toCoordinate, toDatePart } from './utils'

import styles from './styles.module.sass'

interface EventFormProps {
    disabled?: boolean
    initialData?: ApiModel.Event
    /** RTK Query error from the create/patch mutation — shown inline next to the field it belongs to. */
    error?: unknown
    onSubmit?: (formData?: EventFormValues) => void
    onCancel?: () => void
    /** The form differs from what was loaded (or, for a new event, from its defaults) */
    onDirtyChange?: (dirty: boolean) => void
}

export const EventForm: React.FC<EventFormProps> = ({
    disabled,
    initialData,
    error,
    onSubmit,
    onCancel,
    onDirtyChange
}) => {
    const { t } = useTranslation()
    const [isGeocoding, setIsGeocoding] = useState(false)
    const eventFormSchema = useMemo(() => createEventFormSchema(t), [t])

    const { control, submit, getValues, setValue, formError } = useEntityForm<EventFormValues, ApiModel.Event>({
        schema: eventFormSchema,
        // A new event's defaults
        defaultValues: {
            title: '',
            date: '',
            tickets: '',
            requiresRegistration: true,
            ticketPrice: '500',
            latitude: String(DEFAULT_EVENT_COORDINATES.latitude),
            longitude: String(DEFAULT_EVENT_COORDINATES.longitude)
        },
        error,
        onDirtyChange,
        fieldAliases: DATE_FIELD_ALIASES,
        record: initialData,
        recordKey: (record) => record.id,
        toValues: (record) => ({
            title: record.title ?? '',
            content: record.content ?? '',
            date: toDateTimeLocalValue(record.date?.date) ?? '',
            endDate: toDateTimeLocalValue(record.endDate?.date),
            tickets: record.availableTickets?.toString() ?? '',
            ticketPrice: record.ticketPrice?.toString(),
            minAge: record.minAge?.toString(),
            requiresRegistration: record.requiresRegistration ?? true,
            registrationStart: toDateTimeLocalValue(record.registrationStart?.date),
            registrationEnd: toDateTimeLocalValue(record.registrationEnd?.date),
            latitude: (record.latitude ?? DEFAULT_EVENT_COORDINATES.latitude).toString(),
            longitude: (record.longitude ?? DEFAULT_EVENT_COORDINATES.longitude).toString(),
            location: record.location ?? '',
            address: record.address ?? '',
            upload: undefined
        })
    })

    // Reactive read of the whole form, for values used to drive other
    // fields' props (minDate bounds, disabled state, the map preview) rather
    // than to bind an individual input.
    const formValues = useWatch({ control })

    const handleMapChange = ({ latitude, longitude }: { latitude: number; longitude: number }) => {
        setValue('latitude', latitude.toFixed(7), { shouldDirty: true })
        setValue('longitude', longitude.toFixed(7), { shouldDirty: true })
    }

    const handleFindAddress = async () => {
        const latitude = toCoordinate(getValues('latitude'), DEFAULT_EVENT_COORDINATES.latitude)
        const longitude = toCoordinate(getValues('longitude'), DEFAULT_EVENT_COORDINATES.longitude)

        setIsGeocoding(true)

        try {
            const address = await reverseGeocode(latitude, longitude)

            if (address) {
                setValue('address', address, { shouldDirty: true })
            }
        } finally {
            setIsGeocoding(false)
        }
    }

    const requiresRegistration = formValues.requiresRegistration ?? true

    const coverSrc =
        initialData?.coverFileName && initialData?.coverFileExt
            ? `${hosts.stargazing}${initialData.id}/${initialData.coverFileName}.${initialData.coverFileExt}`
            : undefined

    const onFormSubmit = (data: EventFormValues) => {
        onSubmit?.(data)
    }

    return (
        <FormLayout onSubmit={submit(onFormSubmit)}>
            <FormSection
                title={t('components.pages.stargazing.event-form.group-event', 'Мероприятие')}
                disabled={disabled}
            >
                <FormGrid columns={1}>
                    <Controller
                        name={'title'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <Input
                                {...field}
                                required={true}
                                disabled={disabled}
                                type={'input'}
                                label={t('components.pages.stargazing.event-form.title', 'Заголовок')}
                                error={fieldState.error?.message}
                            />
                        )}
                    />

                    <Controller
                        name={'content'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <MarkdownEditor
                                name={field.name}
                                value={field.value ?? ''}
                                disabled={disabled}
                                label={t('components.pages.stargazing.event-form.description', 'Описание')}
                                hint={t(
                                    'components.pages.stargazing.event-form.description-hint',
                                    'Текст на странице астровыезда. «Просмотр» показывает его так, как увидят посетители'
                                )}
                                error={fieldState.error?.message}
                                onChange={field.onChange}
                                onBlur={field.onBlur}
                            />
                        )}
                    />
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.stargazing.event-form.group-time', 'Дата и время')}
                disabled={disabled}
            >
                <FormGrid>
                    <Controller
                        name={'date'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <DateTimeInput
                                testId={'date'}
                                label={t('components.pages.stargazing.event-form.start', 'Начало')}
                                value={field.value}
                                error={fieldState.error?.message}
                                required={true}
                                disabled={disabled}
                                hint={t(
                                    'components.pages.stargazing.event-form.orenburg-time-hint',
                                    'по Оренбургскому времени'
                                )}
                                onChange={field.onChange}
                            />
                        )}
                    />

                    <Controller
                        name={'endDate'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <DateTimeInput
                                testId={'end-date'}
                                clearable={true}
                                label={t('components.pages.stargazing.event-form.end', 'Окончание')}
                                value={field.value}
                                error={fieldState.error?.message}
                                disabled={disabled}
                                minDate={toDatePart(formValues.date)}
                                hint={t(
                                    'components.pages.stargazing.event-form.end-hint',
                                    'необязательно, по Оренбургскому времени'
                                )}
                                onChange={field.onChange}
                            />
                        )}
                    />
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.stargazing.event-form.group-tickets', 'Билеты')}
                disabled={disabled}
            >
                <FormGrid columns={3}>
                    <Controller
                        name={'tickets'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <FormField
                                error={fieldState.error}
                                hint={t(
                                    'components.pages.stargazing.event-form.tickets-hint',
                                    'Считается только по взрослым'
                                )}
                            >
                                <Input
                                    {...field}
                                    required={true}
                                    disabled={disabled}
                                    type={'number'}
                                    label={t(
                                        'components.pages.stargazing.event-form.tickets',
                                        'Количество доступных мест'
                                    )}
                                    error={fieldState.error?.message}
                                />
                            </FormField>
                        )}
                    />

                    <Controller
                        name={'ticketPrice'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <FormField
                                error={fieldState.error}
                                hint={t(
                                    'components.pages.stargazing.event-form.price-hint',
                                    '0 — бесплатно, дети до 18 лет бесплатно'
                                )}
                            >
                                <Input
                                    {...field}
                                    disabled={disabled}
                                    type={'number'}
                                    label={t(
                                        'components.pages.stargazing.event-form.price',
                                        'Цена билета за взрослого, ₽'
                                    )}
                                    error={fieldState.error?.message}
                                />
                            </FormField>
                        )}
                    />

                    <Controller
                        name={'minAge'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <FormField
                                error={fieldState.error}
                                hint={t(
                                    'components.pages.stargazing.event-form.min-age-hint',
                                    'необязательно, например 6'
                                )}
                            >
                                <Input
                                    {...field}
                                    disabled={disabled}
                                    type={'number'}
                                    label={t(
                                        'components.pages.stargazing.event-form.min-age',
                                        'Возрастное ограничение, лет'
                                    )}
                                    error={fieldState.error?.message}
                                />
                            </FormField>
                        )}
                    />
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.stargazing.event-form.group-registration', 'Регистрация')}
                disabled={disabled}
            >
                <FormGrid>
                    <FormField fullRow={true}>
                        <Controller
                            name={'requiresRegistration'}
                            control={control}
                            render={({ field }) => (
                                <Checkbox
                                    label={t(
                                        'components.pages.stargazing.event-form.requires-registration',
                                        'Требуется регистрация'
                                    )}
                                    checked={field.value ?? true}
                                    disabled={disabled}
                                    onChange={(event) => field.onChange(event.target.checked)}
                                />
                            )}
                        />
                    </FormField>

                    <Controller
                        name={'registrationStart'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <DateTimeInput
                                testId={'registration-start'}
                                label={t(
                                    'components.pages.stargazing.event-form.registration-start',
                                    'Дата начала регистрации'
                                )}
                                value={field.value}
                                error={fieldState.error?.message}
                                required={requiresRegistration}
                                disabled={disabled || !requiresRegistration}
                                onChange={field.onChange}
                            />
                        )}
                    />

                    <Controller
                        name={'registrationEnd'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <DateTimeInput
                                testId={'registration-end'}
                                label={t(
                                    'components.pages.stargazing.event-form.registration-end',
                                    'Дата завершения регистрации'
                                )}
                                value={field.value}
                                error={fieldState.error?.message}
                                required={requiresRegistration}
                                disabled={disabled || !requiresRegistration}
                                minDate={toDatePart(formValues.registrationStart)}
                                onChange={field.onChange}
                            />
                        )}
                    />
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.stargazing.event-form.group-place', 'Место проведения')}
                disabled={disabled}
            >
                <FormGrid>
                    <FormField fullRow={true}>
                        <Controller
                            name={'location'}
                            control={control}
                            render={({ field, fieldState }) => (
                                <Input
                                    {...field}
                                    disabled={disabled}
                                    type={'input'}
                                    label={t('components.pages.stargazing.event-form.location', 'Название площадки')}
                                    error={fieldState.error?.message}
                                />
                            )}
                        />
                    </FormField>

                    <FormField fullRow={true}>
                        <div className={styles.addressRow}>
                            <Controller
                                name={'address'}
                                control={control}
                                render={({ field, fieldState }) => (
                                    <Input
                                        {...field}
                                        disabled={disabled}
                                        type={'input'}
                                        label={t('components.pages.stargazing.event-form.address', 'Адрес')}
                                        error={fieldState.error?.message}
                                    />
                                )}
                            />
                            <Button
                                type={'button'}
                                mode={'secondary'}
                                label={t(
                                    'components.pages.stargazing.event-form.find-by-coordinates',
                                    'Найти по координатам'
                                )}
                                disabled={disabled}
                                loading={isGeocoding}
                                onClick={handleFindAddress}
                            />
                        </div>
                    </FormField>

                    <Controller
                        name={'latitude'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <FormField error={fieldState.error}>
                                <Input
                                    {...field}
                                    disabled={disabled}
                                    type={'number'}
                                    label={t('components.pages.stargazing.event-form.latitude', 'Широта')}
                                    error={fieldState.error?.message}
                                />
                            </FormField>
                        )}
                    />

                    <Controller
                        name={'longitude'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <FormField
                                error={fieldState.error}
                                hint={t(
                                    'components.pages.stargazing.event-form.coordinates-hint',
                                    'Можно ввести или передвинуть метку на карте'
                                )}
                            >
                                <Input
                                    {...field}
                                    disabled={disabled}
                                    type={'number'}
                                    label={t('components.pages.stargazing.event-form.longitude', 'Долгота')}
                                    error={fieldState.error?.message}
                                />
                            </FormField>
                        )}
                    />

                    <FormField fullRow={true}>
                        <EventMap
                            editable
                            height={300}
                            latitude={toCoordinate(formValues.latitude, DEFAULT_EVENT_COORDINATES.latitude)}
                            longitude={toCoordinate(formValues.longitude, DEFAULT_EVENT_COORDINATES.longitude)}
                            onChange={handleMapChange}
                        />
                    </FormField>
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.stargazing.event-form.group-cover', 'Обложка')}
                disabled={disabled}
            >
                <Controller
                    name={'upload'}
                    control={control}
                    render={({ field, fieldState }) => (
                        <ImageUploadField
                            id={'event-cover-upload'}
                            name={field.name}
                            label={
                                initialData?.coverFileName
                                    ? t('components.pages.stargazing.event-form.replace-cover', 'Заменить обложку:')
                                    : t('components.pages.stargazing.event-form.upload-cover', 'Загрузить обложку:')
                            }
                            previewSrc={coverSrc}
                            disabled={disabled}
                            error={fieldState.error?.message}
                            value={field.value}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                        />
                    )}
                />
            </FormSection>

            <FormActions error={formError}>
                <Button
                    type={'button'}
                    mode={'outline'}
                    label={t('common.cancel', 'Отмена')}
                    disabled={disabled}
                    onClick={onCancel}
                />

                <Button
                    type={'submit'}
                    mode={'primary'}
                    label={t('common.save', 'Сохранить')}
                    loading={!!disabled}
                    disabled={disabled}
                />
            </FormActions>
        </FormLayout>
    )
}
