import { useCallback, useEffect, useState } from 'react'

import { GetServerSidePropsResult, NextPage } from 'next'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar, useUnsavedChangesGuard } from '@/components/common'
import { FormSkeleton } from '@/components/common/form-layout'
import { AstroPhotoForm, AstroPhotoFormType } from '@/components/pages/photos'
import { requirePermissionSSR } from '@/utils/adminAuth'

const PhotoFormPage: NextPage<object> = () => {
    const router = useRouter()

    const id = typeof router.query.id === 'string' ? router.query.id : undefined
    const { t } = useTranslation()

    // The photo this form has written: the edited one, or the one just created (its file may
    // still fail to upload, and the next attempt must update it, not create another)
    const [savedId, setSavedId] = useState<string>()
    const [saved, setSaved] = useState(false)
    const [dirty, setDirty] = useState(false)

    const { data: photoData, isLoading: photoLoading } = API.usePhotosGetItemQuery(id as string, {
        skip: !id
    })

    const [createPhoto, { error: createError, isLoading: createLoading }] = API.usePhotosPostMutation()
    const [updatePhoto, { error: updateError, isLoading: updateLoading }] = API.usePhotoPatchMutation()
    const [uploadPhoto, { error: uploadError, isLoading: uploadLoading }] = API.usePhotosPostUploadMutation()

    // Leaving with unsaved changes asks first; the redirect after a save doesn't
    const guard = useUnsavedChangesGuard(dirty && !saved)

    const handleSubmit = async (data?: AstroPhotoFormType) => {
        if (!data) {
            return
        }

        const { upload, ...fields } = data
        const photoId = savedId ?? fields.id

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

        setSaved(true)
    }

    // Back where the editor came from: the photo's page, or the gallery for a new one
    const handleCancel = () => guard.navigate(id ? `/photos/${id}` : '/photos')

    const handleDirtyChange = useCallback((value: boolean) => setDirty(value), [])

    useEffect(() => {
        if (saved && savedId) {
            void router.push(`/photos/${savedId}`)
        }
    }, [saved, savedId])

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

            {id && photoLoading ? (
                <FormSkeleton />
            ) : (
                <AstroPhotoForm
                    disabled={createLoading || updateLoading || uploadLoading || saved}
                    initialData={photoData}
                    error={createError || updateError || uploadError}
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
