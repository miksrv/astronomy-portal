import { GetServerSidePropsResult, NextPage } from 'next'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar } from '@/components/common'
import { FormNotFound, FormSkeleton } from '@/components/common/form-layout'
import { AstroObjectForm, AstroObjectFormType } from '@/components/pages/objects'
import useEntityFormPage from '@/hooks/useEntityFormPage'
import { requirePermissionSSR } from '@/utils/adminAuth'
import { formatObjectName } from '@/utils/strings'

const ObjectFormPage: NextPage<object> = () => {
    const { t } = useTranslation()
    const { id, guard, onDirtyChange, finished, finish } = useEntityFormPage()

    // `currentData`, not `data`: another record's form never shows the previous record meanwhile.
    // The skeleton only until the record first arrives: a save invalidates the record even when
    // it fails, and the refetch must not unmount the form with the unsaved edits
    const {
        currentData: objectData,
        isFetching: objectLoading,
        isError: objectError
    } = API.useObjectsGetItemQuery(id as string, {
        skip: !id
    })

    const [createObject, { error: createError, isLoading: createLoading }] = API.useObjectsPostMutation()
    const [updateObject, { error: updateError, isLoading: updateLoading }] = API.useObjectsPatchMutation()

    const handleSubmit = async (formData?: AstroObjectFormType) => {
        if (!formData) {
            return
        }

        const result = id ? await updateObject(formData) : await createObject(formData)

        if (!result.error) {
            finish(`/objects/${formData.name}`)
        }
    }

    // Back where the editor came from: the object's page, or the catalog for a new one
    const handleCancel = () => guard.navigate(id ? `/objects/${id}` : '/objects')

    const currentPageTitle = id
        ? t('pages.objects-form.edit-title', 'Редактирование {{name}}', { name: formatObjectName(id) })
        : t('pages.objects-form.add-title', 'Добавление объекта')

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
                        link: '/objects',
                        text: t('menu.objects', 'Объекты')
                    },
                    ...(id && objectData ? [{ link: `/objects/${id}`, text: formatObjectName(id) }] : [])
                ]}
            />

            {id && !objectData && objectError ? (
                <FormNotFound
                    title={t('pages.objects-form.not-found-title', 'Объект не найден')}
                    backHref={'/objects'}
                    backLabel={t('pages.objects-form.back-to-catalog', 'Вернуться к объектам')}
                >
                    {t(
                        'pages.objects-form.not-found',
                        'Объекта {{name}} нет в каталоге — возможно, он удалён или в ссылке ошибка.',
                        { name: formatObjectName(id) }
                    )}
                </FormNotFound>
            ) : id && !objectData && objectLoading ? (
                <FormSkeleton height={960} />
            ) : (
                <AstroObjectForm
                    disabled={createLoading || updateLoading || finished}
                    initialData={objectData}
                    error={createError || updateError}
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
            const guard = await requirePermissionSSR(store, context, ApiModel.Permission.OBJECTS_MANAGE, '/objects', [
                'translation',
                'objects',
                'starmap'
            ])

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

export default ObjectFormPage
