import { useMemo } from 'react'
import { Controller } from 'react-hook-form'
import { Input, TextArea } from 'simple-react-ui-kit'

import { GetServerSidePropsResult, NextPage } from 'next'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, ApiType, HOST_IMG, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar, useUnsavedChangesGuard } from '@/components/common'
import { FormGrid } from '@/components/common/form-layout'
import { CampaignForm, createMailingSchema, MailingFormValues } from '@/components/pages/mailing'
import { useCampaignForm } from '@/hooks/useCampaignForm'
import { requirePermissionSSR } from '@/utils/adminAuth'

const MailingFormPage: NextPage<object> = () => {
    const { t } = useTranslation()
    const router = useRouter()

    const id = typeof router.query.id === 'string' ? router.query.id : undefined

    const schema = useMemo(() => createMailingSchema(t), [t])

    const campaign = useCampaignForm<
        ApiModel.Mailing,
        MailingFormValues,
        ApiModel.CreateMailingRequest,
        ApiModel.UpdateMailingRequest,
        ApiType.Mailings.ResMailingUpload
    >({
        id,
        redirectPath: '/admin/mailing',
        schema,
        defaultValues: { audience: 'all', subject: '', content: '' },
        toValues: (item) => ({ subject: item.subject, content: item.content }),
        toPayload: (values) => ({ subject: values.subject, content: values.content }),
        useGetItemQuery: API.useMailingGetItemQuery,
        useGetAudiencesQuery: API.useMailingGetAudiencesQuery,
        useCreateMutation: API.useMailingCreateMutation,
        useUpdateMutation: API.useMailingUpdateMutation,
        useUploadMutation: API.useMailingUploadImageMutation,
        useTestSendMutation: API.useMailingTestSendMutation,
        useLaunchMutation: API.useMailingLaunchMutation,
        uploadFieldName: 'upload',
        getMediaUrl: (item) => (item.image ? `${HOST_IMG}${item.image}` : undefined),
        getUploadedUrl: (data) => `${HOST_IMG}${data.image}`
    })

    const { control } = campaign.form

    // Leaving with unsaved changes asks first
    const guard = useUnsavedChangesGuard(campaign.isDirty)

    const pageTitle = id
        ? t('pages.mailing.edit-campaign', 'Редактировать рассылку')
        : t('pages.mailing.create', 'Новая рассылка')

    return (
        <AppLayout
            title={pageTitle}
            noindex={true}
            nofollow={true}
        >
            <AppToolbar
                title={pageTitle}
                currentPage={pageTitle}
                links={[{ link: '/admin/mailing', text: t('pages.mailing.title', 'Рассылки') }]}
            />

            <CampaignForm
                campaign={campaign}
                texts={{
                    imageTitle: t('pages.mailing.field-attachment', 'Изображение письма'),
                    testSent: t('pages.mailing.test-send-success', 'Тестовое письмо отправлено'),
                    launchConfirm: t('pages.mailing.launch-confirm', 'Вы уверены? Письма будут отправлены участникам.')
                }}
            >
                <FormGrid columns={1}>
                    <Controller
                        name={'subject'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <Input
                                {...field}
                                required={true}
                                size={'medium'}
                                label={t('pages.mailing.field-subject', 'Тема письма')}
                                error={fieldState.error?.message}
                            />
                        )}
                    />

                    <Controller
                        name={'content'}
                        control={control}
                        render={({ field, fieldState }) => (
                            <TextArea
                                {...field}
                                required={true}
                                size={'medium'}
                                autoResize={true}
                                label={t('pages.mailing.field-content', 'Содержимое письма')}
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
            const guard = await requirePermissionSSR(store, context, ApiModel.Permission.MAILINGS_MANAGE, '/', [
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

export default MailingFormPage
