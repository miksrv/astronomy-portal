import { Button } from 'simple-react-ui-kit'

import { GetStaticPropsResult, NextPage } from 'next'
import Head from 'next/head'
import { useTranslation } from 'next-i18next/pages'
import { serverSideTranslations } from 'next-i18next/pages/serverSideTranslations'
import { generateNextSeo } from 'next-seo/pages'

// Static (getStaticProps only): Next serves it when a server render throws, e.g. on an API outage
const Error500Page: NextPage = () => {
    const { t } = useTranslation()

    return (
        <main>
            <Head>
                {generateNextSeo({
                    noindex: true,
                    nofollow: true,
                    title: t('pages.500.title', 'Ошибка 500 - Сервер временно недоступен'),
                    description: t(
                        'pages.500.description',
                        'Что-то пошло не так на нашей стороне.\nПопробуйте обновить страницу через пару минут.'
                    )
                })}
            </Head>
            <div className={'errorPage'}>
                <h1>{t('pages.404.heading', 'Хьюстон, у нас проблема')}</h1>
                <h2>{t('pages.500.subheading', 'Сервер временно недоступен')}</h2>
                <p>
                    {t(
                        'pages.500.description',
                        'Что-то пошло не так на нашей стороне.\nПопробуйте обновить страницу через пару минут.'
                    )}
                </p>
                <Button
                    link={'/'}
                    mode={'primary'}
                    label={t('common.go-to-home-page', 'На главную')}
                />
            </div>
        </main>
    )
}

export const getStaticProps = async ({ locale }: { locale?: string }): Promise<GetStaticPropsResult<object>> => {
    const translations = await serverSideTranslations(locale ?? 'ru', ['translation'])

    return {
        props: {
            ...translations
        }
    }
}

export default Error500Page
