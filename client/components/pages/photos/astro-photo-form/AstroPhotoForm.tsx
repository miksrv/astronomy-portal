import React, { useMemo, useState } from 'react'
import { Controller, useFieldArray } from 'react-hook-form'
import { Button, Input, Select } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel } from '@/api'
import { CategoriesSelect } from '@/components/common/categories-select'
import {
    FormActions,
    FormField,
    FormGrid,
    FormLayout,
    FormSection,
    numberFieldValue,
    parseNumberField
} from '@/components/common/form-layout'
import { ImageUploadField } from '@/components/common/image-upload-field'
import { DateTimeInput } from '@/components/ui/date-time-input'
import useEntityForm from '@/hooks/useEntityForm'
import { getFilterColor } from '@/utils/colors'
import { createLargePhotoUrl } from '@/utils/photos'
import { formatObjectName } from '@/utils/strings'

import { equipmentPresets, FILTER_KEYS } from './constants'
import { createPhotoSchema } from './schema'

import styles from './styles.module.sass'

export type AstroPhotoFormType = Partial<ApiModel.Photo> & {
    upload?: File
}

interface AstroPhotoFormProps {
    disabled?: boolean
    initialData?: AstroPhotoFormType
    /** RTK Query error from the create/patch mutation — shown inline next to the field it belongs to. */
    error?: unknown
    onSubmit?: (formData?: AstroPhotoFormType) => void
    onCancel?: () => void
    /** The form differs from what was loaded (or, for a new photo, from empty) */
    onDirtyChange?: (dirty: boolean) => void
}

interface AstroPhotoFilterFormValue {
    filter: ApiModel.FilterTypes
    // Kept as plain `number` (never `undefined`) so the form stays fully-typed -
    // an empty field is represented as `NaN` (what `parseFloat('')` already
    // produces), which zod's `z.number()` rejects as an invalid type just like
    // a missing value would be (see AstroObjectForm's RA/DEC fields).
    frames: number
    exposure: number
}

interface AstroPhotoFormValues {
    categories: number[]
    objects: string[]
    equipments: number[]
    date: string
    filters: AstroPhotoFilterFormValue[]
    upload?: File
}

export const AstroPhotoForm: React.FC<AstroPhotoFormProps> = ({
    disabled,
    initialData,
    error,
    onSubmit,
    onCancel,
    onDirtyChange
}) => {
    const { t } = useTranslation()

    const [selectedFilter, setSelectedFilter] = useState<ApiModel.FilterTypes>()

    const { data: objectsListData, isLoading: objectsListLoading } = API.useObjectsGetListQuery()

    const { data: equipmentListData, isLoading: equipmentListLoading } = API.useEquipmentsGetListQuery()

    const photoSchema = useMemo(() => createPhotoSchema(t), [t])

    const { control, submit, setValue, formError, formState } = useEntityForm<AstroPhotoFormValues, AstroPhotoFormType>(
        {
            schema: photoSchema,
            defaultValues: {
                categories: [],
                objects: [],
                equipments: [],
                date: '',
                filters: [],
                upload: undefined
            },
            error,
            onDirtyChange,
            record: initialData,
            recordKey: (record) => record.id,
            toValues: (record) => {
                const filterTypes = record.filters ? (Object.keys(record.filters) as ApiModel.FilterTypes[]) : []

                return {
                    categories: record.categories ?? [],
                    objects: record.objects ?? [],
                    equipments: record.equipments ?? [],
                    date: record.date ?? '',
                    filters: filterTypes.map((filter) => ({
                        filter,
                        frames: record.filters?.[filter]?.frames ?? NaN,
                        // Stored in seconds, edited in minutes
                        exposure: record.filters?.[filter]?.exposure
                            ? (record.filters[filter].exposure as number) / 60
                            : NaN
                    })),
                    upload: undefined
                }
            }
        }
    )

    const { errors } = formState

    const { fields, append, remove } = useFieldArray({ control, name: 'filters' })

    const addedFilterTypes = fields.map((field) => field.filter)
    const availableFilters = FILTER_KEYS.filter((filter) => !addedFilterTypes.includes(filter))

    const isFormDisabled = !!disabled

    const handleAddFilter = () => {
        if (selectedFilter) {
            append({ filter: selectedFilter, frames: NaN, exposure: NaN })
            setSelectedFilter(undefined)
        }
    }

    const onValidSubmit = (values: AstroPhotoFormValues) => {
        const filters = values.filters.reduce<ApiModel.Filters>((acc, item) => {
            acc[item.filter] = { frames: item.frames, exposure: item.exposure }
            return acc
        }, {})

        onSubmit?.({
            ...initialData,
            categories: values.categories,
            objects: values.objects,
            equipments: values.equipments,
            date: values.date,
            filters,
            upload: values.upload
        })
    }

    return (
        <FormLayout onSubmit={submit(onValidSubmit)}>
            <FormSection
                title={t('components.pages.photos.astro-photo-form.group-subject', 'Что на снимке')}
                disabled={isFormDisabled}
            >
                <FormGrid>
                    <Controller
                        name={'categories'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <CategoriesSelect
                                value={field.value}
                                error={fieldState.error?.message}
                                disabled={isFormDisabled}
                                onChange={field.onChange}
                            />
                        )}
                    />

                    <Controller
                        name={'objects'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <Select<string>
                                data-testid={'objects'}
                                multiple={true}
                                required={true}
                                closeOnSelect={true}
                                disabled={isFormDisabled}
                                label={t('components.pages.photos.astro-photo-form.objects', 'Объекты на фотографии')}
                                notFoundCaption={t(
                                    'components.pages.photos.astro-photo-form.not-found',
                                    'Ничего не найдено'
                                )}
                                placeholder={t(
                                    'components.pages.photos.astro-photo-form.objects-placeholder',
                                    'Выберите объекты, которые есть на фотографии'
                                )}
                                loading={objectsListLoading}
                                value={field.value}
                                error={fieldState.error?.message}
                                options={objectsListData?.items?.map((item) => ({
                                    key: item.name,
                                    value: formatObjectName(item.name)
                                }))}
                                onSelect={(values) => field.onChange(values?.map(({ key }) => key) ?? [])}
                            />
                        )}
                    />
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.photos.astro-photo-form.group-shooting', 'Съёмка')}
                disabled={isFormDisabled}
            >
                <FormGrid>
                    <FormField fullRow={true}>
                        <Controller
                            name={'equipments'}
                            control={control}
                            render={({ field, fieldState }) => (
                                <Select<number>
                                    data-testid={'equipments'}
                                    multiple={true}
                                    required={true}
                                    disabled={isFormDisabled}
                                    label={t('components.pages.photos.astro-photo-form.equipment', 'Оборудование')}
                                    notFoundCaption={t(
                                        'components.pages.photos.astro-photo-form.not-found',
                                        'Ничего не найдено'
                                    )}
                                    placeholder={t(
                                        'components.pages.photos.astro-photo-form.equipment-placeholder',
                                        'Выберите астрономическое оборудование'
                                    )}
                                    loading={equipmentListLoading}
                                    value={field.value}
                                    error={fieldState.error?.message}
                                    options={equipmentListData?.items?.map((item) => ({
                                        key: item.id,
                                        value: [item.brand, item.model].filter(Boolean).join(' ')
                                    }))}
                                    onSelect={(values) => field.onChange(values?.map(({ key }) => key) ?? [])}
                                />
                            )}
                        />

                        <EquipmentPresets
                            onSelect={(equipments) =>
                                setValue('equipments', equipments, { shouldValidate: true, shouldDirty: true })
                            }
                        />
                    </FormField>

                    <Controller
                        name={'date'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <DateTimeInput
                                mode={'date'}
                                required={true}
                                disabled={isFormDisabled}
                                testId={'date'}
                                label={t('components.pages.photos.astro-photo-form.processing-date', 'Дата обработки')}
                                value={field.value}
                                error={fieldState.error?.message}
                                onChange={field.onChange}
                            />
                        )}
                    />

                    <FormField fullRow={true}>
                        <div className={styles.filters}>
                            <div className={styles.addFilter}>
                                <Select<ApiModel.FilterTypes>
                                    data-testid={'filters'}
                                    label={t(
                                        'components.pages.photos.astro-photo-form.shooting-params',
                                        'Параметры съемки'
                                    )}
                                    placeholder={t(
                                        'components.pages.photos.astro-photo-form.add-filter',
                                        'Добавить фильтр'
                                    )}
                                    value={selectedFilter}
                                    disabled={isFormDisabled}
                                    className={styles.filtersDropdown}
                                    error={errors.filters?.message}
                                    onSelect={(value) => setSelectedFilter(value?.[0]?.key)}
                                    options={availableFilters?.map((filter) => ({
                                        key: filter,
                                        value: filter
                                    }))}
                                />

                                <Button
                                    type={'button'}
                                    icon={'PlusCircle'}
                                    size={'medium'}
                                    aria-label={t(
                                        'components.pages.photos.astro-photo-form.add-filter',
                                        'Добавить фильтр'
                                    )}
                                    disabled={!selectedFilter || isFormDisabled}
                                    onClick={handleAddFilter}
                                />
                            </div>

                            <div className={styles.filterList}>
                                {fields.map((field, index) => (
                                    <div
                                        key={field.id}
                                        className={styles.filterItem}
                                    >
                                        <span
                                            className={styles.filterChip}
                                            style={{ backgroundColor: getFilterColor(field.filter) }}
                                        >
                                            {field.filter}
                                        </span>

                                        <Controller
                                            name={`filters.${index}.frames`}
                                            control={control}
                                            render={({ field: framesField, fieldState }) => (
                                                <Input
                                                    {...framesField}
                                                    disabled={isFormDisabled}
                                                    type={'number'}
                                                    placeholder={t(
                                                        'components.pages.photos.astro-photo-form.frames',
                                                        'Количество кадров'
                                                    )}
                                                    aria-label={`${field.filter}: ${t('components.pages.photos.astro-photo-form.frames-aria', 'количество кадров')}`}
                                                    value={numberFieldValue(framesField.value)}
                                                    error={fieldState.error?.message}
                                                    onChange={(event) => framesField.onChange(parseNumberField(event))}
                                                />
                                            )}
                                        />

                                        <Controller
                                            name={`filters.${index}.exposure`}
                                            control={control}
                                            render={({ field: exposureField, fieldState }) => (
                                                <Input
                                                    {...exposureField}
                                                    disabled={isFormDisabled}
                                                    type={'number'}
                                                    placeholder={t(
                                                        'components.pages.photos.astro-photo-form.exposure',
                                                        'Выдержка (минут)'
                                                    )}
                                                    aria-label={`${field.filter}: ${t('components.pages.photos.astro-photo-form.exposure-aria', 'выдержка (минут)')}`}
                                                    value={numberFieldValue(exposureField.value)}
                                                    error={fieldState.error?.message}
                                                    onChange={(event) =>
                                                        exposureField.onChange(parseNumberField(event))
                                                    }
                                                />
                                            )}
                                        />

                                        <Button
                                            type={'button'}
                                            icon={'Close'}
                                            mode={'outline'}
                                            aria-label={`${t('components.pages.photos.astro-photo-form.remove-filter', 'Удалить фильтр')} ${field.filter}`}
                                            disabled={isFormDisabled}
                                            onClick={() => remove(index)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </FormField>
                </FormGrid>
            </FormSection>

            <FormSection
                title={t('components.pages.photos.astro-photo-form.group-file', 'Файл снимка')}
                disabled={isFormDisabled}
            >
                <Controller
                    name={'upload'}
                    control={control}
                    render={({ field, fieldState }) => (
                        <ImageUploadField
                            id={'astroPhotoUpload'}
                            name={field.name}
                            label={
                                initialData?.fileName
                                    ? t(
                                          'components.pages.photos.astro-photo-form.replace-photo',
                                          'Заменить фотографию:'
                                      )
                                    : t(
                                          'components.pages.photos.astro-photo-form.upload-photo',
                                          'Загрузить фотографию:'
                                      )
                            }
                            previewSrc={
                                initialData?.fileName ? createLargePhotoUrl(initialData as ApiModel.Photo) : undefined
                            }
                            error={fieldState.error?.message}
                            value={field.value}
                            disabled={isFormDisabled}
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
                    disabled={isFormDisabled}
                    onClick={onCancel}
                />

                <Button
                    type={'submit'}
                    mode={'primary'}
                    label={t('common.save', 'Сохранить')}
                    loading={isFormDisabled}
                    disabled={isFormDisabled}
                />
            </FormActions>
        </FormLayout>
    )
}

interface EquipmentPresetsProps {
    onSelect: (equipments: number[]) => void
}

const EquipmentPresets: React.FC<EquipmentPresetsProps> = ({ onSelect }) => (
    <div className={styles.presets}>
        {equipmentPresets.map((preset) => (
            <Button
                key={preset.name}
                type={'button'}
                label={preset.name}
                mode={'link'}
                onClick={() => onSelect(preset.equipments)}
            />
        ))}
    </div>
)
