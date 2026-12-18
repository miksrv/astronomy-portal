import { useEffect, useState } from 'react'
import { Message, Skeleton } from 'simple-react-ui-kit'

import { GetServerSidePropsResult, NextPage } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'

import { API, ApiModel, useAppSelector, wrapper } from '@/api'
import { AppFooter, AppLayout, AppToolbar } from '@/components/common'
import { JobDetails, JobStatusBadge, useJobActions } from '@/components/pages/observatory'
import { formatDate, isFinal } from '@/components/pages/observatory/telescope-jobs/utils'
import { TELESCOPE_JOBS_ENABLED } from '@/utils/constants'
import { getErrorStatus } from '@/utils/errors'
import { hasPermission } from '@/utils/permissions'
import { initSSRLocale } from '@/utils/ssrLocale'

import styles from '../styles.module.sass'

/** A job on its way through the observatory is asked for again at this pace */
const POLLING_MS = 120_000

/**
 * /observatory/jobs/:id — one telescope job: the target's facts beside the star map and its
 * altitude tonight, then the plan per filter with the frames captured. The author
 * cancels it and a manager reviews and manages it in the "⋯" menu of the header.
 *
 * Loaded in the browser: a rejected or cancelled job is visible to its author and managers only,
 * and the server side renders without the visitor's session.
 */
const TelescopeJobPage: NextPage = () => {
    const { t, i18n } = useTranslation()
    const router = useRouter()
    const id = typeof router.query.id === 'string' ? router.query.id : undefined

    const user = useAppSelector((state) => state.auth.user)
    const manager = hasPermission(user, ApiModel.Permission.TELESCOPE_MANAGE)

    // A final job changes no more: only one still on its way is asked for again
    const [settled, setSettled] = useState(false)
    const {
        data: job,
        error,
        isFetching,
        isLoading
    } = API.useTelescopeGetJobQuery(id ?? '', {
        pollingInterval: settled ? 0 : POLLING_MS,
        skip: !id,
        skipPollingIfUnfocused: true
    })
    const final = !!job && isFinal(job.status)

    useEffect(() => {
        setSettled(final)
    }, [final])

    const { actions, dialogs } = useJobActions(job, manager, isFetching)

    const jobsTitle = t('pages.observatory.jobs.title', 'Задания телескопа')
    const title = job ? job.targetName : t('pages.observatory.job.title', 'Задание телескопа')
    // The browser's tab and search results: what the page is, not only the target's name
    const pageTitle = job
        ? t('pages.observatory.job.title-named', 'Задание телескопа: {{name}}', { name: job.targetName })
        : t('pages.observatory.job.title', 'Задание телескопа')
    const notFound = getErrorStatus(error) === 404

    return (
        <AppLayout
            canonical={id ? `observatory/jobs/${id}` : undefined}
            // Loaded in the browser: the server HTML is the same empty shell for every id, and a
            // missing job is a 200 "not found" - so the page stays out of the index
            noindex={true}
            title={pageTitle}
            description={t(
                'pages.observatory.job.description',
                'Задание для телескопа обсерватории «Смотри на звёзды»: объект, план съёмки по фильтрам, видимость и ход съёмки.'
            )}
        >
            <AppToolbar
                title={title}
                currentPage={title}
                links={[
                    { link: '/observatory', text: t('menu.observatory', 'Обсерватория') },
                    { link: '/observatory/jobs', text: jobsTitle }
                ]}
                actions={actions}
                titleAside={
                    job ? (
                        <span className={styles.jobLead}>
                            <JobStatusBadge job={job} />
                            <span className={styles.jobLeadMeta}>
                                {t(
                                    'components.pages.observatory.telescope-jobs.lead-sent',
                                    '{{author}} · отправлено {{date}}',
                                    {
                                        author: job.author?.name ?? '',
                                        date: formatDate(job.createdAt, i18n.language)
                                    }
                                )}
                                {job.repeatedAt &&
                                    ` · ${t(
                                        'components.pages.observatory.telescope-jobs.lead-repeated',
                                        'повторено {{date}}',
                                        {
                                            date: formatDate(job.repeatedAt, i18n.language)
                                        }
                                    )}`}
                                {manager &&
                                    ` · ${t(
                                        'components.pages.observatory.telescope-jobs.priority-value',
                                        'приоритет {{value}}',
                                        {
                                            value: job.priority > 0 ? `+${job.priority}` : job.priority
                                        }
                                    )}`}
                            </span>
                        </span>
                    ) : undefined
                }
            />

            {job ? (
                <JobDetails job={job} />
            ) : isLoading || !id ? (
                <Skeleton
                    className={styles.jobSkeleton}
                    aria-hidden={true}
                />
            ) : (
                <Message type={notFound ? 'warning' : 'error'}>
                    {notFound
                        ? t(
                              'components.pages.observatory.telescope-jobs.not-found',
                              'Задание не найдено: его удалили, или оно видно только автору.'
                          )
                        : t(
                              'components.pages.observatory.telescope-jobs.load-failed',
                              'Не удалось загрузить задание.'
                          )}{' '}
                    <Link href={'/observatory/jobs'}>
                        {t('components.pages.observatory.telescope-jobs.back-to-list', 'Все задания →')}
                    </Link>
                </Message>
            )}

            {dialogs}

            <AppFooter />
        </AppLayout>
    )
}

export const getServerSideProps = wrapper.getServerSideProps(
    (store) =>
        async (context): Promise<GetServerSidePropsResult<object>> => {
            if (!TELESCOPE_JOBS_ENABLED) {
                return { notFound: true }
            }

            const { translations } = await initSSRLocale(store, context, ['translation', 'observatory', 'starmap'])

            return {
                props: {
                    ...translations
                }
            }
        }
)

export default TelescopeJobPage
