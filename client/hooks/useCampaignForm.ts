import { useState } from 'react'
import { Control, DefaultValues } from 'react-hook-form'
import type { z } from 'zod'

import { useRouter } from 'next/router'

import useEntityForm from '@/hooks/useEntityForm'

/**
 * Shared state machine behind the admin campaign forms - `pages/admin/mailing/form.tsx`
 * and `pages/admin/push-notifications/form.tsx` - which are the same draft/audience/
 * upload/test-send/launch flow against two near-identical (but not interchangeable)
 * RTK Query endpoint families. Extracted after the two pages drifted out of sync during
 * copy-paste maintenance: the mailing page kept redirecting after a *failed* launch
 * mutation while the push-notifications page was fixed to stay put and surface the
 * error. Centralizing the flow here means that class of bug can only be fixed (or
 * reintroduced) once, for both pages at the same time.
 *
 * The fields are a `useEntityForm` (zod schema, the API's field errors on their fields, filled
 * once per campaign). The audience is a field too (`audience`: `all` or `event_<id>`), so a
 * changed audience is an unsaved change like any other. "Save draft" is the form's submit; a
 * campaign is launched only as it is saved: with unsaved changes the launch waits for a save.
 *
 * Each RTK Query hook is injected rather than imported directly so this stays a plain
 * function, not tied to a specific `API.use*` slice - callers pass their own generated
 * hooks in `config`. Passing a stable hook reference (e.g. `API.useMailingCreateMutation`)
 * as a parameter and calling it unconditionally inside this hook is safe under the
 * Rules of Hooks: the same function reference is supplied on every render, so the call
 * order never changes.
 */

export type CampaignAudienceType = 'all' | 'event'

export interface CampaignAudienceFields {
    audienceType?: CampaignAudienceType
    audienceEventId?: string | null
}

export interface CampaignAudienceItem {
    type: CampaignAudienceType
    eventId: string | null
    labelRu: string
    labelEn: string
    count: number
}

export interface CampaignItemBase {
    id: string
    status: string
    audienceType?: CampaignAudienceType
    audienceEventId?: string | null
}

/** The form's values of every campaign: its own fields and the audience */
export interface CampaignFormValuesBase {
    /** `all`, or `event_<id>` for the participants of one event */
    audience: string
}

type MutationResult<TData> = { data?: TData } | { error?: unknown }
type MutationState = { isLoading: boolean; isSuccess?: boolean; error?: unknown }

export interface UseCampaignFormConfig<
    TItem extends CampaignItemBase,
    TValues extends CampaignFormValuesBase,
    TCreateReq extends CampaignAudienceFields,
    TUpdateReq extends CampaignAudienceFields,
    TUploadRes
> {
    /** Id from the route query - undefined when creating a new campaign. */
    id?: string
    /** Where to send the admin back to after a successful launch. */
    redirectPath: string

    schema: z.ZodType<TValues, TValues>
    defaultValues: DefaultValues<TValues>
    /** The campaign's own fields as the form's (the audience is filled in here) */
    toValues: (item: TItem) => Omit<TValues, 'audience'>
    /** The form's own fields as the API takes them (the audience is added here) */
    toPayload: (values: TValues) => Omit<TCreateReq & TUpdateReq, keyof CampaignAudienceFields>

    useGetItemQuery: (id: string, options: { skip: boolean }) => { data?: TItem; isLoading: boolean }
    useGetAudiencesQuery: () => { data?: { items: CampaignAudienceItem[] }; isLoading: boolean }
    useCreateMutation: () => readonly [(args: TCreateReq) => Promise<MutationResult<TItem>>, MutationState]
    useUpdateMutation: () => readonly [
        (args: TUpdateReq & { id: string }) => Promise<MutationResult<TItem>>,
        MutationState
    ]
    useUploadMutation: () => readonly [
        (args: { id: string; formData: FormData }) => Promise<MutationResult<TUploadRes>>,
        MutationState
    ]
    useTestSendMutation: () => readonly [(id: string) => Promise<MutationResult<unknown>>, MutationState]
    useLaunchMutation: () => readonly [(id: string) => Promise<MutationResult<unknown>>, MutationState]

    /** FormData field name the upload endpoint expects - differs per backend contract ('upload' vs 'image'). */
    uploadFieldName: string
    getMediaUrl: (item: TItem) => string | undefined
    getUploadedUrl: (data: TUploadRes) => string
}

export const audienceValueOf = (item: Pick<CampaignItemBase, 'audienceType' | 'audienceEventId'>): string =>
    item.audienceType === 'event' && item.audienceEventId ? `event_${item.audienceEventId}` : 'all'

const parseAudienceValue = (value: string): CampaignAudienceFields =>
    value.startsWith('event_')
        ? { audienceEventId: value.slice('event_'.length), audienceType: 'event' }
        : { audienceEventId: null, audienceType: 'all' }

export const useCampaignForm = <
    TItem extends CampaignItemBase,
    TValues extends CampaignFormValuesBase,
    TCreateReq extends CampaignAudienceFields,
    TUpdateReq extends CampaignAudienceFields,
    TUploadRes
>(
    config: UseCampaignFormConfig<TItem, TValues, TCreateReq, TUpdateReq, TUploadRes>
) => {
    const router = useRouter()
    const { id, redirectPath } = config

    const { data: itemData, isLoading: itemLoading } = config.useGetItemQuery(id!, { skip: !id })
    const { data: audiencesData, isLoading: audiencesLoading } = config.useGetAudiencesQuery()

    const [createItem, { isLoading: createLoading, isSuccess: createSuccess, error: createError }] =
        config.useCreateMutation()
    const [updateItem, { isLoading: updateLoading, isSuccess: updateSuccess, error: updateError }] =
        config.useUpdateMutation()
    const [uploadMedia, { isLoading: uploadLoading, error: uploadError }] = config.useUploadMutation()
    const [testSend, { isLoading: testLoading, isSuccess: testSuccess, error: testError }] =
        config.useTestSendMutation()
    const [launchItem, { isLoading: launchLoading, error: launchError }] = config.useLaunchMutation()

    const [uploadedUrl, setUploadedUrl] = useState<string>()
    const [showConfirm, setShowConfirm] = useState(false)
    const [savedId, setSavedId] = useState<string | undefined>(id)

    const saveError = createError ?? updateError

    const form = useEntityForm<TValues, TItem>({
        schema: config.schema,
        defaultValues: config.defaultValues,
        error: saveError,
        record: itemData,
        recordKey: (item) => item.id,
        toValues: (item) => ({ ...config.toValues(item), audience: audienceValueOf(item) }) as TValues
    })

    const currentId = savedId ?? id

    const handleSaveDraft = form.submit(async (values) => {
        const payload = { ...config.toPayload(values), ...parseAudienceValue(values.audience) }

        if (currentId) {
            const result = await updateItem({ ...(payload as unknown as TUpdateReq), id: currentId })

            if (!('error' in result && result.error)) {
                form.reset(values)
            }

            return
        }

        const result = await createItem(payload as unknown as TCreateReq)

        if ('data' in result && result.data) {
            form.reset(values)
            setSavedId(result.data.id)

            // The draft's own address, so a reload opens it instead of a new form
            void router.replace({ pathname: router.pathname, query: { id: result.data.id } }, undefined, {
                shallow: true
            })
        }
    })

    const handleFileChange = async (file?: File) => {
        if (!file || !currentId) {
            return
        }

        const formData = new FormData()
        formData.append(config.uploadFieldName, file)

        const result = await uploadMedia({ formData, id: currentId })

        if ('data' in result && result.data) {
            setUploadedUrl(config.getUploadedUrl(result.data))
        }
    }

    const handleTestSend = async () => {
        if (!currentId) {
            return
        }

        await testSend(currentId)
    }

    const handleLaunchConfirm = async () => {
        if (!currentId) {
            return
        }

        setShowConfirm(false)

        const result = await launchItem(currentId)

        if ('error' in result) {
            // Stay on the page instead of redirecting - a failed launch must never look
            // like it succeeded. `launchError` below is what the page renders instead.
            return
        }

        await router.push(redirectPath)
    }

    const isDraft = !itemData || itemData.status === 'draft'
    const isBusy = itemLoading || createLoading || updateLoading || launchLoading
    const isDirty = form.formState.isDirty

    return {
        form,
        /** The audience field's control, for the shared `CampaignForm` (it knows no other field) */
        audienceControl: form.control as unknown as Control<CampaignFormValuesBase>,
        formError: form.formError,
        itemData,
        itemLoading,
        audiencesData,
        audiencesLoading,

        mediaUrl: uploadedUrl ?? (itemData ? config.getMediaUrl(itemData) : undefined),
        showConfirm,
        setShowConfirm,
        currentId,

        isDraft,
        isBusy,
        isDirty,
        /** Saved, nothing changed since and still a draft: what launching sends is what is shown */
        canLaunch: !!currentId && isDraft && !isDirty && !isBusy,

        saving: createLoading || updateLoading,
        saveSuccess: (createSuccess || updateSuccess) && !isDirty,

        uploadLoading,
        uploadError,

        testLoading,
        testSuccess,
        testError,

        launchLoading,
        launchError,

        handleSaveDraft,
        handleFileChange,
        handleTestSend,
        handleLaunchConfirm
    }
}

/** What the shared `CampaignForm` reads (the typed `form` stays with the page) */
export type CampaignFormState = Omit<ReturnType<typeof useCampaignForm>, 'form'>

export default useCampaignForm
