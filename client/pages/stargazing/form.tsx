import { GetServerSidePropsResult, NextPage } from 'next'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar } from '@/components/common'
import { FormNotFound, FormSkeleton } from '@/components/common/form-layout'
import { EventForm, EventFormType } from '@/components/pages/stargazing'
import useEntityFormPage from '@/hooks/useEntityFormPage'
import { requirePermissionSSR } from '@/utils/adminAuth'

const StargazingFormPage: NextPage<object> = () => {
    const { t } = useTranslation()
    const { id, guard, onDirtyChange, finished, finish } = useEntityFormPage()

    // `currentData`, not `data`: another record's form never shows the previous record meanwhile.
    // The skeleton only until the record first arrives: a save invalidates the record even when
    // it fails, and the refetch must not unmount the form with the unsaved edits
    const {
        currentData: eventData,
        isFetching: eventLoading,
        isError: eventError
    } = API.useEventGetItemQuery(id as string, {
        skip: !id
    })

    const [createEvent, { error: createError, isLoading: createLoading }] = API.useEventCreatePostMutation()
    const [patchEvent, { error: patchError, isLoading: patchLoading }] = API.useEventPatchMutation()
    const [updateCover, { error: coverError, isLoading: coverLoading }] = API.useEventUpdateCoverMutation()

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
                finish(`/stargazing/${id}`)
            }

            return
        }

        const createData = new FormData()

        // An empty optional field is left out: the API reads every sent value
        Object.entries(fields).forEach(([key, value]) => {
            if (value != null && value !== '') {
                createData.append(key, String(value))
            }
        })

        if (upload instanceof File) {
            createData.append('upload', upload)
        }

        const result = await createEvent(createData)

        if (!result.error && result.data && 'id' in result.data) {
            finish(`/stargazing/${result.data.id}`)
        }
    }

    // Back where the editor came from: the event's page, or the list for a new one
    const handleCancel = () => guard.navigate(id ? `/stargazing/${id}` : '/stargazing')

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

            {id && !eventData && eventError ? (
                <FormNotFound
                    title={t('pages.stargazing.form-not-found-title', 'Астровыезд не найден')}
                    backHref={'/stargazing'}
                    backLabel={t('pages.stargazing.back-to-list', 'Вернуться к астровыездам')}
                >
                    {t(
                        'pages.stargazing.form-not-found',
                        'Такого астровыезда нет — возможно, он удалён или в ссылке ошибка.'
                    )}
                </FormNotFound>
            ) : id && !eventData && eventLoading ? (
                <FormSkeleton />
            ) : (
                <EventForm
                    disabled={createLoading || patchLoading || coverLoading || finished}
                    initialData={eventData}
                    error={createError || patchError || coverError}
                    onSubmit={handleSubmit}
                    onCancel={handleCancel}
                    onDirtyChange={onDirtyChange}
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
