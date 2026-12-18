import { useEffect, useState } from 'react'
import { getCookie } from 'cookies-next'
import { Button } from 'simple-react-ui-kit'

import { GetServerSidePropsResult, NextPage } from 'next'
import dynamic from 'next/dynamic'
import { useTranslation } from 'next-i18next/pages'
import { JsonLdScript } from 'next-seo'

import { API, ApiModel, useAppSelector, wrapper } from '@/api'
import { setSSRToken } from '@/api/authSlice'
import { hosts } from '@/api/constants'
import { AppFooter, AppLayout, AppToolbar, PhotoGallery, PhotoLightbox } from '@/components/common'
import { RatingSummary } from '@/components/common/review-card/RatingSummary'
import {
    EventItemData,
    EventMediaFilter,
    EventNavItem,
    EventPrevNextNav,
    EventReviews,
    getAdjacentEvents
} from '@/components/pages/stargazing'
import { PHOTOS_PAGE_SIZE, REVIEWS_PAGE_SIZE } from '@/utils/constants'
import { getErrorStatus } from '@/utils/errors'
import { buildEventJsonLd } from '@/utils/eventJsonLd'
import { createFullMediaUrl, createPreviewMediaUrl } from '@/utils/eventMedia'
import { hasPermission } from '@/utils/permissions'
import { NO_STORE, removeSSRQueryCache, setPageCacheControl } from '@/utils/ssrCache'
import { initSSRLocale } from '@/utils/ssrLocale'
import { removeMarkdown, sliceText } from '@/utils/strings'

import styles from '../styles.module.sass'

// Admin-only, dynamically imported so it never enters the bundle for regular visitors.
const EventMediaUploadDialog = dynamic(
    () => import('@/components/pages/stargazing/event-media-upload-dialog').then((mod) => mod.EventMediaUploadDialog),
    { ssr: false }
)

interface StargazingItemPageProps {
    eventId: string
    event: ApiModel.Event | null
    prevEvent: EventNavItem | null
    nextEvent: EventNavItem | null
}

const StargazingItemPage: NextPage<StargazingItemPageProps> = ({ eventId, event, prevEvent, nextEvent }) => {
    const { t, i18n } = useTranslation()

    const user = useAppSelector((state) => state.auth.user)

    // Counted here, once the page is open in a browser, not by the server render
    const [postView] = API.useEventPostViewMutation()

    useEffect(() => {
        if (eventId) {
            void postView(eventId)
        }
    }, [eventId, postView])

    const [isUploadDialogOpen, setIsUploadDialogOpen] = useState<boolean>(false)
    const [selectedPhotographer, setSelectedPhotographer] = useState<string | undefined>(undefined)
    const [showLightbox, setShowLightbox] = useState<boolean>(false)
    const [mediaIndex, setMediaIndex] = useState<number>()

    // Only the first PHOTOS_PAGE_SIZE media items are fetched up front - an
    // event can have up to ~400, and this is also what lets that first page be
    // present in the SSR HTML (and JSON-LD) instead of only appearing after
    // client-side hydration. "Смотреть все" (below) bumps this straight to the
    // full total and re-fetches everything in one request, rather than
    // growing the grid in batches while scrolling - simpler, and it avoids the
    // grid visibly shifting mid-scroll; the one-time cost of laying out the
    // rest at once only happens on a deliberate click, not while casually
    // scrolling.
    const [pageLimit, setPageLimit] = useState(PHOTOS_PAGE_SIZE)

    // Reset back to the first, unfiltered page whenever the event itself
    // changes, so state from a previous event id can't leak in across a
    // client-side (non-full-reload) navigation.
    useEffect(() => {
        setPageLimit(PHOTOS_PAGE_SIZE)
        setSelectedPhotographer(undefined)
    }, [eventId])

    // Switching the photographer filter swaps the underlying (server-side
    // filtered) list entirely - back to the first page for the new filter,
    // rather than keeping "show all" carried over from a different photographer.
    useEffect(() => {
        setPageLimit(PHOTOS_PAGE_SIZE)
    }, [selectedPhotographer])

    const title = event?.title || t('menu.stargazing', 'Астровыезды')

    const coverImageUrl =
        event?.coverFileName && event?.coverFileExt
            ? `${hosts.stargazing}${event.id}/${event.coverFileName}.${event.coverFileExt}`
            : undefined

    // Same query args as the SSR prefetch below - the first page (no
    // photographer filter) matches exactly what getServerSideProps dispatched,
    // so this reuses that cached result with no extra request or loading
    // flash. Clicking "Смотреть все" (below) just re-requests this same query
    // with a bigger `limit` - a distinct, one-shot cache entry, not a growing
    // one.
    const { data: mediaData, isFetching: isMediaFetching } = API.useEventGetMediaListQuery({
        eventId,
        limit: pageLimit,
        photographer: selectedPhotographer
    })

    const mediaItems = mediaData?.items ?? []
    const totalMedia = mediaData?.total ?? 0
    const hasMoreMedia = mediaItems.length < totalMedia
    const isInitialMediaLoading = isMediaFetching && mediaItems.length === 0
    // Always the event's full, unfiltered photographer list (see the backend's
    // `Events::media()`) - so the filter chips and upload dialog autocomplete
    // aren't missing anyone whose media happens to live outside the currently
    // loaded/filtered page.
    const photographers = mediaData?.photographers
    const isLoadingAllMedia = isMediaFetching && pageLimit > PHOTOS_PAGE_SIZE

    // Same query args as the SSR prefetch below and `EventReviews` itself, so this
    // reuses the cached first page instead of firing an extra request.
    const { data: reviewsData } = API.useCommentsGetListQuery({
        entityId: eventId,
        entityType: 'event',
        limit: REVIEWS_PAGE_SIZE,
        offset: 0
    })

    const eventJsonLd = event
        ? buildEventJsonLd(
              event,
              i18n.language,
              reviewsData
                  ? { items: reviewsData.items, summary: reviewsData.summary, total: reviewsData.total }
                  : undefined
          )
        : null

    // Rich, unique per-item text - used as the `<img alt>` on both the
    // gallery thumbnails and the lightbox (accessibility/SEO), independent of
    // whatever's shown in the lightbox's on-screen caption below. Worded per
    // media type: telling a screen-reader user a video is a "фото" misstates
    // what the item actually is.
    const getMediaCaption = (media: ApiModel.EventMedia, index: number): string => {
        if (media.mediaType === 'video') {
            return media.photographer
                ? t('pages.stargazing.video-caption-with-author', '{{eventTitle}} — видео от {{author}}', {
                      author: media.photographer,
                      eventTitle: title
                  })
                : t('pages.stargazing.video-caption', '{{eventTitle}} (Видео №{{number}})', {
                      eventTitle: title,
                      number: index + 1
                  })
        }

        return media.photographer
            ? t('pages.stargazing.photo-caption-with-photographer', '{{eventTitle}} — фото от {{photographer}}', {
                  eventTitle: title,
                  photographer: media.photographer
              })
            : t('pages.stargazing.photo-caption', '{{eventTitle}} (Фото №{{number}})', {
                  eventTitle: title,
                  number: index + 1
              })
    }

    const handleCloseLightbox = () => {
        setShowLightbox(false)
    }

    const handleMediaClick = (index: number) => {
        setMediaIndex(index)
        setShowLightbox(true)
    }

    const handleShowAllMedia = () => {
        if (isLoadingAllMedia || !totalMedia) {
            return
        }

        setPageLimit(totalMedia)
    }

    return (
        <AppLayout
            canonical={`stargazing/${event?.id}`}
            title={title}
            description={sliceText(removeMarkdown(event?.content || ''), 160)}
            openGraph={{
                type: 'article',
                images: coverImageUrl ? [{ url: coverImageUrl }] : undefined
            }}
        >
            <JsonLdScript
                scriptKey={'stargazing-event'}
                data={eventJsonLd}
            />
            <AppToolbar
                title={title}
                currentPage={event?.title}
                links={[
                    {
                        link: '/stargazing',
                        text: t('menu.stargazing', 'Астровыезды')
                    }
                ]}
                actions={[
                    {
                        key: 'upload-media',
                        icon: 'Photo',
                        label: t('pages.stargazing.upload-media-button', 'Загрузить медиа'),
                        disabled: isUploadDialogOpen,
                        onClick: () => setIsUploadDialogOpen(true),
                        permission: ApiModel.Permission.EVENTS_GALLERY_UPLOAD
                    },
                    {
                        key: 'edit',
                        icon: 'Pencil',
                        label: t('common.edit', 'Редактировать'),
                        link: `/stargazing/form?id=${eventId}`,
                        disabled: !eventId,
                        permission: ApiModel.Permission.EVENTS_UPDATE
                    },
                    {
                        key: 'statistic',
                        icon: 'BarChart',
                        label: t('components.pages.stargazing.event-upcoming.statistic', 'Статистика'),
                        link: `/stargazing/${eventId}/statistic`,
                        disabled: !eventId,
                        permission: ApiModel.Permission.EVENTS_STATISTIC
                    }
                ]}
            />

            <EventItemData
                title={title}
                event={event || undefined}
            />

            <h2 className={styles.sectionTitle}>
                {t('pages.stargazing.photos-from-stargazing', 'Фотографии с мероприятия')}

                {hasMoreMedia && (
                    <Button
                        mode={'link'}
                        disabled={isLoadingAllMedia}
                        onClick={handleShowAllMedia}
                        label={
                            isLoadingAllMedia
                                ? t('pages.stargazing.photos-loading-more', 'Загрузка ещё фотографий…')
                                : t('pages.stargazing.photos-show-all', 'Смотреть все ({{total}})', {
                                      total: totalMedia
                                  })
                        }
                    />
                )}
            </h2>

            <EventMediaFilter
                photographers={photographers}
                selected={selectedPhotographer}
                onChange={setSelectedPhotographer}
            />

            {mediaItems.length > 0 ? (
                <PhotoGallery
                    photos={mediaItems.map((media, index) => ({
                        alt: getMediaCaption(media, index),
                        duration: media.duration,
                        height: media.height,
                        mediaType: media.mediaType,
                        src: createPreviewMediaUrl(media),
                        width: media.width
                    }))}
                    onClick={({ index }) => {
                        handleMediaClick(index)
                    }}
                />
            ) : (
                !isInitialMediaLoading && (
                    <p className={styles.noPhotos}>
                        {t(
                            'pages.stargazing.no-photos',
                            'Фотографии с этого события ещё не загружены. Загляните позже!'
                        )}
                    </p>
                )
            )}

            {hasPermission(user, ApiModel.Permission.EVENTS_GALLERY_UPLOAD) && (
                <EventMediaUploadDialog
                    eventId={eventId}
                    photographers={photographers}
                    open={isUploadDialogOpen}
                    onClose={() => setIsUploadDialogOpen(false)}
                    onUploadMedia={() => {
                        // The finalize mutation invalidates this event's EventMedia
                        // tag, so RTK Query refetches the active page(s) in the
                        // background - reset to the small first page so the
                        // freshly uploaded item is visible right away instead of
                        // landing wherever a "show all" fetch used to end.
                        setPageLimit(PHOTOS_PAGE_SIZE)
                    }}
                />
            )}

            <PhotoLightbox
                photos={mediaItems.map((media, index) => ({
                    alt: getMediaCaption(media, index),
                    height: media.height,
                    // A video's own preview/poster is always the same
                    // server-generated `_preview.jpg` used as `src` for a photo -
                    // see `createPreviewMediaUrl`/`createFullMediaUrl`.
                    poster: media.mediaType === 'video' ? createPreviewMediaUrl(media) : undefined,
                    preview: media.mediaType === 'photo' ? createPreviewMediaUrl(media) : undefined,
                    src: createFullMediaUrl(media),
                    title,
                    type: media.mediaType === 'video' ? 'video' : undefined,
                    width: media.width
                }))}
                photoIndex={mediaIndex}
                showLightbox={showLightbox}
                onCloseLightBox={handleCloseLightbox}
            />

            {/* The rating beside the heading, not in it: the heading is only its words */}
            <div className={styles.sectionHeading}>
                <h2>{t('pages.stargazing.reviews', 'Отзывы участников')}</h2>
                <RatingSummary summary={reviewsData?.summary} />
            </div>

            <EventReviews eventId={eventId} />

            <EventPrevNextNav
                prevEvent={prevEvent}
                nextEvent={nextEvent}
            />

            <AppFooter />
        </AppLayout>
    )
}

export const getServerSideProps = wrapper.getServerSideProps(
    (store) =>
        async (context): Promise<GetServerSidePropsResult<StargazingItemPageProps>> => {
            const { translations } = await initSSRLocale(store, context, ['translation', 'stargazing'])
            const eventId = context.params?.name

            if (typeof eventId !== 'string') {
                return { notFound: true }
            }

            const token = await getCookie('token', { req: context.req, res: context.res })

            if (token) {
                store.dispatch(setSSRToken(token))
            }

            // The event itself and the list for the prev/next links do not depend on
            // each other: one round trip to the API instead of two
            const [{ data: eventsData }, { data: eventData, isError, error }] = await Promise.all([
                store.dispatch(API.endpoints?.eventGetList.initiate()),
                store.dispatch(API.endpoints?.eventGetItem.initiate(eventId))
            ])

            // Only an unknown id is a 404: an API outage must not tell crawlers the page is gone
            if (isError && getErrorStatus(error) !== 404) {
                throw new Error(`Events API unavailable: ${eventId}`)
            }

            if (!eventData) {
                return { notFound: true }
            }

            // Guests get the cached HTML; set only after the 404 check, so random ids don't fill the cache
            setPageCacheControl(context.res, 'public, s-maxage=120, stale-while-revalidate=600', token)

            // Prefetch only the first page of the gallery (not the whole,
            // potentially hundreds-strong list) so it's part of the initial HTML
            // and JSON-LD instead of only appearing after client-side hydration -
            // the rest loads via the "Смотреть все" button on the client. Args
            // match exactly what the component requests on mount, so the client
            // hook reuses this cached entry with no extra request.
            //
            // The first page of reviews is prefetched for the same reason: crawlers
            // that don't execute JS never see review text otherwise. The query args
            // match exactly what `EventReviews` requests on mount, so the client
            // hook reuses this cached entry with no extra request or loading flash.
            const [{ isError: isMediaError }, { isError: isReviewsError }] = await Promise.all([
                store.dispatch(
                    API.endpoints?.eventGetMediaList.initiate({
                        eventId,
                        limit: PHOTOS_PAGE_SIZE
                    })
                ),
                store.dispatch(
                    API.endpoints?.commentsGetList.initiate({
                        entityId: eventId,
                        entityType: 'event',
                        limit: REVIEWS_PAGE_SIZE,
                        offset: 0
                    })
                )
            ])

            await Promise.all(store.dispatch(API.util.getRunningQueriesThunk()))

            // A failed part (no gallery, no reviews, no prev/next links) must not be cached for everyone
            if (!eventsData || isMediaError || isReviewsError) {
                context.res.setHeader('Cache-Control', NO_STORE)
            }

            // Only the prev/next links need the list: hand them over, not every event with its full text
            removeSSRQueryCache(store, ['eventGetList'])

            const { prevEvent, nextEvent } = getAdjacentEvents(eventsData?.items, eventId)

            return {
                props: {
                    ...translations,
                    event: eventData || null,
                    eventId: eventId,
                    prevEvent,
                    nextEvent
                }
            }
        }
)

export default StargazingItemPage
