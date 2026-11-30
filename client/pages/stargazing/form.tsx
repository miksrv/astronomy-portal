import { useCallback, useEffect, useState } from 'react'

import { GetServerSidePropsResult, NextPage } from 'next'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar, useUnsavedChangesGuard } from '@/components/common'
import { FormSkeleton } from '@/components/common/form-layout'
import { EventForm, EventFormType } from '@/components/pages/stargazing'
import { requirePermissionSSR } from '@/utils/adminAuth'

const StargazingFormPage: NextPage<object> = () => {
    const router = useRouter()

    const id = typeof router.query.id === 'string' ? router.query.id : undefined
    const { t } = useTranslation()

    // The event that was saved: its page is where the editor goes next
    const [savedId, setSavedId] = useState<string>()
    const [dirty, setDirty] = useState(false)

    const { data: eventData, isLoading: eventLoading } = API.useEventGetItemQuery(id as string, {
        skip: !id
    })

    const [createEvent, { error: createError, isLoading: createLoading }] = API.useEventCreatePostMutation()
    const [patchEvent, { error: patchError, isLoading: patchLoading }] = API.useEventPatchMutation()
    const [updateCover, { error: coverError, isLoading: coverLoading }] = API.useEventUpdateCoverMutation()

    const saved = !!savedId

    // Leaving with unsaved changes asks first; the redirect after a save doesn't
    const guard = useUnsavedChangesGuard(dirty && !saved)

    const handleSubmit = async (data?: EventFormType) => {
        if (!data) {
            return
        }

        const { upload, ...fields } = data

        if (id) {
            // The new cover first: a refused file leaves the event as it was
            if (upload instanceof File) {
                const coverData = new FormData()
                coverData.append('upload', upload)

                const cover = await updateCover({ id, formData: coverData })

                if (cover.error) {
                    return
                }
            }

            const result = await patchEvent({ ...fields, id })

            if (!result.error) {
                setSavedId(id)
            }

            return
        }

        const createData = new FormData()

        Object.entries(fields).forEach(([key, value]) => {
            createData.append(key, value as string)
        })

        if (upload instanceof File) {
            createData.append('upload', upload)
        }

        const result = await createEvent(createData)

        if (!result.error && result.data && 'id' in result.data) {
            setSavedId(result.data.id)
        }
    }

    // Back where the editor came from: the event's page, or the list for a new one
    const handleCancel = () => guard.navigate(id ? `/stargazing/${id}` : '/stargazing')

    const handleDirtyChange = useCallback((value: boolean) => setDirty(value), [])

    useEffect(() => {
        if (savedId) {
            void router.push(`/stargazing/${savedId}`)
        }
    }, [savedId])

    const currentPageTitle = id
        ? t('pages.stargazing.edit-event', 'Редактирование астровыезда')
        : t('pages.stargazing.add-event', 'Добавление астровыезда')

    return (
        <AppLayout
            title={currentPageTitle}
            noindex={true}
            nofollow={true}
        >
            <AppToolbar
                title={currentPageTitle}
                currentPage={currentPageTitle}
                links={[
                    {
                        link: '/stargazing',
                        text: t('menu.stargazing', 'Астровыезды')
                    }
                ]}
            />

            {id && eventLoading ? (
                <FormSkeleton />
            ) : (
                <EventForm
                    disabled={createLoading || patchLoading || coverLoading || saved}
                    initialData={eventData}
                    error={createError || patchError || coverError}
                    onSubmit={handleSubmit}
                    onCancel={handleCancel}
                    onDirtyChange={handleDirtyChange}
                />
            )}

            {guard.dialog}

            <AppFooter />
        </AppLayout>
    )
}

export const getServerSideProps = wrapper.getServerSideProps(
    (store) =>
        async (context): Promise<GetServerSidePropsResult<object>> => {
            const guard = await requirePermissionSSR(
                store,
                context,
                [ApiModel.Permission.EVENTS_CREATE, ApiModel.Permission.EVENTS_UPDATE],
                '/stargazing',
                ['translation', 'stargazing']
            )

            if (!guard.ok) {
                return { redirect: guard.redirect }
            }

            await Promise.all(store.dispatch(API.util.getRunningQueriesThunk()))

            return {
                props: {
                    ...guard.translations
                }
            }
        }
)

export default StargazingFormPage
