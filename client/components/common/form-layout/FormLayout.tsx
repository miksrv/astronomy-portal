import React from 'react'
import { cn, Container, Message, Skeleton } from 'simple-react-ui-kit'

import Link from 'next/link'
import { useTranslation } from 'next-i18next/pages'

import styles from './styles.module.sass'

interface FormLayoutProps extends React.FormHTMLAttributes<HTMLFormElement> {
    /** The form's sections and its actions */
    children?: React.ReactNode
}

interface FormSectionProps {
    /** The group's heading (the fieldset's legend) */
    title: string
    /** Nothing in the group has to be filled in: said next to the heading */
    optional?: boolean
    disabled?: boolean
    children?: React.ReactNode
}

interface FormGridProps {
    /** Columns on wide screens (default: 2); always one on phones */
    columns?: 1 | 2 | 3
    className?: string
    children?: React.ReactNode
}

interface FormFieldProps {
    /** Under the field while it has no error: the format by example, what the value is for */
    hint?: React.ReactNode
    /** The field's error (shown by the field itself): hides the hint */
    error?: unknown
    /** Takes the whole row of the grid */
    fullRow?: boolean
    className?: string
    children?: React.ReactNode
}

interface FormActionsProps {
    /** An error of the form with no field to show it on (`useEntityForm`'s `formError`): over the buttons */
    error?: string
    children?: React.ReactNode
}

interface FormNotFoundProps {
    title: string
    /** What happened, in a sentence */
    children?: React.ReactNode
    /** Where to go instead: the list of such records */
    backHref: string
    backLabel: string
}

interface FormSkeletonProps {
    /** About the height of the loaded form, px */
    height?: number
}

/**
 * The page of a form (DESIGN.md → Forms): a card with groups of fields (`FormSection`) one under
 * the other and the actions (`FormActions`) at the end. Validation is the form's own, so the
 * browser's is switched off.
 */
export const FormLayout: React.FC<FormLayoutProps> = ({ className, children, ...props }) => (
    <Container>
        <form
            noValidate={true}
            {...props}
            className={cn(styles.form, className)}
        >
            {children}
        </form>
    </Container>
)

/** A group of fields under a heading */
export const FormSection: React.FC<FormSectionProps> = ({ title, optional, disabled, children }) => {
    const { t } = useTranslation()

    return (
        <fieldset
            className={styles.group}
            disabled={disabled}
        >
            <legend className={styles.legend}>
                {title}
                {optional && (
                    <span className={styles.optional}>
                        {t('components.common.form-layout.optional', 'необязательно')}
                    </span>
                )}
            </legend>

            {children}
        </fieldset>
    )
}

/** Fields in columns; a field over the whole row is a `FormField fullRow` */
export const FormGrid: React.FC<FormGridProps> = ({ columns = 2, className, children }) => (
    <div className={cn(styles.grid, columns === 1 && styles.columns1, columns === 3 && styles.columns3, className)}>
        {children}
    </div>
)

/** A field with its hint */
export const FormField: React.FC<FormFieldProps> = ({ hint, error, fullRow, className, children }) => (
    <div className={cn(styles.field, fullRow && styles.fullRow, className)}>
        {children}
        {!!hint && !error && <p className={styles.hint}>{hint}</p>}
    </div>
)

/** The form's buttons: cancel first, the primary one last */
export const FormActions: React.FC<FormActionsProps> = ({ error, children }) => (
    <>
        {!!error && <Message type={'error'}>{error}</Message>}
        <div className={styles.actions}>{children}</div>
    </>
)

/** In the form's place when the record to edit doesn't exist (deleted, a wrong link) */
export const FormNotFound: React.FC<FormNotFoundProps> = ({ title, children, backHref, backLabel }) => (
    <Message
        type={'error'}
        title={title}
    >
        {children} <Link href={backHref}>{backLabel}</Link>
    </Message>
)

/** The form's place while the edited record loads */
export const FormSkeleton: React.FC<FormSkeletonProps> = ({ height = 720 }) => (
    <Skeleton
        className={styles.skeleton}
        style={{ height }}
    />
)
