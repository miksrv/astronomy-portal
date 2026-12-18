import { useMemo } from 'react'
import { Controller } from 'react-hook-form'
import { Input, TextArea } from 'simple-react-ui-kit'

import { GetServerSidePropsResult, NextPage } from 'next'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, ApiType, HOST_IMG, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar, useUnsavedChangesGuard } from '@/components/common'
import { FormGrid } from '@/components/common/form-layout'
import { CampaignForm, createPushSchema, PushFormValues } from '@/components/pages/mailing'
import { useCampaignForm } from '@/hooks/useCampaignForm'
import { requirePermissionSSR } from '@/utils/adminAuth'

const PushNotificationFormPage: NextPage<object> = () => {
    const { t } = useTranslation()
    const router = useRouter()

    const id = typeof router.query.id === 'string' ? router.query.id : undefined

    const schema = useMemo(() => createPushSchema(t), [t])

    const campaign = useCampaignForm<
        ApiModel.PushNotification,
        PushFormValues,
        ApiModel.CreatePushNotificationRequest,
        ApiModel.UpdatePushNotificationRequest,
        ApiType.Push.ResPushUpload
    >({
        id,
        redirectPath: '/admin/push-notifications',
        schema,
        defaultValues: { audience: 'all', title: '', body: '', url: '' },
        toValues: (item) => ({ title: item.title, body: item.body, url: item.url ?? '' }),
        // An emptied link is sent as null: left out, the stored one would stay
        toPayload: (values) => ({ title: values.title, body: values.body, url: values.url || null }),
        useGetItemQuery: API.usePushNotificationGetItemQuery,
        useGetAudiencesQuery: API.usePushNotificationGetAudiencesQuery,
        useCreateMutation: API.usePushNotificationCreateMutation,
        useUpdateMutation: API.usePushNotificationUpdateMutation,
        useUploadMutation: API.usePushNotificationUploadIconMutation,
        useTestSendMutation: API.usePushNotificationTestSendMutation,
        useLaunchMutation: API.usePushNotificationLaunchMutation,
        uploadFieldName: 'image',
        getMediaUrl: (item) => (item.icon ? `${HOST_IMG}${item.icon}` : undefined),
        getUploadedUrl: (data) => `${HOST_IMG}${data.icon}`
    })

    const { control } = campaign.form

    // Leaving with unsaved changes asks first
    const guard = useUnsavedChangesGuard(campaign.isDirty)

    const pageTitle = id
        ? t('pages.push-notifications.edit-campaign', 'Редактировать уведомление')
        : t('pages.push-notifications.create', 'Новое уведомление')

    return (
        <AppLayout
            title={pageTitle}
            noindex={true}
            nofollow={true}
        >
            <AppToolbar
                title={pageTitle}
                currentPage={pageTitle}
                links={[
                    { link: '/admin/push-notifications', text: t('pages.push-notifications.title', 'Push-уведомления') }
                ]}
            />

            <CampaignForm
                campaign={campaign}
                texts={{
                    imageTitle: t('pages.push-notifications.field-icon', 'Иконка уведомления'),
                    testSent: t('pages.push-notifications.test-send-success', 'Тестовое уведомление отправлено'),
                    launchConfirm: t(
                        'pages.push-notifications.launch-confirm',
                        'Вы уверены? Push-уведомления будут отправлены подписчикам.'
                    )
                }}
            >
                <FormGrid columns={1}>
                    <Controller
                        name={'title'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <Input
                                {...field}
                                required={true}
                                size={'medium'}
                                label={t('pages.push-notifications.field-title', 'Заголовок уведомления')}
                                error={fieldState.error?.message}
                            />
                        )}
                    />

                    <Controller
                        name={'body'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <TextArea
                                {...field}
                                required={true}
                                size={'medium'}
                                autoResize={true}
                                label={t('pages.push-notifications.field-body', 'Текст уведомления')}
                                error={fieldState.error?.message}
                            />
                        )}
                    />

                    <Controller
                        name={'url'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <Input
                                {...field}
                                size={'medium'}
                                type={'url'}
                                inputMode={'url'}
                                label={t('pages.push-notifications.field-url', 'Ссылка при клике')}
                                error={fieldState.error?.message}
                            />
                        )}
                    />
                </FormGrid>
            </CampaignForm>

            {guard.dialog}

            <AppFooter />
        </AppLayout>
    )
}

export const getServerSideProps = wrapper.getServerSideProps(
    (store) =>
        async (context): Promise<GetServerSidePropsResult<object>> => {
            const guard = await requirePermissionSSR(store, context, ApiModel.Permission.PUSH_MANAGE, '/', [
                'translation',
                'admin'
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

export default PushNotificationFormPage
