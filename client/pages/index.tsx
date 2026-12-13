import { useEffect } from 'react'

import type { GetServerSidePropsResult, NextPage } from 'next'
import Head from 'next/head'
import { useTranslation } from 'next-i18next/pages'
import { JsonLdScript } from 'next-seo'

import { API, ApiModel, SITE_LINK, wrapper } from '@/api'
import { AppLayout } from '@/components/common'
import { MainSectionCommunity, MainSectionHero, MainSectionObservatory } from '@/components/pages/index'
import { initSSRLocale } from '@/utils/ssrLocale'

interface HomePageProps {
    photosList: ApiModel.Photo[]
    eventPhotos: ApiModel.EventMedia[]
}

const HomePage: NextPage<HomePageProps> = ({ photosList, eventPhotos }) => {
    const { t } = useTranslation()

    useEffect(() => {
        const headings = document.querySelectorAll('.animate')

        const options = {
            root: null,
            threshold: 0.1
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    setTimeout(() => entry.target.classList.add('visible'), 400)
                    observer.unobserve(entry.target)
                }
            })
        }, options)

        headings.forEach((heading) => {
            observer.observe(heading)
        })

        return () => observer.disconnect()
    }, [])

    const websiteSchema = {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Смотри на звёзды',
        // Spellings people search the brand by (see Search Console) — helps the site name in results
        alternateName: ['Смотри на звезды', 'смотриназвёзды.рф', 'Look at the Stars'],
        url: SITE_LINK,
        inLanguage: ['ru', 'en'],
        potentialAction: {
            '@type': 'SearchAction',
            target: {
                '@type': 'EntryPoint',
                urlTemplate: `${SITE_LINK}objects?search={search_term_string}`
            },
            'query-input': 'required name=search_term_string'
        }
    }

    return (
        <AppLayout
            noTopMargin={true}
            canonical={''}
            noBrandSuffix={true}
            title={t('pages.index.seo-title', 'Смотри на звёзды — астровыезды, обсерватория и астрофото в Оренбурге')}
            description={t(
                'pages.index.description',
                'Астровыезды за город с телескопами, тротуарная астрономия, любительская обсерватория и астрофото галактик и туманностей — проект «Смотри на звёзды» в Оренбурге.'
            )}
            openGraph={{
                images: [{ url: '/images/og-index.jpg', width: 1200, height: 630 }]
            }}
        >
            <Head>
                {/* The hero background is a CSS image (MainSectionHero): the browser only finds
                    it after the stylesheet, so it is announced here as the first-screen image */}
                <link
                    rel={'preload'}
                    as={'image'}
                    href={'/images/index-hero.webp'}
                    fetchPriority={'high'}
                />
            </Head>
            <JsonLdScript
                scriptKey={'website'}
                data={websiteSchema}
            />
            <MainSectionHero photos={eventPhotos} />
            <MainSectionCommunity />
            <MainSectionObservatory photos={photosList} />
        </AppLayout>
    )
}

export const getServerSideProps = wrapper.getServerSideProps(
    (store) =>
        async (context): Promise<GetServerSidePropsResult<HomePageProps>> => {
            // Public page: nginx caches the guest HTML for a short while (config/nginx.conf)
            context.res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600')

            const { translations } = await initSSRLocale(store, context)

            // Independent of each other: one round trip to the API instead of two
            const [{ data: photos }, { data: eventPhotosData }] = await Promise.all([
                store.dispatch(API.endpoints?.photosGetList.initiate({ limit: 3, order: 'rand' })),
                store.dispatch(API.endpoints?.eventGetMediaList.initiate({ limit: 4, order: 'rand' }))
            ])

            // The numbers of the project are in the HTML, not 0 until the page loads them
            const [{ isError: isStargazingError }, { isError: isObservatoryError }] = await Promise.all([
                store.dispatch(API.endpoints?.statisticGetStargazing.initiate()),
                store.dispatch(API.endpoints?.statisticGetObservatory.initiate())
            ])

            await Promise.all(store.dispatch(API.util.getRunningQueriesThunk()))

            // An API outage renders empty galleries or zero numbers: that must not be cached for everyone
            if (!photos || !eventPhotosData || isStargazingError || isObservatoryError) {
                context.res.setHeader('Cache-Control', 'no-store')
            }

            return {
                props: {
                    ...translations,
                    photosList: photos?.items || [],
                    eventPhotos: eventPhotosData?.items || []
                }
            }
        }
)

export default HomePage
