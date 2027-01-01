import { useState } from 'react'

import { GetServerSidePropsResult, NextPage } from 'next'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar } from '@/components/common'
import { FormNotFound, FormSkeleton } from '@/components/common/form-layout'
import { AstroPhotoForm, AstroPhotoFormType } from '@/components/pages/photos'
import useEntityFormPage from '@/hooks/useEntityFormPage'
import { requirePermissionSSR } from '@/utils/adminAuth'

const PhotoFormPage: NextPage<object> = () => {
    const { t } = useTranslation()
    const { id, guard, onDirtyChange, finished, finish } = useEntityFormPage()

    // The photo this form has written: the edited one, or the one just created (its file may
    // still fail to upload, and the next attempt must update it, not create another)
    const [savedId, setSavedId] = useState<string>()

    // `currentData`, not `data`: another record's form never shows the previous record meanwhile.
    // The skeleton only until the record first arrives: a save invalidates the record even when
    // it fails, and the refetch must not unmount the form with the unsaved edits
    const {
        currentData: photoData,
        isFetching: photoLoading,
        isError: photoError
    } = API.usePhotosGetItemQuery(id as string, {
        skip: !id
    })

    const [createPhoto, { error: createError, isLoading: createLoading }] = API.usePhotosPostMutation()
    const [updatePhoto, { error: updateError, isLoading: updateLoading }] = API.usePhotoPatchMutation()
    const [uploadPhoto, { error: uploadError, isLoading: uploadLoading }] = API.usePhotosPostUploadMutation()

    const handleSubmit = async (data?: AstroPhotoFormType) => {
        if (!data) {
            return
        }

        const { upload, ...fields } = data
        const photoId = savedId ?? id

        const result = photoId ? await updatePhoto({ ...fields, id: photoId }) : await createPhoto(fields)

        if (result.error) {
            return
        }

        const targetId = photoId ?? (result.data as ApiModel.Photo | undefined)?.id

        if (!targetId) {
            return
        }

        setSavedId(targetId)

        // The file goes after the photo itself: it is stored under the photo's id
        if (upload) {
            const fileData = new FormData()
            fileData.append('id', targetId)
            fileData.append('file', upload)

            const uploaded = await uploadPhoto(fileData)

            if (uploaded.error) {
                return
            }
        }

        finish(`/photos/${targetId}`)
    }

    // Back where the editor came from: the photo's page, or the gallery for a new one
    const handleCancel = () => guard.navigate(id ? `/photos/${id}` : '/photos')

    const currentPageTitle = id
        ? t('pages.photos-form.edit-title', 'Редактирование фотографии')
        : t('pages.photos-form.add-title', 'Добавление фотографии')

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
                        link: '/photos',
                        text: t('menu.astrophoto', 'Астрофото')
                    }
                ]}
            />

            {id && !photoData && photoError ? (
                <FormNotFound
                    title={t('pages.photos-form.not-found-title', 'Фотография не найдена')}
                    backHref={'/photos'}
                    backLabel={t('pages.photos-form.back-to-gallery', 'Вернуться к астрофото')}
                >
                    {t(
                        'pages.photos-form.not-found',
                        'Такой фотографии нет в архиве — возможно, она удалена или в ссылке ошибка.'
                    )}
                </FormNotFound>
            ) : id && !photoData && photoLoading ? (
                <FormSkeleton />
            ) : (
                <AstroPhotoForm
                    disabled={createLoading || updateLoading || uploadLoading || finished}
                    initialData={photoData}
                    error={createError || updateError || uploadError}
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
            const guard = await requirePermissionSSR(store, context, ApiModel.Permission.PHOTOS_MANAGE, '/photos', [
                'translation',
                'photos'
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

export default PhotoFormPage
