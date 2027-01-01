import { HYDRATE } from 'next-redux-wrapper'
import type { Action, PayloadAction } from '@reduxjs/toolkit'
import type { BaseQueryFn, FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query'
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

import { ApiModel, ApiType } from '@/api'
import { HOST_API } from '@/utils/constants'
import { encodeQueryData } from '@/utils/helpers'

import { RootState } from './store'

type Maybe<T> = T | void

const isHydrateAction = (action: Action): action is PayloadAction<RootState> => action.type === HYDRATE

const rawBaseQuery = fetchBaseQuery({
    baseUrl: HOST_API,
    prepareHeaders: (headers, { getState }) => {
        const token = (getState() as RootState).auth.token
        const locale = (getState() as RootState).application.locale

        if (token) {
            headers.set('Authorization', token)
        }

        if (locale) {
            headers.set('Locale', locale)
        }

        return headers
    }
})

const baseQueryWithErrorTransform = (async (args, api, extraOptions) => {
    const result = await rawBaseQuery(args, api, extraOptions)
    if (result.error && 'data' in result.error) {
        const rawError = result.error as FetchBaseQueryError
        const body = typeof rawError.data === 'object' && rawError.data != null ? rawError.data : {}
        // fetchBaseQuery discards the transport-level HTTP status once we replace
        // `error` with just its `.data` below, so carry it forward explicitly -
        // the response body itself no longer repeats it (see ApiType.ResError).
        // A body that isn't JSON (a proxy's HTML error page) keeps its HTTP status in
        // `originalStatus`: an unknown page behind such a proxy is still a 404, not an outage.
        const status =
            typeof rawError.status === 'number'
                ? rawError.status
                : 'originalStatus' in rawError
                  ? rawError.originalStatus
                  : undefined
        return { ...result, error: { ...body, status } }
    }
    return result
}) as BaseQueryFn<string | FetchArgs, unknown, ApiType.ResError>

export const API = createApi({
    baseQuery: baseQueryWithErrorTransform,
    endpoints: (builder) => ({
        /* Comments Controller */
        commentsGetList: builder.query<ApiType.Comments.ResList, ApiType.Comments.ReqList>({
            providesTags: (result, error, { entityId }) => [{ id: entityId, type: 'Comments' }],
            query: (params) => `comments${encodeQueryData(params)}`,
            // Infinite-scroll cache: group all requests for the same entity/user
            // under one cache entry (ignoring `offset`). Each response replaces the
            // tail of the list from `offset` onward - this covers both normal
            // pagination growth (offset === current item count, so it's a pure
            // append) and a tag-invalidated refetch of an already-loaded slice
            // (e.g. after posting a new review) without duplicating items.
            serializeQueryArgs: ({ queryArgs }) => {
                const { offset: _offset, ...rest } = queryArgs
                return rest
            },
            merge: (currentCache, newItems, { arg }) => {
                if (!arg.offset) {
                    return newItems
                }

                currentCache.items = [...currentCache.items.slice(0, arg.offset), ...newItems.items]
                currentCache.total = newItems.total
                // The rating counts every review of the entity: a refetch of a later slice (after a
                // new review) brings the fresh one
                currentCache.summary = newItems.summary
            },
            forceRefetch: ({ currentArg, previousArg }) => currentArg?.offset !== previousArg?.offset
        }),
        commentsGetRandom: builder.query<ApiType.Comments.ResRandom, ApiType.Comments.ReqRandom>({
            providesTags: ['Comments'],
            query: (params) => `comments/random${encodeQueryData(params)}`
        }),
        commentsCreate: builder.mutation<ApiModel.Comment, ApiType.Comments.ReqCreate>({
            invalidatesTags: (result, error, { entityId }) => [{ id: entityId, type: 'Comments' }, 'Comments'],
            query: (body) => ({ body, method: 'POST', url: 'comments' })
        }),
        commentsDelete: builder.mutation<void, string>({
            invalidatesTags: ['Comments'],
            query: (id) => ({ method: 'DELETE', url: `comments/${id}` })
        }),

        /* Auth Controller */
        authGetMe: builder.query<ApiType.Auth.ResLogin, void>({
            providesTags: ['Auth'],
            query: () => 'auth/me'
        }),
        authLoginService: builder.mutation<ApiType.Auth.ResAuthService, ApiType.Auth.ReqAuthService>({
            query: ({ service, ...params }) => `auth/${service}${params?.code ? encodeQueryData(params) : ''}`
        }),
        authUpdateProfile: builder.mutation<ApiType.Auth.ResUpdateProfile, ApiType.Auth.ReqUpdateProfile>({
            invalidatesTags: ['Auth'],
            query: (body) => ({ body, method: 'PATCH', url: 'auth/profile' })
        }),
        authRequestMagicLink: builder.mutation<ApiType.Auth.ResMagicLinkRequest, ApiType.Auth.ReqMagicLinkRequest>({
            query: (body) => ({ body, method: 'POST', url: 'auth/magic-link' })
        }),
        authVerifyMagicLink: builder.mutation<ApiType.Auth.ResMagicLinkVerify, ApiType.Auth.ReqMagicLinkVerify>({
            query: (body) => ({ body, method: 'POST', url: 'auth/magic-link/verify' })
        }),
        authLogout: builder.mutation<ApiType.Auth.ResLogout, void>({
            invalidatesTags: ['Auth'],
            query: () => ({ method: 'POST', url: 'auth/logout' })
        }),

        /* Categories Controller */
        categoriesGetList: builder.query<ApiType.Category.Response, void>({
            providesTags: () => [{ id: 'LIST', type: 'Category' }],
            query: () => 'categories'
        }),

        /* Events Controller */
        eventGetItem: builder.query<ApiType.Events.ResItem, string>({
            providesTags: (result, error, id) => [{ id, type: 'Events' }],
            query: (id) => `events/${id}`
        }),
        // See photosPostView
        eventPostView: builder.mutation<void, string>({
            query: (id) => ({
                method: 'POST',
                url: `events/${id}/view`
            })
        }),
        eventGetMediaList: builder.query<ApiType.Events.ResMediaList, ApiType.Events.ReqMediaList>({
            providesTags: (result, error, arg) => [{ id: arg.eventId ?? 'LIST', type: 'EventMedia' }],
            // A plain, one-shot query - the event page fetches either a small
            // first page or (once "Смотреть все" is clicked) everything in a
            // single request, never grows an existing page incrementally, so
            // each distinct set of args (including `limit`) is just its own
            // cache entry.
            query: (params) => `events/media${encodeQueryData(params)}`
        }),
        eventGetStatistic: builder.query<ApiType.Events.ResEventStatistic, string>({
            query: (id) => `events/${id}/statistic`
        }),
        eventGetRegistrationsList: builder.query<ApiType.Events.ResEventRegistrationsList, string>({
            providesTags: (result, error, id) => [{ id, type: 'EventUsers' }],
            query: (id) => `events/${id}/registrations`
        }),
        eventVerifyRegistrationPayment: builder.mutation<
            ApiType.Events.ResVerifyRegistrationPayment,
            ApiType.Events.ReqVerifyRegistrationPayment
        >({
            invalidatesTags: (result, error, { eventId }) => [{ id: eventId, type: 'EventUsers' }],
            query: ({ id }) => ({
                method: 'POST',
                url: `events/registrations/${id}/verify-payment`
            })
        }),
        eventRefundRegistrationPayment: builder.mutation<
            ApiType.Events.ResRefundRegistrationPayment,
            ApiType.Events.ReqRefundRegistrationPayment
        >({
            invalidatesTags: (result, error, { eventId }) => [{ id: eventId, type: 'EventUsers' }],
            query: ({ id }) => ({
                method: 'POST',
                url: `events/registrations/${id}/refund`
            })
        }),
        eventGetCheckin: builder.mutation<ApiType.Events.ResCheckin, string>({
            query: (id) => `events/checkin/${id}`
        }),
        eventGetUpcoming: builder.query<ApiType.Events.ResItem, void>({
            providesTags: () => [{ id: 'UPCOMING', type: 'Events' }],
            query: () => 'events/upcoming'
        }),
        eventGetUpcomingRegistered: builder.query<ApiType.Auth.ResUpcomingEvent, void>({
            providesTags: [{ id: 'UPCOMING_PROFILE', type: 'Events' }],
            query: () => 'events/upcoming/registered'
        }),
        eventGetTicket: builder.query<Blob, string>({
            query: (bookingId) => ({
                responseHandler: (response) => response.blob(),
                url: `events/ticket/${bookingId}`
            })
        }),
        // Chunked media upload (FEAT-26) - replaces the old single-request
        // eventPhotoUploadPost. Only `finalize` produces a complete gallery
        // item, so only it invalidates the `Events`/`EventMedia` tags - init,
        // chunk and cancel just manage the in-progress upload session and
        // publish nothing for the UI to react to.
        eventMediaUploadInit: builder.mutation<ApiType.Events.ResMediaUploadInit, ApiType.Events.ReqMediaUploadInit>({
            query: ({ eventId, ...body }) => ({
                body,
                method: 'POST',
                url: `events/media/init/${eventId}`
            })
        }),
        eventMediaUploadChunk: builder.mutation<ApiType.Events.ResMediaUploadChunk, ApiType.Events.ReqMediaUploadChunk>(
            {
                query: ({ sessionId, formData }) => ({
                    body: formData,
                    method: 'POST',
                    url: `events/media/chunk/${sessionId}`
                })
            }
        ),
        eventMediaUploadFinalize: builder.mutation<
            ApiType.Events.ResMediaUploadFinalize,
            ApiType.Events.ReqMediaUploadFinalize
        >({
            invalidatesTags: (res, err, arg) => [
                { id: arg.eventId, type: 'Events' },
                { id: arg.eventId, type: 'EventMedia' }
            ],
            query: ({ sessionId, formData }) => ({
                body: formData,
                method: 'POST',
                url: `events/media/finalize/${sessionId}`
            })
        }),
        eventMediaUploadCancel: builder.mutation<
            ApiType.Events.ResMediaUploadCancel,
            ApiType.Events.ReqMediaUploadCancel
        >({
            query: ({ sessionId }) => ({
                method: 'DELETE',
                url: `events/media/${sessionId}`
            })
        }),
        eventGetList: builder.query<ApiType.Events.ResList, ApiType.Events.ReqList | void>({
            providesTags: () => [{ id: 'LIST', type: 'Events' }],
            // `userId` (own id only — the API silently ignores anyone else's)
            // narrows the list to the events that user attended, for the
            // profile history section; omitted, it's the plain public/archive list.
            query: (params) => `events${encodeQueryData(params)}`
        }),

        eventCreatePost: builder.mutation<ApiType.Events.ResItem | ApiType.ResError, FormData>({
            invalidatesTags: () => [{ type: 'Events' }, { type: 'Statistic' }],
            query: (formState) => ({
                body: formState,
                method: 'POST',
                url: 'events'
            })
        }),
        eventPatch: builder.mutation<ApiType.Events.ResItem | ApiType.ResError, ApiType.Events.EventFormType>({
            invalidatesTags: (result, error, { id }) => [{ id, type: 'Events' }],
            query: ({ id, ...formState }) => ({
                body: formState,
                method: 'PATCH',
                url: `events/${id}`
            })
        }),
        eventDelete: builder.mutation<void, string>({
            invalidatesTags: (result, error, id) => [
                { id, type: 'Events' },
                { id: 'LIST', type: 'Events' }
            ],
            query: (id) => ({
                method: 'DELETE',
                url: `events/${id}`
            })
        }),
        eventUpdateCover: builder.mutation<ApiType.Events.ResUpdateCover, ApiType.Events.ReqUpdateCover>({
            invalidatesTags: (result, error, { id }) => [{ id, type: 'Events' }],
            query: ({ id, formData }) => ({
                body: formData,
                method: 'POST',
                url: `events/${id}/cover`
            })
        }),

        eventsRegistrationPost: builder.mutation<
            ApiType.Events.ResRegistration | ApiType.ResError,
            ApiType.Events.ReqRegistration
        >({
            invalidatesTags: () => [
                { id: 'UPCOMING', type: 'Events' },
                { id: 'UPCOMING_PROFILE', type: 'Events' }
            ],
            query: (formState) => ({
                body: formState,
                method: 'POST',
                url: 'events/booking'
            })
        }),
        eventsCancelRegistrationPost: builder.mutation<
            ApiType.Events.ResRegistration | ApiType.ResError,
            Pick<ApiType.Events.ReqRegistration, 'eventId'>
        >({
            invalidatesTags: () => [
                { id: 'UPCOMING', type: 'Events' },
                { id: 'UPCOMING_PROFILE', type: 'Events' }
            ],
            query: (formState) => ({
                body: formState,
                method: 'POST',
                url: 'events/cancel'
            })
        }),
        eventPaymentStatus: builder.mutation<ApiType.Events.ResPaymentStatus, ApiType.Events.ReqPaymentStatus>({
            invalidatesTags: () => [
                { id: 'UPCOMING', type: 'Events' },
                { id: 'UPCOMING_PROFILE', type: 'Events' }
            ],
            query: (body) => ({
                body,
                method: 'POST',
                url: 'events/payment/status'
            })
        }),

        /* Objects controller */
        objectsGetList: builder.query<ApiType.Objects.Response, void>({
            providesTags: () => [{ id: 'LIST', type: 'Objects' }],
            query: () => 'objects'
        }),
        objectsGetItem: builder.query<ApiModel.Object, string>({
            providesTags: (res, err, id) => [{ id, type: 'Objects' }],
            query: (id) => `objects/${id}`
        }),
        /* The object's light frames from the observatory's archive (its observing log) */
        objectsGetFrames: builder.query<ApiType.Objects.ResFrames, string>({
            providesTags: (res, err, id) => [{ id, type: 'ObjectFrames' }],
            query: (name) => `objects/${encodeURIComponent(name)}/frames`
        }),
        /* The archive's names without an object, for the object form (objects.manage) */
        objectsGetUnlinked: builder.query<ApiType.Objects.ResUnlinked, void>({
            providesTags: () => [{ id: 'UNLINKED', type: 'Objects' }],
            query: () => 'objects/archive/unlinked'
        }),
        /** "Найти в SIMBAD" of the object and telescope job forms: a lookup only (signed in) */
        objectsSimbadLookup: builder.query<ApiType.Objects.SimbadFacts, string>({
            keepUnusedDataFor: 600,
            query: (name) => `objects/simbad/${encodeURIComponent(name)}`
        }),
        objectsPatch: builder.mutation<ApiType.Objects.Response | ApiType.ResError, Partial<ApiType.Objects.Request>>({
            invalidatesTags: (result, error, { name }) => [
                { id: name, type: 'Objects' },
                { id: 'LIST', type: 'Objects' }
            ],
            query: (formState) => ({
                body: formState,
                method: 'PATCH',
                url: `objects/${formState.name}`
            })
        }),
        objectsPost: builder.mutation<ApiType.Objects.Response | ApiType.ResError, Partial<ApiType.Objects.Request>>({
            invalidatesTags: () => [{ type: 'Objects' }],
            query: ({ ...formState }) => ({
                body: formState,
                method: 'POST',
                url: 'objects'
            })
        }),

        /* Telescope controller (telescope jobs from the site, FEAT-30 phase 2) */
        telescopeGetConfig: builder.query<ApiType.Telescope.ResConfig, void>({
            providesTags: () => [{ id: 'CONFIG', type: 'TelescopeJobs' }],
            query: () => 'telescope/config'
        }),
        telescopeGetJobs: builder.query<ApiType.Telescope.ResList, Maybe<ApiType.Telescope.ReqList>>({
            providesTags: () => [{ id: 'LIST', type: 'TelescopeJobs' }],
            query: (params) =>
                `telescope/jobs${encodeQueryData({
                    all: params?.all ? 1 : undefined,
                    limit: params?.limit,
                    mine: params?.mine ? 1 : undefined,
                    offset: params?.offset,
                    sort: params?.sort,
                    status: params?.status?.join(',')
                })}`
        }),
        telescopeGetJob: builder.query<ApiModel.TelescopeJob, string>({
            providesTags: (result, error, id) => [{ id, type: 'TelescopeJobs' }],
            query: (id) => `telescope/jobs/${id}`
        }),
        telescopeGetTonight: builder.query<ApiType.Telescope.ResTonight, void>({
            providesTags: () => [{ id: 'TONIGHT', type: 'TelescopeJobs' }],
            query: () => 'telescope/tonight'
        }),
        telescopeCreateJob: builder.mutation<ApiType.Telescope.ResCreate, ApiType.Telescope.ReqCreate>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: (body) => ({ body, method: 'POST', url: 'telescope/jobs' })
        }),
        telescopeCancelJob: builder.mutation<ApiType.Telescope.ResCancel, string>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: (id) => ({ method: 'DELETE', url: `telescope/jobs/${id}` })
        }),
        telescopeApproveJob: builder.mutation<ApiModel.TelescopeJob, string>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: (id) => ({ method: 'POST', url: `telescope/jobs/${id}/approve` })
        }),
        telescopeRejectJob: builder.mutation<ApiModel.TelescopeJob, { id: string; reason: string }>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: ({ id, reason }) => ({ body: { reason }, method: 'POST', url: `telescope/jobs/${id}/reject` })
        }),
        telescopePatchJob: builder.mutation<ApiModel.TelescopeJob, ApiType.Telescope.ReqPatch>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: ({ id, ...body }) => ({ body, method: 'PATCH', url: `telescope/jobs/${id}` })
        }),
        telescopeRepeatJob: builder.mutation<ApiType.Telescope.ResRepeat, string>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: (id) => ({ method: 'POST', url: `telescope/jobs/${id}/repeat` })
        }),
        telescopeRemoveJob: builder.mutation<{ message: string }, string>({
            invalidatesTags: () => [{ type: 'TelescopeJobs' }],
            query: (id) => ({ method: 'POST', url: `telescope/jobs/${id}/remove` })
        }),

        /* Observatory controller (what the agent on the observatory host reports) */
        observatoryGetStatus: builder.query<ApiType.Observatory.ResStatus, void>({
            query: () => 'observatory/status'
        }),
        observatoryGetEvents: builder.query<ApiType.Observatory.ResEvents, number>({
            query: (limit) => `observatory/events?limit=${limit}`
        }),

        /* Equipments controller */
        equipmentsGetList: builder.query<ApiType.Equipment.Response, void>({
            providesTags: () => ['Equipment'],
            query: () => 'equipments'
        }),

        /* Photo Controller */
        photosGetItem: builder.query<ApiModel.Photo, string>({
            providesTags: (res, err, id) => [{ id, type: 'Photos' }],
            query: (id) => `photos/${id}`
        }),
        // One view, sent by the photo page once it is open (GET no longer counts: SSR and
        // crawlers were inflating the number). Nothing to invalidate: the figure on the
        // page is the server-rendered one until the next load
        photosPostView: builder.mutation<void, string>({
            query: (id) => ({
                method: 'POST',
                url: `photos/${id}/view`
            })
        }),
        photosGetAstrometry: builder.query<ApiModel.PhotoAstrometry, string>({
            providesTags: (res, err, id) => [{ id: `astrometry-${id}`, type: 'Photos' }],
            query: (id) => `photos/${id}/astrometry`
        }),
        /**
         * One step of the plate solve: starts it, or moves the running one along (editors). A
         * finished solve is started over only with `restart`. The GET's cache is refreshed only
         * when the solve ends - every step's answer is already the freshest state
         */
        photosSolve: builder.mutation<ApiModel.PhotoAstrometry, { id: string; restart?: boolean }>({
            invalidatesTags: (result, error, { id }) =>
                result && (result.status === 'success' || result.status === 'failed')
                    ? [
                          { id: `astrometry-${id}`, type: 'Photos' },
                          { id: 'FOOTPRINTS', type: 'Photos' }
                      ]
                    : [],
            query: ({ id, restart }) => ({
                body: restart ? { restart: true } : undefined,
                method: 'POST',
                url: `photos/${id}/astrometry`
            })
        }),
        // The solved photos as frames on the sky, for the star map's layer of our own pictures
        photosGetFootprints: builder.query<ApiType.Photos.FootprintsResponse, void>({
            providesTags: () => [{ id: 'FOOTPRINTS', type: 'Photos' }],
            query: () => 'photos/footprints'
        }),
        photosGetList: builder.query<ApiType.Photos.Response, Maybe<ApiType.Photos.Request>>({
            providesTags: () => [{ id: 'LIST', type: 'Photos' }],
            query: (params) => `photos${encodeQueryData(params)}`
        }),
        photosPost: builder.mutation<ApiType.Photos.PostResponse | ApiType.ResError, ApiType.Photos.PostRequest>({
            invalidatesTags: (result, error, { id }) => [{ id, type: 'Photos' }, { type: 'Statistic' }],
            query: (formState) => ({
                body: formState,
                method: 'POST',
                url: 'photos'
            })
        }),
        photosPostUpload: builder.mutation<ApiType.Photos.PostResponse | ApiType.ResError, FormData>({
            // A new picture no longer fits the place the old one had on the star map
            invalidatesTags: () => [{ id: 'FOOTPRINTS', type: 'Photos' }],
            query: (formData) => ({
                body: formData,
                method: 'POST',
                url: `photos/${formData.get('id') as string}/upload`
            })
        }),
        photoPatch: builder.mutation<ApiType.Photos.PostResponse | ApiType.ResError, ApiType.Photos.PostRequest>({
            invalidatesTags: (result, error, { id }) => [
                { id, type: 'Photos' },
                { id: 'FOOTPRINTS', type: 'Photos' }
            ],
            query: ({ id, ...formState }) => ({
                body: formState,
                method: 'PATCH',
                url: `photos/${id}`
            })
        }),

        /* Relay Controller */
        relayToggleLight: builder.mutation<void, void>({
            invalidatesTags: () => [{ id: 'LIST', type: 'Relay' }],
            query: () => 'relay/light'
        }),
        relayGetState: builder.query<ApiType.Relay.ResRelayList, void>({
            providesTags: () => [{ id: 'LIST', type: 'Relay' }],
            query: () => 'relay/list'
        }),
        relayPutStatus: builder.mutation<ApiType.Relay.ResRelaySet, ApiType.Relay.ReqRelaySet>({
            invalidatesTags: [{ id: 'LIST', type: 'Relay' }],
            query: (data) => ({
                body: data,
                method: 'PUT',
                url: 'relay/set'
            })
        }),

        /* Sitemap Controller */
        sitemapGetList: builder.query<ApiType.SiteMap.Response, void>({
            query: () => 'sitemap'
        }),

        /* Statistic Controller */
        statisticGetTelescope: builder.query<ApiType.Statistic.ResTelescope, Maybe<ApiType.Statistic.ReqTelescope>>({
            providesTags: () => ['Statistic'],
            query: (params) => `statistic/telescope${encodeQueryData(params)}`
        }),

        statisticGetStargazing: builder.query<ApiType.Statistic.ResStargazing, void>({
            providesTags: () => ['Statistic'],
            query: () => 'statistic/stargazing'
        }),

        statisticGetObservatory: builder.query<ApiType.Statistic.ResObservatory, void>({
            providesTags: () => ['Statistic'],
            query: () => 'statistic/observatory'
        }),

        /* Mailings Controller */
        mailingGetList: builder.query<ApiType.Mailings.ResMailingList, void>({
            providesTags: () => [{ id: 'LIST', type: 'Mailings' }],
            query: () => 'mailings'
        }),
        mailingGetItem: builder.query<ApiModel.Mailing, string>({
            providesTags: (res, err, id) => [{ id, type: 'Mailings' }],
            query: (id) => `mailings/${id}`
        }),
        mailingCreate: builder.mutation<ApiModel.Mailing, ApiModel.CreateMailingRequest>({
            invalidatesTags: () => [{ type: 'Mailings' }],
            query: (body) => ({
                body,
                method: 'POST',
                url: 'mailings'
            })
        }),
        mailingUpdate: builder.mutation<ApiModel.Mailing, ApiModel.UpdateMailingRequest & { id: string }>({
            invalidatesTags: (res, err, { id }) => [{ type: 'Mailings' }, { id, type: 'Mailings' }],
            query: ({ id, ...body }) => ({
                body,
                method: 'PATCH',
                url: `mailings/${id}`
            })
        }),
        mailingDelete: builder.mutation<void, string>({
            invalidatesTags: () => [{ type: 'Mailings' }],
            query: (id) => ({
                method: 'DELETE',
                url: `mailings/${id}`
            })
        }),
        mailingUploadImage: builder.mutation<ApiType.Mailings.ResMailingUpload, ApiType.Mailings.ReqMailingUpload>({
            invalidatesTags: (res, err, { id }) => [{ type: 'Mailings' }, { id, type: 'Mailings' }],
            query: ({ id, formData }) => ({
                body: formData,
                method: 'POST',
                url: `mailings/${id}/upload`
            })
        }),
        mailingGetPreview: builder.query<ApiType.Mailings.ResMailingPreview, string>({
            providesTags: (res, err, id) => [{ id, type: 'Mailings' }],
            query: (id) => `mailings/${id}/preview`
        }),
        mailingTestSend: builder.mutation<ApiType.Mailings.ResMailingTestSend, string>({
            query: (id) => ({
                method: 'POST',
                url: `mailings/${id}/test`
            })
        }),
        mailingLaunch: builder.mutation<ApiType.Mailings.ResMailingLaunch, string>({
            invalidatesTags: (res, err, id) => [{ type: 'Mailings' }, { id, type: 'Mailings' }],
            query: (id) => ({
                method: 'POST',
                url: `mailings/${id}/send`
            })
        }),
        mailingCancel: builder.mutation<ApiType.Mailings.ResMailingCancel, string>({
            invalidatesTags: (res, err, id) => [{ type: 'Mailings' }, { id, type: 'Mailings' }],
            query: (id) => ({
                method: 'POST',
                url: `mailings/${id}/cancel`
            })
        }),
        // POST, not GET: the page asks for a click, so a mail client prefetching
        // the link does not unsubscribe the reader
        mailingUnsubscribe: builder.mutation<ApiType.Mailings.ResMailingUnsubscribe, string>({
            query: (mail) => ({
                body: { mail },
                method: 'POST',
                url: 'mailings/unsubscribe'
            })
        }),
        mailingGetAudiences: builder.query<ApiType.Mailings.ResMailingAudiences, void>({
            query: () => 'mailings/audiences'
        }),

        /* Push Subscriptions Controller (user-facing) */
        pushGetVapidKey: builder.query<ApiType.Push.ResVapidKey, void>({
            query: () => 'push/vapid-key'
        }),
        pushSubscribe: builder.mutation<void, ApiType.Push.ReqPushSubscribe>({
            query: (body) => ({
                body,
                method: 'POST',
                url: 'push/subscribe'
            })
        }),
        pushUnsubscribe: builder.mutation<void, ApiType.Push.ReqPushUnsubscribe>({
            query: (body) => ({
                body,
                method: 'DELETE',
                url: 'push/subscribe'
            })
        }),

        /* Push Notifications Controller (admin) */
        pushNotificationGetList: builder.query<ApiType.Push.ResPushList, void>({
            providesTags: () => [{ id: 'LIST', type: 'PushNotifications' }],
            query: () => 'push-notifications'
        }),
        pushNotificationGetItem: builder.query<ApiModel.PushNotification, string>({
            providesTags: (res, err, id) => [{ id, type: 'PushNotifications' }],
            query: (id) => `push-notifications/${id}`
        }),
        pushNotificationCreate: builder.mutation<ApiModel.PushNotification, ApiModel.CreatePushNotificationRequest>({
            invalidatesTags: () => [{ type: 'PushNotifications' }],
            query: (body) => ({
                body,
                method: 'POST',
                url: 'push-notifications'
            })
        }),
        pushNotificationUpdate: builder.mutation<
            ApiModel.PushNotification,
            ApiModel.UpdatePushNotificationRequest & { id: string }
        >({
            invalidatesTags: (res, err, { id }) => [{ type: 'PushNotifications' }, { id, type: 'PushNotifications' }],
            query: ({ id, ...body }) => ({
                body,
                method: 'PATCH',
                url: `push-notifications/${id}`
            })
        }),
        pushNotificationDelete: builder.mutation<void, string>({
            invalidatesTags: () => [{ type: 'PushNotifications' }],
            query: (id) => ({
                method: 'DELETE',
                url: `push-notifications/${id}`
            })
        }),
        pushNotificationUploadIcon: builder.mutation<ApiType.Push.ResPushUpload, ApiType.Push.ReqPushUpload>({
            invalidatesTags: (res, err, { id }) => [{ id, type: 'PushNotifications' }],
            query: ({ id, formData }) => ({
                body: formData,
                method: 'POST',
                url: `push-notifications/${id}/upload`
            })
        }),
        pushNotificationGetAudiences: builder.query<ApiType.Push.ResPushAudiences, void>({
            query: () => 'push-notifications/audiences'
        }),
        pushNotificationTestSend: builder.mutation<ApiType.Push.ResPushTestSend, string>({
            query: (id) => ({
                method: 'POST',
                url: `push-notifications/${id}/test`
            })
        }),
        pushNotificationLaunch: builder.mutation<ApiType.Push.ResPushLaunch, string>({
            invalidatesTags: (res, err, id) => [{ type: 'PushNotifications' }, { id, type: 'PushNotifications' }],
            query: (id) => ({
                method: 'POST',
                url: `push-notifications/${id}/send`
            })
        }),

        /* Members Controller */
        usersGetList: builder.query<ApiType.Users.UsersListResponse, ApiType.Users.UsersListRequest>({
            providesTags: () => [{ id: 'LIST', type: 'Users' }],
            query: (params) => `members${encodeQueryData(params)}`
        }),
        usersGetEvents: builder.query<ApiType.Users.UserEventsResponse, string>({
            providesTags: (res, err, id) => [{ id, type: 'Users' }],
            query: (id) => `members/${id}/events`
        }),
        usersUpdateRoles: builder.mutation<{ id: string; roleIds: number[] }, ApiType.Users.UsersUpdateRolesRequest>({
            invalidatesTags: () => [
                { id: 'LIST', type: 'Roles' },
                { id: 'LIST', type: 'Users' }
            ],
            query: ({ id, roleIds }) => ({
                body: { roleIds },
                method: 'PATCH',
                url: `members/${id}/roles`
            })
        }),

        /* Roles Controller */
        rolesGetList: builder.query<ApiType.Roles.RolesListResponse, void>({
            providesTags: () => [{ id: 'LIST', type: 'Roles' }],
            query: () => 'roles'
        }),
        roleGetPermissions: builder.query<ApiType.Roles.RolePermissionsResponse, void>({
            query: () => 'roles/permissions'
        }),
        roleCreate: builder.mutation<ApiModel.Role, ApiType.Roles.RoleCreateRequest>({
            invalidatesTags: () => [{ id: 'LIST', type: 'Roles' }],
            query: (body) => ({
                body,
                method: 'POST',
                url: 'roles'
            })
        }),
        roleUpdate: builder.mutation<ApiModel.Role, ApiType.Roles.RoleUpdateRequest>({
            invalidatesTags: () => [
                { id: 'LIST', type: 'Roles' },
                { id: 'LIST', type: 'Users' }
            ],
            query: ({ id, ...body }) => ({
                body,
                method: 'PATCH',
                url: `roles/${id}`
            })
        }),
        roleDelete: builder.mutation<void, number>({
            invalidatesTags: () => [
                { id: 'LIST', type: 'Roles' },
                { id: 'LIST', type: 'Users' }
            ],
            query: (id) => ({
                method: 'DELETE',
                url: `roles/${id}`
            })
        })
    }),
    // RTK Query requires the return type of extractRehydrationInfo to match its
    // internal CombinedState shape, which is too complex to express without `any`.
    // Using `unknown` here causes a type mismatch; `any` is the idiomatic RTK pattern.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    extractRehydrationInfo(action, { reducerPath }): any {
        if (isHydrateAction(action)) {
            return action?.payload?.[reducerPath]
        }
    },
    reducerPath: 'api',
    tagTypes: [
        'Auth',
        'Comments',
        'Equipment',
        'ObjectFrames',
        'Objects',
        'Events',
        'EventMedia',
        'EventUsers',
        'Photos',
        'Statistic',
        'Category',
        'Relay',
        'Mailings',
        'Users',
        'Roles',
        'PushNotifications',
        'TelescopeJobs'
    ]
})
