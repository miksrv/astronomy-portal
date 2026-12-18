import React from 'react'
import { Controller } from 'react-hook-form'
import { Button, Dialog, Message, Select } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { FormActions, FormLayout, FormSection } from '@/components/common/form-layout'
import { ImageUploadField } from '@/components/common/image-upload-field'
import type { CampaignFormState } from '@/hooks/useCampaignForm'
import { getErrorMessage } from '@/utils/errors'

import styles from './styles.module.sass'

interface CampaignFormTexts {
    /** The image's group: "Изображение письма", "Иконка уведомления" */
    imageTitle: string
    /** What the test sends, once sent */
    testSent: string
    /** The confirmation of the launch: who gets what */
    launchConfirm: string
}

interface CampaignFormProps {
    /** `useCampaignForm`'s state */
    campaign: CampaignFormState
    texts: CampaignFormTexts
    /** The campaign's own fields (subject and text, title, body and link) */
    children?: React.ReactNode
}

/**
 * The editor of a campaign (a mailing, a push notification): the audience, the campaign's own
 * fields, its image and the draft → test → launch actions. A launch sends what is saved, so it
 * waits until nothing differs from the saved draft.
 */
export const CampaignForm: React.FC<CampaignFormProps> = ({ campaign, texts, children }) => {
    const { t, i18n } = useTranslation()

    const disabled = !campaign.isDraft || campaign.isBusy

    const launchHint = !campaign.currentId
        ? t('components.pages.mailing.campaign-form.launch-save-first', 'Сначала сохраните черновик')
        : campaign.isDirty
          ? t('components.pages.mailing.campaign-form.launch-save-changes', 'Сначала сохраните изменения')
          : undefined

    return (
        <>
            <FormLayout onSubmit={campaign.handleSaveDraft}>
                {campaign.saveSuccess && (
                    <Message type={'success'}>{t('components.pages.mailing.campaign-form.saved', 'Сохранено')}</Message>
                )}

                {campaign.testSuccess && <Message type={'success'}>{texts.testSent}</Message>}

                {!!campaign.testError && (
                    <Message type={'error'}>
                        {getErrorMessage(campaign.testError) ??
                            t('components.pages.mailing.campaign-form.test-error', 'Не удалось отправить тест')}
                    </Message>
                )}

                {!!campaign.launchError && (
                    <Message type={'error'}>
                        {getErrorMessage(campaign.launchError) ??
                            t('components.pages.mailing.campaign-form.launch-error', 'Не удалось запустить')}
                    </Message>
                )}

                <FormSection
                    title={t('components.pages.mailing.campaign-form.group-audience', 'Кому')}
                    disabled={disabled}
                >
                    <Controller
                        name={'audience'}
                        control={campaign.audienceControl}
                        render={({ field, fieldState }) => (
                            <Select<string>
                                data-testid={'audience'}
                                label={t('components.pages.mailing.campaign-form.audience', 'Аудитория')}
                                loading={campaign.audiencesLoading}
                                disabled={disabled}
                                value={field.value}
                                error={fieldState.error?.message}
                                options={campaign.audiencesData?.items?.map((item) => ({
                                    key: item.type === 'event' && item.eventId ? `event_${item.eventId}` : 'all',
                                    value: `${i18n.language === 'en' ? item.labelEn : item.labelRu} (${item.count})`
                                }))}
                                onSelect={(values) => {
                                    if (values?.[0]?.key !== undefined) {
                                        field.onChange(values[0].key)
                                    }
                                }}
                            />
                        )}
                    />
                </FormSection>

                <FormSection
                    title={t('components.pages.mailing.campaign-form.group-message', 'Сообщение')}
                    disabled={disabled}
                >
                    {children}
                </FormSection>

                <FormSection
                    title={texts.imageTitle}
                    optional={true}
                    disabled={disabled}
                >
                    {campaign.currentId ? (
                        <ImageUploadField
                            id={'campaign-image'}
                            label={t('components.pages.mailing.campaign-form.upload', 'Загрузить изображение:')}
                            previewSrc={campaign.mediaUrl}
                            accept={'image/png, image/gif, image/jpeg, image/webp'}
                            hint={
                                campaign.uploadLoading
                                    ? t('components.pages.mailing.campaign-form.uploading', 'Загружается…')
                                    : undefined
                            }
                            disabled={disabled || campaign.uploadLoading}
                            onChange={campaign.handleFileChange}
                        />
                    ) : (
                        <p className={styles.hint}>
                            {t(
                                'components.pages.mailing.campaign-form.save-first-hint',
                                'Изображение можно загрузить, когда черновик сохранён'
                            )}
                        </p>
                    )}

                    {!!campaign.uploadError && (
                        <Message type={'error'}>
                            {getErrorMessage(campaign.uploadError) ??
                                t('components.pages.mailing.campaign-form.upload-error', 'Не удалось загрузить файл')}
                        </Message>
                    )}
                </FormSection>

                <FormActions error={campaign.formError}>
                    <Button
                        type={'button'}
                        mode={'secondary'}
                        label={t('components.pages.mailing.campaign-form.test-send', 'Отправить тест')}
                        disabled={disabled || !campaign.currentId || campaign.isDirty}
                        loading={campaign.testLoading}
                        tooltip={launchHint}
                        onClick={campaign.handleTestSend}
                    />

                    <Button
                        type={'submit'}
                        mode={'secondary'}
                        label={t('components.pages.mailing.campaign-form.save-draft', 'Сохранить черновик')}
                        disabled={disabled}
                        loading={campaign.saving}
                    />

                    <Button
                        type={'button'}
                        mode={'primary'}
                        label={t('components.pages.mailing.campaign-form.launch', 'Запустить')}
                        disabled={!campaign.canLaunch}
                        tooltip={launchHint}
                        onClick={() => campaign.setShowConfirm(true)}
                    />
                </FormActions>
            </FormLayout>

            <Dialog
                title={t('components.pages.mailing.campaign-form.launch-title', 'Запустить?')}
                open={campaign.showConfirm}
                showOverlay={true}
                showCloseButton={true}
                onCloseDialog={() => campaign.setShowConfirm(false)}
            >
                <p>{texts.launchConfirm}</p>
                <div className={styles.dialogActions}>
                    <Button
                        mode={'outline'}
                        label={t('common.cancel', 'Отмена')}
                        onClick={() => campaign.setShowConfirm(false)}
                    />
                    <Button
                        mode={'primary'}
                        label={t('components.pages.mailing.campaign-form.launch', 'Запустить')}
                        loading={campaign.launchLoading}
                        onClick={campaign.handleLaunchConfirm}
                    />
                </div>
            </Dialog>
        </>
    )
}
