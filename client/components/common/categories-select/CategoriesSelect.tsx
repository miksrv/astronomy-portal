import React from 'react'
import { Select } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { API } from '@/api'

interface CategoriesSelectProps {
    /** Ids of the chosen categories */
    value: number[]
    error?: string
    required?: boolean
    disabled?: boolean
    className?: string
    onChange: (value: number[]) => void
}

/** The categories of an object or a photo: one or several from the site's list */
export const CategoriesSelect: React.FC<CategoriesSelectProps> = ({
    value,
    error,
    required = true,
    disabled,
    className,
    onChange
}) => {
    const { t } = useTranslation()

    const { data, isLoading } = API.useCategoriesGetListQuery()

    return (
        <Select<number>
            data-testid={'categories'}
            multiple={true}
            required={required}
            closeOnSelect={true}
            disabled={disabled}
            className={className}
            label={t('components.common.categories-select.label', 'Категория')}
            notFoundCaption={t('components.common.categories-select.not-found', 'Ничего не найдено')}
            placeholder={t('components.common.categories-select.placeholder', 'Выберите одну или несколько категорий')}
            loading={isLoading}
            value={value}
            error={error}
            options={data?.items?.map((item) => ({
                key: item.id,
                value: item.title
            }))}
            onSelect={(values) => onChange(values?.map(({ key }) => key) ?? [])}
        />
    )
}
