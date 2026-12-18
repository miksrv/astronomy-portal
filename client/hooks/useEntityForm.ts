import { useCallback, useEffect, useRef } from 'react'
import { DefaultValues, FieldErrors, FieldValues, Resolver, SubmitHandler, useForm } from 'react-hook-form'
import type { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'

import { useTranslation } from 'next-i18next/pages'

import useApiFormError from '@/hooks/useApiFormError'
import useScrollToApiFieldErrors from '@/hooks/useScrollToApiFieldErrors'
import useSyncApiFieldErrors from '@/hooks/useSyncApiFieldErrors'
import { flattenFieldErrorPaths, scrollToFirstFieldError } from '@/utils/formErrorScroll'

interface UseEntityFormOptions<TValues extends FieldValues, TRecord> {
    /** The form's zod schema: every rule the API checks that the form can check before sending */
    schema: z.ZodType<TValues, TValues>
    /** The values of a new record */
    defaultValues: DefaultValues<TValues>
    /** The error of the save mutation(s): field errors land on their fields, the rest is `formError` */
    error?: unknown
    /** The record being edited, once loaded; the form is filled from it once per record */
    record?: TRecord
    /** Which record it is (an id, a name): another key fills the form again */
    recordKey?: (record: TRecord) => string | undefined
    /** The record as the form's values */
    toValues?: (record: TRecord) => TValues
    /** Told whenever the form starts or stops differing from what it was filled with */
    onDirtyChange?: (dirty: boolean) => void
    /** A field whose element is found by another name or test id (see `scrollToFirstFieldError`) */
    fieldAliases?: Record<string, string>
}

/**
 * The common part of every editor form (an object, a photo, an event, a campaign, a role): the
 * react-hook-form instance with the zod schema, the API's validation errors on their fields and
 * scrolled to, an error with no field of its own as `formError` (shown by `FormActions`), the
 * dirty flag for the unsaved-changes guard, and filling the form from the loaded record.
 *
 * The record fills the form once per record (`recordKey`): a refetch after a partial save (a new
 * file invalidates the record) must not wipe the edits that are not saved yet.
 *
 * Validation runs on submit, not on change: with a schema resolver RHF only knows the errors of
 * the touched fields, so a Save button gated on `isValid` would sit disabled on a new form with
 * nothing saying why. The first submit shows every error at once and scrolls to the first.
 */
export const useEntityForm = <TValues extends FieldValues, TRecord = never>({
    schema,
    defaultValues,
    error,
    record,
    recordKey,
    toValues,
    onDirtyChange,
    fieldAliases
}: UseEntityFormOptions<TValues, TRecord>) => {
    const { t } = useTranslation()

    const form = useForm<TValues>({
        resolver: zodResolver(schema) as Resolver<TValues>,
        defaultValues
    })

    const {
        reset,
        setError,
        handleSubmit,
        formState: { isDirty }
    } = form

    const { message, fieldErrors } = useApiFormError(error)
    useSyncApiFieldErrors(fieldErrors, setError)
    useScrollToApiFieldErrors(fieldErrors, fieldAliases)

    // An error with no field to show it on (the server, the network, a file upload)
    const formError =
        error && !Object.keys(fieldErrors).length
            ? message ||
              t('common.request-error', 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.')
            : undefined

    useEffect(() => {
        onDirtyChange?.(isDirty)
    }, [isDirty, onDirtyChange])

    // Which record the form was filled from (`undefined` until the first fill; a new record has no key)
    const syncedRecord = useRef<{ key?: string }>(undefined)

    useEffect(() => {
        if (!record || !toValues) {
            return
        }

        const key = recordKey?.(record)

        if (!syncedRecord.current || syncedRecord.current.key !== key) {
            syncedRecord.current = { key }
            reset(toValues(record))
        }
        // `toValues`/`recordKey` are inline functions of the form: only a new record matters
    }, [record, reset])

    // A submit the schema refused never reaches the API: the first wrong field is brought into view
    const onInvalid = useCallback(
        (formErrors: FieldErrors<TValues>) => {
            scrollToFirstFieldError(flattenFieldErrorPaths(formErrors), fieldAliases)
        },
        [fieldAliases]
    )

    /** `<form onSubmit={submit(onValid)}>`: validates, then calls `onValid` with the values */
    const submit = useCallback(
        (onValid: SubmitHandler<TValues>) => handleSubmit(onValid, onInvalid),
        [handleSubmit, onInvalid]
    )

    return { ...form, formError, submit }
}

export default useEntityForm
