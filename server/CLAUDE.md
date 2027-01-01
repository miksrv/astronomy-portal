# server/CLAUDE.md

Backend-specific reference for the CodeIgniter 4 PHP API. For project-wide context and dev commands see the root `CLAUDE.md`; deployment is in `docs/deployment.md`.

**Stack:** CodeIgniter 4.7, PHP 8.4 (pinned as `config.platform.php` in `composer.json`, so `composer update` never resolves packages the hosting cannot run). JWT via `firebase/php-jwt ^7` (an HS256 secret of at least 32 bytes — `auth.token.secret`), Web Push via `minishlink/web-push ^11` (+ `guzzlehttp/guzzle`), ticket QR codes via `endroid/qr-code ^6`. Always run migrations after pulling changes that add them.

## API Routes (`app/Config/Routes.php`)

```
GET  /                              → API health info (inline closure)

GET  /camera/:id                    → Camera::show

GET  /statistic/telescope           → Statistic::telescope     (per observing night from observatory-api `stats/nights`: local noon → noon, UTC+5; `?period=MM-YYYY`; the archive's answer cached a day, see `ObservatoryArchive`)
GET  /statistic/stargazing          → Statistic::stargazing    (number of conducted events and total participants, for the landing page and /stargazing)
GET  /statistic/observatory         → Statistic::observatory   (the landing page's observatory numbers: the catalog's objects with light frames in observatory-api, their frames and exposure in seconds — the totals `GET /objects` adds up; the archive's answer cached a day)

GET  /auth/me                       → Auth::me
GET  /auth/google                   → Auth::google              [rate-limited: auth_oauth, 15/300s]
GET  /auth/yandex                   → Auth::yandex              [rate-limited: auth_oauth, 15/300s]
GET  /auth/vk                       → Auth::vk                  [rate-limited: auth_oauth, 15/300s]
POST /auth/magic-link               → Auth::requestMagicLink    (passwordless email login; per-email/IP cooldown in MagicLinkTokensModel; with `CI_ENVIRONMENT = development` the link is also appended to `writable/logs/magic-links.log`, so a dev stand signs in without SMTP)
POST /auth/magic-link/verify        → Auth::verifyMagicLink
POST /auth/logout                   → Auth::logout              (clears users.session_token — revokes every token issued to this user, on any device)
PATCH /auth/profile                 → Auth::updateProfile

GET  /relay/list                    → Relay::list
GET  /relay/light                   → Relay::light              [rate-limited: relay_light, 6/300s] ⚠ no auth check — cooldown heuristic only
PUT  /relay/set                     → Relay::set                (relay.control; only the relays of `RelayLibrary`'s list and state 0/1 — any other channel of the board, the roof buttons among them, is refused with 400)

POST /observatory/agent/status      → Observatory::agentStatus (observatory agent only: `Authorization: Bearer <observatory.agentToken>` via `observatoryagent`; body = status snapshot + optional `events[]`, up to 200 per push, the newest kept; ≤ 128 KB) [rate-limited: observatory_agent, 10/60s]
GET  /observatory/agent/jobs        → ObservatoryAgent::jobs    (agent token; expires overdue jobs — "valid until X" covers the night of X —, then the full desired state: approved/queued/running with `version`, `lastSeq`, `progress`, `lastFrameAt`, `cancelRequested`, `repeatedAt` (the agent counts only frames shot after it) + the settings the agent needs) [rate-limited: observatory_agent_sync, 30/60s — every agent route below too]
POST /observatory/agent/updates     → ObservatoryAgent::updates (agent token; `{updates: [{jobId, seq, type, time, payload?}]}` ≤ 500 in outbox order — see `TelescopeAgentSync`; e-mails first frames / completed)
POST /observatory/agent/plan        → ObservatoryAgent::plan    (agent token; `{night: Y-m-d, plan: {...}}` — tonight's plan, replaced per night; only yesterday…tomorrow)
GET  /observatory/status            → Observatory::status      (public; `{online, updatedAt, snapshot}` — online = last snapshot younger than 180 s; only the public sections, see `ObservatoryStatusModel::PUBLIC_SECTIONS`; cached 30 s)
GET  /observatory/events            → Observatory::events      (public; recent public events, `?limit=` ≤ 50; cached 60 s)

⚠ The `/telescope/*` routes below are commented out in `Routes.php` in 4.17.0 (404) until the feature is presented, together with the site's `TELESCOPE_JOBS_ENABLED`; the tests register them via `Tests\Support\TelescopeRoutes`.
GET    /telescope/config            → Telescope::config  (public; the job form's filters, presets, limits, altitude floor; signed in: + `activeJobs`, `unlimited`)
GET    /telescope/tonight           → Telescope::tonight (public; tonight's plan from the agent: planned jobs with their authors (full name + avatar), darkness, Moon — telescope.manage also gets the agent's full `report`; `plan` null until the agent planned the night) [publiccache:60]
GET    /telescope/jobs              → Telescope::list    (runs the site's upkeep first — expiry, at most once a minute, see `Telescope::upkeep()`; also `show`, `create`, `config`; public: every job except rejected/cancelled; `?mine=1` isAuth: own jobs in any status; `?all=1` telescope.manage: all; `&status=a,b`, `&sort=queue` — what the observatory shoots next first: running, the queue by pinned/priority, then repeated jobs (latest repeat first), then age, held, pending, finished —, `&limit=` ≤ 100, `&offset=`; `{items, count}`, `own` per item)
POST   /telescope/jobs              → Telescope::create  (isAuth; checked by `TelescopeJobValidator` + ≤ `job_max_active` active jobs, counted again after the insert so parallel requests can't cross it; a telescope.manage holder's job is approved at once and not limited) [rate-limited: telescope_jobs_create, 10/300s]
GET    /telescope/jobs/:id          → Telescope::show    (public for a job in a public status; rejected/cancelled only for the author or telescope.manage, anyone else gets 404)
PATCH  /telescope/jobs/:id          → Telescope::update  (telescope.manage; body `version` = the one the admin saw → 409 when stale; priority/pinned any time before final, `held` (the site's "Приостановлено") on only for an approved/queued job — else 409 — off any time, plan fields not while running or cancelling)
DELETE /telescope/jobs/:id          → Telescope::cancel  (the author or telescope.manage; pending → cancelled at once, approved/queued/running → `cancelRequested`, the agent confirms — it may have an approved job in its schedule already)
POST   /telescope/jobs/:id/approve  → Telescope::approve (telescope.manage; only from pending, else 409; e-mail to the author)
POST   /telescope/jobs/:id/reject   → Telescope::reject  (telescope.manage; body `reason` required; only from pending; e-mail to the author)
POST   /telescope/jobs/:id/remove   → Telescope::remove  (telescope.manage; deletes the job + its update log — only pending or final; an approved/queued/running job is cancelled first, else 409)
POST   /telescope/jobs/:id/repeat   → Telescope::repeat  (the author or telescope.manage, anyone else 404; only from completed/failed/expired/cancelled, else 409; the same job back into the queue: progress, frame window and timestamps reset, `repeated_at` = now, a passed `valid_until` cleared, `version` + 1; an author's repeat → pending within `job_max_active`, a manager's → approved; the update log is kept) [rate-limited: telescope_jobs_create, 10/300s]

GET  /equipments                    → Equipment::list
GET  /categories                    → Categories::list

GET    /objects                     → Objects::list   (+ per object from observatory-api: `statistic`/`filters` (frames, exposure), `nights`/`firstNight`/`lastNight`, the object found there by name without case; `photosCount`, `cover` = newest photo's file fields; + `archiveUpdatedAt` = when the archive's figures were fetched (UTC ISO, null — never; the catalog's editor badge); cached 5 min, invalidated by object and photo writes — the archive's own answer is cached a day)
GET    /objects/simbad/:name        → Objects::simbad (isAuth; the "Найти в SIMBAD" field of the object form and the telescope job form: a lookup only, nothing stored; 404 not found, 503 SIMBAD unreachable; declared before GET /objects/:name) [rate-limited: simbad_lookup, 20/300s]
GET    /objects/archive/unlinked    → Objects::unlinked (objects.manage; the names observatory-api has light frames of and no object has — deleted objects count, names compare without case, names the form can't take (spaces, length) left out —, latest night first: `name`, `frames`, `exposure`, `firstNight`, `lastNight`; the object form's "Есть в архиве, нет в каталоге"; declared before GET /objects/:name)
GET    /objects/:name/frames        → Objects::frames (public; the object's light frames from observatory-api, oldest first: `time` (UTC ISO), `filter` (site letter), `exposure`, `gain`, `offset`, `ccdTemp`, `fileName` — the observing log; 404 no such object; an archive with nothing → empty list; declared before GET /objects/:name)
GET    /objects/:name               → Objects::show   (+ `distance`, `magnitude`; from observatory-api: `statistic`/`filters`, `nights`/`firstNight`/`lastNight`, `optics` = the optical train most frames share: focal length, aperture, pixel size, sensor size, binning, plate scale; TEMPORARY, remove after May 2027: an unknown name that is an old spelling of a renamed object (`M_51` → `M51`, `ObjectArchiveNames::renamedTo()`) answers with that object, and the site, seeing another `name`, redirects to it with a 301)
POST   /objects                     → Objects::create
PATCH  /objects/:name               → Objects::update
DELETE /objects/:name               → Objects::delete

GET    /photos                      → Photos::list
GET    /photos/footprints           → Photos::footprints (public; the solved photos as frames on the sky for the star map — `photoId`, `date`, `objects`, the file, `width`/`height` of the solved file and the linear WCS `crval`/`crpix`/`cd`, newest first; cached 5 min as `photos_list_footprints`, dropped with the photo list and by `PhotosAstrometryModel` when a re-solve starts or a solve ends (found or failed), from the site and from `photos:solve` alike; declared before GET /photos/:id)
GET    /photos/:id/astrometry       → Photos::astrometry (public; the plate solve — centre, scale, rotation, WCS, annotations; in any status, 404 when it never started; declared before GET /photos/:id)
POST   /photos/:id/astrometry       → Photos::solve      (photos.manage; one step of the solve — starts it when there is none, otherwise moves it along — and returns the row; a finished solve is returned as is unless the body carries `restart: true` (the editor's "Перерешать" button), so a late poll never re-uploads the picture; the editor's browser polls it every few seconds after an upload, so there is no cron; 503 without `astrometry.apiKey`)
GET    /photos/:id                  → Photos::show       (no side effects: the view counter moved to POST /photos/:id/view)
POST   /photos/:id/view             → Photos::view       (public; +1 view, 204; sent by the photo page once open [rate-limited: views, 60/60s])
POST   /photos                      → Photos::create
POST   /photos/:id/upload           → Photos::upload     (also resets the photo's plate solve to `pending`)
PATCH  /photos/:id                  → Photos::update
DELETE /photos/:id                  → Photos::delete

GET    /events                      → Events::list   (optional `?userId=` narrows to that user's own attended events — only honoured when it matches the caller's own session, otherwise silently ignored)
GET    /events/upcoming             → Events::upcoming
GET    /events/upcoming/registered  → Events::upcomingRegistered
GET    /events/media                → EventMedia::media   (one chronological feed of both photos and videos; `mediaType`/`duration` per item)
GET    /events/:id/statistic        → Events::statistic
GET    /events/:id/registrations    → EventBookings::registrations
GET    /events/:id                  → Events::show       (no side effects: the view counter moved to POST /events/:id/view)
POST   /events/:id/view             → Events::view       (public; +1 view, 204; sent by the event page once open [rate-limited: views, 60/60s])
GET    /events/members/:id          → EventBookings::members (events.users privilege)
GET    /events/checkin/:id          → EventBookings::checkin
GET    /events/ticket/:id           → EventBookings::ticket
POST   /events                      → Events::create
PATCH  /events/:id                  → Events::update
DELETE /events/:id                  → Events::delete
POST   /events/:id/cover            → Events::cover
POST   /events/booking              → EventBookings::booking          [rate-limited: events_booking, 5/300s]
POST   /events/cancel               → EventBookings::cancel
POST   /events/payment/status       → EventBookings::paymentStatus
GET|POST /events/payment/callback   → EventBookings::paymentCallback   (Alfa-Bank server-to-server callback; HMAC-verified)
POST   /events/registrations/:id/verify-payment → EventBookings::verifyRegistrationPayment
POST   /events/registrations/:id/refund → EventBookings::refundRegistrationPayment (events.refund privilege — forced refund + cancellation)
POST   /events/media/init/:id       → EventMedia::mediaInit      (opens a chunked upload session; returns `sessionId` + server-authoritative `chunkSize`)
POST   /events/media/chunk/:sessionId → EventMedia::mediaChunk   (one chunk; idempotent per index, returns every index on disk)
POST   /events/media/finalize/:sessionId → EventMedia::mediaFinalize (assembles chunks, runs the photo pipeline or stores the video + client poster, inserts the `events_media` row)
DELETE /events/media/:sessionId     → EventMedia::mediaCancel    (declared before DELETE /events/:id)

GET    /mailings                    → Mailings::list
POST   /mailings                    → Mailings::create
POST   /mailings/unsubscribe        → Mailings::unsubscribe  (public, rate-limited, idempotent; declared before (:alphanum))
GET    /mailings/audiences          → Mailings::audiences    (mailings.manage privilege; declared before (:alphanum))
GET    /mailings/:id                → Mailings::show
PATCH  /mailings/:id                → Mailings::update
DELETE /mailings/:id                → Mailings::delete
POST   /mailings/:id/upload         → Mailings::upload
GET    /mailings/:id/preview        → Mailings::preview        (renders email_newsletter HTML, no send)
POST   /mailings/:id/test           → Mailings::test           [rate-limited: mailings_test, 5/60s]
POST   /mailings/:id/send           → Mailings::send            (the draft is claimed and its recipients queued in one transaction — a second launch gets 409; an event campaign without its event is refused, never sent to everybody; the same in PushNotifications::send)
POST   /mailings/:id/cancel         → Mailings::cancel          (only from draft/sending; mid-send also cancels queued mailing_emails rows)

GET    /push/vapid-key              → PushSubscriptions::vapidKey   (public)
POST   /push/subscribe              → PushSubscriptions::subscribe  (public — a guest may subscribe before logging in; user_id is null until claimed on login) [rate-limited: push_subscribe, 10/60s]
DELETE /push/subscribe              → PushSubscriptions::unsubscribe (isAuth only; own endpoint only)

GET    /push-notifications          → PushNotifications::list
POST   /push-notifications          → PushNotifications::create
GET    /push-notifications/audiences → PushNotifications::audiences (push.manage privilege; declared before (:alphanum))
GET    /push-notifications/:id      → PushNotifications::show
PATCH  /push-notifications/:id      → PushNotifications::update
DELETE /push-notifications/:id      → PushNotifications::delete
POST   /push-notifications/:id/upload → PushNotifications::upload
POST   /push-notifications/:id/test  → PushNotifications::test   (synchronous — sends to the admin's own subscriptions only) [rate-limited: push_notifications_test, 5/60s]
POST   /push-notifications/:id/send  → PushNotifications::send   (enqueues push_notification_deliveries, one row per subscription)

GET   /members                      → Members::list
GET   /members/:id/events           → Members::events
PATCH /members/:id/roles            → Members::updateRoles     (replaces a user's full set of assigned roles)

GET    /roles                       → Roles::list
GET    /roles/permissions           → Roles::permissions       (the fixed Permission catalog, for the role-editor checkboxes; declared before (:num))
GET    /roles/:id                   → Roles::show
POST   /roles                       → Roles::create
PATCH  /roles/:id                   → Roles::update
DELETE /roles/:id                   → Roles::delete            (strips the role from every user's `roles` array first — see UsersModel::removeRoleFromAllUsers())

GET    /comments                    → Comments::index          (+ `summary` = `{count, average}` of the entity's rated reviews)
GET    /comments/random             → Comments::random         (`?minRating=1..5`, `?minLength=` characters narrow the pick; each event review carries `entity` = the event's title + date; + `summary` of the whole type) [publiccache:60]
POST   /comments                    → Comments::create         (an event review needs a confirmed booking; a photo comment an existing photo) [rate-limited: comments_create, 10/60s]
DELETE /comments/:id                → Comments::delete

GET  /sitemap                       → Sitemap::index
```

autoRoute is disabled: every route is declared in `Routes.php` (`composer routes` lists them). All groups also register `OPTIONS (:any)` for CORS preflight.

Routes marked `[rate-limited: bucket, capacity/window]` are throttled per-IP by `RateLimitFilter` — see the Filters section below.

---

## Controllers (`app/Controllers/`)

All controllers extend `BaseApiController` (see API Responses below).

| File | Description |
|---|---|
| `Auth.php` | OAuth login via Google, Yandex, VK; passwordless magic-link email login; JWT issuance; `GET /auth/me` session check |
| `Camera.php` | Returns camera image data by numeric ID (2 s cache; a camera that doesn't answer within 3 s gets the offline placeholder, cached 30 s) |
| `Categories.php` | Lists photo/object categories (read-only, locale-aware) |
| `Comments.php` | CRUD for user comments/reviews on events and photos; soft-delete, auth required for write |
| `Equipment.php` | Lists observatory equipment (read-only) |
| `Events.php` | CRUD for stargazing events (create, update with the cover, delete), the past-events list, the upcoming event, one event, its statistics and views |
| `EventBookings.php` | The bookings of an event: booking and cancellation, the Alfa-Bank payment flow (status, callback, staff check, forced refund), the ticket/QR, the check-in, the staff's registrations and members lists |
| `EventMedia.php` | The gallery of an event: the public photo/video feed and the chunked media (photo/video) upload — init, chunks, finalize, cancel |
| `Mailings.php` | Admin mailing campaign CRUD; audience targeting, test send and bulk send via `EmailLibrary`/`EmailQueueModel` |
| `Members.php` | Admin-only list of registered users and their event history |
| `PushSubscriptions.php` | User-facing Web Push opt-in/opt-out (`GET /push/vapid-key`, `POST`/`DELETE /push/subscribe`) — no privilege check; `subscribe()` is fully public (rate-limited) so guests can opt in from the site-wide stargazing banner, and takes only endpoints of the known push services (`Config\Push::ENDPOINT_HOSTS`: the server POSTs to every stored endpoint), `unsubscribe()` still requires `isAuth` |
| `PushNotifications.php` | Admin push notification campaign CRUD; mirrors `Mailings.php` (audience targeting, test send via `WebPushLibrary`, bulk send via `PushNotificationDeliveriesModel`) — `push.manage` privilege |
| `Objects.php` | CRUD for astronomical objects catalog (locale-aware titles/descriptions); `show()` adds the SIMBAD facts (`simbadId`, `type`, `majAxis`/`minAxis`, `aliases`); `create()`/`update()` store the SIMBAD facts the form looked up (`simbad` in the body); a new object without them is looked up on create (8 s, a failure never fails the create); `simbad()` is the form's lookup; the imaging statistics, `frames()` and `unlinked()` come from the observatory's archive (`ObservatoryArchive`) |
| `Observatory.php` | Live observatory status (FEAT-30 phase 1): the agent's snapshot push, the public status and events |
| `Telescope.php` | Telescope jobs from the site (FEAT-30 phase 2): the form config, own jobs (any authenticated user), the admin queue — approve/reject/edit with optimistic `version` checks |
| `ObservatoryAgent.php` | The job sync with the observatory agent (FEAT-30 §4.3): the desired state, the agent's update batches, tonight's plan — all behind `observatoryagent` |
| `Photos.php` | CRUD for astrophoto archive; image upload via `PhotoUploadLibrary`; the plate solve of a photo (`astrometry()`, `solve()`) |
| `Relay.php` | Observatory power relay control (list state, toggle light with cooldown guard) |
| `Roles.php` | CRUD for roles (name + a set of `Permission` privileges); `permissions()` returns the fixed privilege catalog for the admin UI's checkbox list |
| `Sitemap.php` | Returns the ids of photos, objects and events with their last-modified time (ISO 8601 with the offset, the same for all three) for the frontend's `/sitemap` |
| `Statistic.php` | Imaging statistics per observing night from the observatory's archive (`ObservatoryArchive::nights()`), optionally for one month; the observatory's totals for the landing page (`ObservatoryArchive::objects()` over the catalog); the stargazing totals |

---

## Models (`app/Models/`)

All models extend `ApplicationBaseModel` (which extends CI4 `Model`) unless noted.

### Core data

| File | Table | Soft-deletes | Notes |
|---|---|---|---|
| `ApplicationBaseModel.php` | — | — | Base class; adds `prepareOutput()` for stripping `hiddenFields` |
| `UsersModel.php` | `users` | yes | `UserEntity`; `roles` is a JSON array of `user_roles.id` values (see `RolesModel`) — a user can hold several roles; `session_token` powers logout revocation — see Authentication below |
| `RolesModel.php` | `user_roles` | no | `RoleEntity`; `permissions` is a JSON array of `App\Enums\Permission` values; `getPermissionsForIds()` resolves a user's effective privileges (union across all their roles); `countUsersPerRole()` powers the "assigned to N users" delete warning (single query for all roles, not one per role); `idsExist()` validates role ids before they're persisted onto a user; `DEVELOPER_ROLE_ID` (= 1, "Разработчик") is the one hardcoded role — see "The reserved developer role" in `docs/permissions.md` |
| `EventsModel.php` | `events` | yes | `EventEntity`; bilingual fields (`title_en/ru`, `content_en/ru`) |
| `EventsMediaModel.php` | `events_media` | yes | `EventMediaEntity`; photos **and** videos uploaded to a specific event, one chronological feed (`media_type` discriminator, `duration` for video); a video's poster frame reuses the `{file_name}_preview.jpg` convention |
| `EventsMediaUploadsModel.php` | `events_media_uploads` | no | `EventMediaUploadEntity`; ephemeral bookkeeping for an in-progress chunked upload (never displayed) — `mediaFinalize()` marks it `completed` and removes the temp chunks, `mediaCancel()` deletes both; an abandoned session (no cancel) stays behind — see CLI Commands below |
| `EventsUsersModel.php` | `events_users` | yes | Pivot: user bookings/check-ins for events |
| `ObjectsModel.php` | `objects` | yes | `ObjectEntity`; PK is `catalog_name` (string, e.g. `M_31`) — the same name observatory-api keeps the frames under (`frames.object`), see `objects:archive-names`; the SIMBAD columns (`simbad_id`, `object_type`, `maj_axis`, `min_axis`, `aliases`) are returned by `getObjectsWithCategories()` for one object only |
| `ObjectCategoryModel.php` | `objects_categories` | no | Pivot: object ↔ category |
| `PhotosModel.php` | `photos` | yes | `PhotoEntity`; tracks `views` count |
| `PhotosCategoryModel.php` | `photos_categories` | no | Pivot: photo ↔ category |
| `PhotosEquipmentsModel.php` | `photos_equipments` | no | Pivot: photo ↔ equipment used |
| `PhotosFiltersModel.php` | `photos_filters` | no | Filter metadata per photo |
| `PhotosObjectModel.php` | `photos_objects` | no | Pivot: photo ↔ astronomical object; `getObjectCovers()` — the newest photo and the photo count per object, for the catalog |
| `PhotosAstrometryModel.php` | `photos_astrometry` | no | `PhotoAstrometryEntity`; one row per photo (PK `photo_id`): the plate solve from nova.astrometry.net — `status` (`pending`/`solving`/`success`/`failed`) is the state `AstrometrySolver::step()` advances, `ra`/`dec`/`radius`/`pixscale`/`orientation`/`parity` the calibration, `wcs` the parsed TAN+SIP header (JSON, what `client/utils/wcs.ts` reads), `annotations` the service's catalogue objects (JSON), `solved_width`/`solved_height` the size of the `_large` file they are in pixels of; `enqueue()` is called by `Photos::upload()`/`Photos::solve()` |
| `CategoryModel.php` | `categories` | no | Shared photo/object categories |
| `ObservatoryStatusModel.php` | `observatory_status` (+ `observatory_events`) | no | Latest agent snapshot (one row, id 1) and the event log (pruned after 90 days); `publicView()` / `recentEvents()` decide what visitors see |
| `TelescopeJobsModel.php` | `telescope_jobs` | no | Every status change is a conditional UPDATE (`cancel()`, `review()`, `edit()`), so an author, an admin and the agent never overwrite each other; `edit()` only for the version the admin saw, plan fields not while running; `format()` gives the author's name in full + avatar (a job is a public credit — decision of 2026-11-06), `own` for the viewer's jobs, managers also get `version`. Statuses and presets in `Config\Telescope` |
| `ObservatoryNightPlansModel.php` | `observatory_night_plans` | no | Tonight's plan as the agent built it, one row per night (PK `night`), kept 90 days |
| `ObservatoryEquipmentModel.php` | `observatory_equipment` | no | Equipment inventory (type, brand, model, specs) |
| `ObservatorySettingsModel.php` | `observatory_settings` | no | Key-value store for observatory config |
| `CommentsModel.php` | `comments` | yes | Comments/reviews on events and photos; `entity_type` ENUM: `event`, `photo` |
| `MailingsModel.php` | `mailings` | yes | Email campaign records (subject, content, status, send counts) |
| `MailingEmailsModel.php` | `mailing_emails` | no | Individual recipient entries per mailing |
| `MailingUnsubscribesModel.php` | `mailing_unsubscribes` | no | Unsubscribe log (email + optional user_id) |
| `PushSubscriptionsModel.php` | `push_subscriptions` | no | `PushSubscriptionEntity`; one row per browser/device opted into push; unique `endpoint`; `upsertByEndpoint()` refreshes keys instead of duplicating; `user_id` is nullable — a guest may subscribe before logging in, `upsertByEndpoint()` claims the row for a user once they do (and never downgrades an already-claimed row back to anonymous); `findAnonymous()`/`countAnonymous()` surface still-unclaimed rows so an "all" campaign reaches them directly (there's no `user_id` to join through) |
| `PushNotificationsModel.php` | `push_notifications` | yes | `PushNotificationEntity`; browser push campaign records (title/body/icon/url/status/audience/counts) — mirrors `MailingsModel` |
| `PushNotificationDeliveriesModel.php` | `push_notification_deliveries` | no | `PushNotificationDeliveryEntity`; one row per (notification, subscription) pair — mirrors `MailingEmailsModel` but keyed by subscription, not user; `subscription_id` FK is `SET NULL` (not `CASCADE`), so the row survives as a permanent send-audit record if the subscription is later hard-deleted |
| `PaymentsModel.php` | `payments` | yes | Alfa-Bank payment records for event tickets; statuses include refunding |
| `EmailQueueModel.php` | `email_queue` | no | Queued transactional/mailing emails for async sending |
| `MagicLinkTokensModel.php` | `magic_link_tokens` | no | Single-use passwordless login tokens (SHA-256 hash only, raw token never persisted); rows double as the rate-limit ledger — see `isRateLimited()` |

---

## Migration History (`app/Database/Migrations/`)

Run `ls app/Database/Migrations` for the full list. Non-obvious ones:

- `2026-12-01-100000_DropObjectsFits` — 4.19.0: drops `objects_fits_files` and `objects_fits_filters`, the portal's old copy of the FITS archive (the archive is observatory-api now). Dump both before running it: `down()` brings the tables back empty.
- `2026-11-05-100000_AddTelescopeJobs` — FEAT-30 phase 2: `telescope_jobs` (portal-owned target/plan/constraints/priority/approval with a `version`; agent-owned `progress`/`last_seq`; `repeated_at` — the job was repeated, frames before it don't count; `status` VARCHAR), `telescope_job_updates` (unique `job_id`+`seq` — the agent's idempotency log and the job timeline), no frames table (frames live in observatory-api; a job keeps counts per filter + `first_frame_at`/`last_frame_at`), `observatory_night_plans`, and the job `observatory_settings` keys (`AddTelescopeJobs::SETTINGS`; `autonomous_mode` = 0). Plain types on purpose: `tests/_support/Database/TelescopeTables` runs it on SQLite, so the job logic is tested against a real database.
- `2026-11-04-100000_AddObjectsSimbad` — `objects.simbad_id`, `object_type` (SIMBAD's short code), `maj_axis`/`min_axis` (arcmin), `aliases` (JSON list), `simbad_checked_at`; filled once for the existing objects by a since-removed command, and on `POST /objects` (FEAT-31, see `ObjectSimbadLibrary`).
- `2026-11-04-110000_AddObservatoryStatus` — `observatory_status` (latest agent snapshot) and `observatory_events`.
- `2026-11-02-100000_AddPhotosAstrometry` — `photos_astrometry`, the plate solve per photo (see `PhotosAstrometryModel`); `status` is a VARCHAR, not an ENUM, so the migration also runs on SQLite.
- `2026-10-30-100000_ObjectsRedesign` — `objects.distance` (light years) / `objects.magnitude` (optional, editor-filled facts for the object page) and the (`object`, `date_obs`) index on `objects_fits_files` (dropped with the table in 4.19.0).

- `2026-08-13-100001_AddRolesTable` — seeds 3 starter roles (Разработчик/Команда/Охрана); role id 1 ("Разработчик") is reserved, see `RolesModel::DEVELOPER_ROLE_ID`.
- `2026-08-13-100002_AddUsersRolesColumn` — adds `users.roles JSON`, backfilled from the legacy `users.role` ENUM, which is left in place as a rollback safety net.
- `2026-08-17-110000_FixPushNotificationDeliveriesSubscriptionCascade` — `push_notification_deliveries.subscription_id` FK is `SET NULL`, not `CASCADE`, so a delivery row survives when `system:cron` deletes an expired subscription.
- `2026-08-21-100000_RenameEventsPhotosToEventsMedia` — `events_photos` → `events_media`; the index is renamed with a raw `ALTER TABLE ... RENAME INDEX`, since `RENAME TABLE` keeps index names verbatim and Forge has no `renameIndex`.
- `2026-11-03-100000_AddEventsDateIndex` — index `events_date` on `events.date`, the column every public events query filters and sorts by.

---

## Key Conventions

### Query Builder
- Use `select()`, not `selectRaw()` — CI4's Query Builder has no `selectRaw()` method.
- Use `$db->table()` or model query builder methods. Raw SQL goes in `$db->query()`.

### Comment authors
- `CommentsModel::getRatingSummary()` is the headline rating (count of rated visible reviews + their average to a tenth), of a type or of one entity.
- `CommentsModel::getForEntity()` and `getRandom()` return the author as `{ id, name, avatar }` with the name truncated to "FirstName L." for privacy (a telescope job, unlike a comment, shows the author's full name).

### API Responses
- All JSON responses use **camelCase** field names.
- Formatting is done in the model/entity layer (or entity `__get` casts), not in the controller.
- All controllers extend `App\Controllers\BaseApiController` (not `ResourceController`/`ResponseTrait` directly). Success responses still go through `$this->respond($data)`; errors use its helpers — `respondError()`, `respondValidationErrors()`, `respondNotFound()`, `respondUnauthorized()`, `respondForbidden()`, `respondConflict()`, `respondServerError()` — which all produce the same envelope: `{"message": "..."}`, or `{"message": "...", "errors": {"field": "..."}}` for validation. The HTTP status carries the error's type (400/401/403/404/409/500); the body never repeats it. A campaign's image (a mailing's attachment, a push icon) is checked and stored by `storeAttachmentImage()` of the same class. Any exception that escapes a controller uncaught still lands in this same shape via `App\Libraries\ApiExceptionHandler` (see `Config\Exceptions::handler()`).
- **Never surface a technical/parameter-shape message to the client.** If a failure is reachable only via a direct API call or a frontend bug — not anything a real user did through the intended UI (a missing/invalid query or body param the frontend always sends correctly, e.g. `entityType`/`entityId`, `id`, `mail`) — use `respondInvalidRequest(string $logReason)` instead of a translated, parameter-naming message: it logs `$logReason` for debugging and always returns the same generic `App.invalidRequest` text to the client. Two reasons: the message would be meaningless to a user who never typed anything the parameter refers to, and naming internal parameter/field names in a client-visible message leaks the API's contract to anyone probing it. This does **not** apply to real form validation or business-rule conflicts (wrong ticket count, event already booked, name already taken, OAuth provider didn't return an email, ...) — those are genuinely reachable by a user through the UI and must keep a message that actually helps them fix it.

### Soft Deletes
- Most models set `$useSoftDeletes = true` with a `deleted_at DATETIME NULL` column.
- Never use hard deletes unless the model explicitly omits soft-delete. One deliberate exception: `Objects::delete` removes the object for good.

### Authentication
- Auth is JWT-based, validated via the `auth` helper in `SessionLibrary`.
- Instantiate in controller: `$this->session = new SessionLibrary();`
- Check auth: `$this->session->isAuth` (bool)
- Get current user: `$this->session->user` (returns `UserEntity | null`)
- Check a privilege: `$this->session->can(Permission::X)` (bool) — resolved from the union of every role in `$this->session->user->roles`; no admin bypass, see `docs/permissions.md`
- **Token lifetime is intentionally long** (`auth.token.live`, currently 180 days) — logout does not shorten it. Instead, revocation is layered on top via `users.session_token`:
  - The JWT carries a `sid` claim = `users.session_token` at issuance time (`generateAuthToken($email, $sessionToken)`).
  - `validateAuthToken()` rejects the token if `sid` doesn't match the user's current `session_token` (or if it's `NULL`) — checked on every request, piggybacking on the user row `SessionLibrary` already loads (no extra query).
  - On login (`Auth::_serviceAuth()`, `Auth::verifyMagicLink()`), `Auth::ensureSessionToken()` generates a `session_token` only if the user doesn't already have one — logging in on a new device does **not** invalidate sessions already active elsewhere.
  - `POST /auth/logout` (`Auth::logout()`) clears `session_token` to `NULL`, instantly invalidating every token issued to that user, on every device, regardless of `exp`. The next login mints a fresh `session_token` and full-lifetime tokens work normally again.
  - `session_token` is never exposed in API responses — `Auth::responseAuth()` strips it from the returned user object the same way it strips `auth_type`; the raw `roles` id array is likewise replaced with `roles` (role names, display-only) and `permissions` (the flat privilege list actually used for access checks).

### Bilingual Content
- Events and Objects store bilingual text as separate columns: `title_en`, `title_ru`, `content_en`, `content_ru`, etc. Event location (`location`, `address`, `latitude`, `longitude`, `min_age`) is single-language.
- Locale is resolved per-request via `LocaleLibrary`.

### Event Location & Map
- `events` columns: `location` (venue name), `address` (free-text), `latitude`/`longitude` (`DECIMAL(10,7)`, default the observatory's usual field), `min_age` (nullable), `end_date` (nullable).
- `address`/`latitude`/`longitude` (not `location`, `min_age`, or `end_date`) are stripped from the API response until the viewer has a booking for an *upcoming* event that `requires_registration` — see `EventsModel::isUpcoming()` and the gating in `Events::show()`/`Events::upcoming()`. `location` (the general venue name) is always public. Past events and no-registration events are never gated. `Events::show()` also exempts a viewer holding `EVENTS_UPDATE` (staff editing the event on `/stargazing/form`), regardless of their own booking status — `Events::upcoming()` (the public homepage widget) has no such exemption since it's never used for editing.
- No `yandex_map_link`/`google_map_link` columns anymore — the frontend generates map links on the fly from coordinates (`client/utils/maps.ts`).

### Language Files
- Located in `app/Language/en/` and `app/Language/ru/`.
- Files: `App.php`, `Auth.php`, `Comments.php`, `Events.php`, `General.php`, `Mailings.php`, `Members.php`, `Objects.php`, `Photos.php`, `PushNotifications.php`, `Relay.php`, `Roles.php`, `Telescope.php`, `Validation.php` (plus, in `ru/`, the framework's own files translated: `Files.php`, `Email.php`, …).
- Never name a lang file after a framework one (`Files`, `Validation`, …) for a new namespace — it collides with CI4's system language files.
- Load with: `lang('Events.someKey')` after `LocaleLibrary` sets the locale.

### Libraries (`app/Libraries/`)
| Library | Purpose |
|---|---|
| `SessionLibrary` | JWT validation, populates `$this->session->user` and `->isAuth` |
| `LocaleLibrary` | Sets CI4 locale from request header or user preference |
| `EmailLibrary` | Wraps CodeIgniter email service for mailing campaigns |
| `EmailQueueProcessor` / `PushQueueProcessor` | The send steps of `system:cron`: one batch of the transactional outbox, the mailing campaigns (day/hour caps) or the push deliveries; the mailer / push client is built only when something is queued |
| `RelayLibrary` | HTTP communication with the RODOS relay board (3 s read / 5 s write timeouts, so a hung link never blocks the dashboard) |
| `PhotoUploadLibrary` | Handles photo file validation, resizing (`_small` 160×36 strip, `_thumb` 160×160 square, `_medium` 500×400, `_large` 4096 wide), and storage |
| `GoogleClient` / `YandexClient` / `VkClient` | OAuth provider integrations |
| `PaymentLibrary` | Gateway-agnostic payment orchestration (uses `PaymentGatewayInterface`); `releaseExpired()` checks the expired holds with the bank and fails one still without an outcome `STALE_HOLD_HOURS` (24) after it expired |
| `EventBookingLibrary` | A booking against its payment, shared by `Events`, `EventBookings` and `system:cron`: `releaseExpiredBookings()`, `reconcileBooking()` (paid → confirm + ticket email, or refund when the seat is gone; failed/canceled → the booking failed), `settleCancelledPayment()` (the owner cancelled: refund what is paid, leave an unpaid payment to the cron), `buildTicketData()`, `queueTicketEmail()` |
| `PaymentGatewayInterface` | Contract a new payment provider must implement |
| `AlfaBankClient` | Current `PaymentGatewayInterface` implementation; test/production environment switch |
| `EventCoverLibrary` | The cover of an event: whatever is uploaded (on `POST /events` and `POST /events/:id/cover`) is stored as WebP (at most 1920 px wide, quality 85) + its 585×400 `_preview`, under a new name every time (`cover-<random>.webp`, `cover_file_name` in the row): a replaced cover gets a new address, so no cache shows the old one; the files of the earlier cover (any format) are removed once the event points at the new one. `toWebp()` converts a cover stored before (`events:covers-webp`) |
| `TicketLibrary` | Renders event ticket PNGs (static background asset + QR code) for check-in |
| `CalendarLibrary` | Builds ICS calendar attachments for event emails |
| `ApiExceptionHandler` | Renders uncaught exceptions in the `{message, errors?}` envelope (`Config\Exceptions::handler()`) |
| `WebPushLibrary` | Thin wrapper around `Minishlink\WebPush\WebPush` (VAPID keys from `Config\Push`); throws `WebPushExpiredSubscriptionException` on HTTP 404/410 |
| `AstrometryClient` | nova.astrometry.net API (key from `Config\Astrometry` / `astrometry.apiKey`): login, image upload, submission → job → calibration/annotations, and `parseWcsHeader()` for the WCS FITS header; every failure is a `RuntimeException` |
| `SimbadClient` | SIMBAD lookup (FEAT-31, mirrors in `Config\Simbad`, overridable in `.env`): the Sesame resolver (any name → SIMBAD main id, J2000 position, type, aliases) + SIMBAD TAP (size, V magnitude); `queryName()` turns our names into Sesame's (`Sh2_103` → `Sh 2-103`, `2023ixf` → `SN 2023ixf`), `alias()` keeps only the names people use; null when not found, `RuntimeException` when unreachable |
| `ObjectSimbadLibrary` | Decides what of a SIMBAD answer an object gets: within `Simbad::MATCH_DEGREES` (2°) of our position → type, size, aliases, the magnitude when empty (not for nebulae: their V is a central star's), our coordinates kept; farther → nothing (the editor checks it with "Найти в SIMBAD"); moving bodies (categories 8/9/10/12) are never looked up |
| `ObservatoryArchiveClient` | HTTP calls to observatory-api (`Config\ObservatoryArchive`: `observatoryApi.baseURL`, `observatoryApi.key` — a read-only `--reader` key, the archive answers a reader nothing but its `GET /frames` and `GET /stats/*`; 5 s timeout); a 404 is null only where the caller asks for it and the body is the archive's own "no such object" (`stats/object?name=`: no frames) — the 404 of a wrong address or of an archive older than 1.7.0 is a failure —, every other failure a `RuntimeException` |
| `ObservatoryArchive` | The archive in the portal's shapes: `objects()` (every object's frames/exposure per filter, nights), `object()` (+ `optics`), `frames()` (all pages of an object's light frames), `nights()` (per night: frames, exposure, objects); filters as the site's letters (`mappingFilters()`), nights from local noon (`TIMEZONE` +05:00). Each answer cached a day (`archive_*`); the last good one is kept without expiry and served when a call fails (down, slow, no key, a 404, a body without a `data` list or of the wrong shape, an empty list where the last one was full) — and one `archive_down` mark then spares the archive every call for 10 min; nothing cached → the empty value, never an error; `failed()` tells the caller (the catalog doesn't keep its own 5-min cache then), `fetchedAt()` how old the oldest answer returned is (the stale copy keeps its own time). `warm()` (from `system:cron`) fetches the catalog's and the nights' answers again in their last hour, so a visitor's request never waits on the archive for them; no manual reset: a new night shows up within a day |
| `ObjectArchiveNames` | `plan()` matches the objects' names to the archive's (`key()`: no separators, case or leading zeros — `M31` = `M_31` = `M031`; a target the form can't take — `isValidName()`: 2–40 characters, no spaces, not the archive's `_UNKNOWN` (frames without an object name: `isReserved()`, refused by `POST /objects` and every command) — is reported, not renamed to); `rename()` renames an object everywhere: the row (deleted too), `objects_categories`, `photos_objects`, `telescope_jobs.object`, the star map `<name>.png`; `renamedTo()` — TEMPORARY, remove after May 2027: the one live object an old name differs from by separators, case or leading zeros alone |
| `ObjectArchiveSync` | The catalog against the archive, for `objects:archive-sync`: `plan()` — archive names to create, names that are another spelling of an object (never created: a rename), names the form can't take, objects without frames, what each object lacks (SIMBAD facts, description, categories, picture); `draft()` — the row of a new object: the archive's name, a title (`SimbadClient::queryName()`), SIMBAD's position and facts and a category from its type (`categoryFor()`), or — SIMBAD doesn't know the name, or knows it more than 2° from the frames — the centre of the latest frame (`position` of observatory-api's `stats/object`) and a comet's category by its name; `create()` stores it with its categories; `refresh()` fills the SIMBAD facts of an existing object |
| `TelescopeSettings` | The job settings from `observatory_settings`, typed; a missing or broken value falls back to the default (never opens a limit), the altitude floor never below 15° |
| `TelescopeJobValidator` | Pure check of a job's target, plan and constraints → table values; users within the limits from the settings, `telescope.manage` within the physical bounds of `Config\Telescope`; wheel filters and the altitude floor bind everybody |
| `TelescopeAgentSync` | The portal side of the agent sync: `expireOverdue()`, `desiredState()`, `applyUpdates()` — per job `seq` (seen → duplicate, next → applied, gap → the batch stops with `lastSeq`); a transition that doesn't fit the status still consumes its seq (`telescope_job_updates.applied = 0`) so the outbox never sticks; an update that happened before the job's `repeated_at` (the previous run, left in the agent's outbox) is ignored the same way; `progress` is absolute counts per filter + the frames' time window — no frames are stored (they live in observatory-api); every change is a conditional UPDATE on `last_seq` + status, retried when the site changed the job meanwhile |
| `TelescopeMailer` | Queues the author's e-mails (approved / rejected / first frames / completed / expired, in the author's language); a failure is logged, never thrown |
| `AstrometrySolver` | The plate solve as a state machine advanced one non-blocking step at a time (`step()`): `pending` → upload the `_large` file → `solving`; `solving` → ask for the job and its status → `success` (calibration + WCS + annotations stored) or `failed` (reason in `error`; a job older than 30 min times out). Driven by `Photos::solve()` from the editor's browser, or by `photos:solve` in a loop |

### Filters (`app/Filters/`)
| Filter | Purpose |
|---|---|
| `PublicCacheFilter` | `Cache-Control: public, max-age=N, stale-while-revalidate=4N` on viewer-independent public GETs (catalogue, photos, categories, equipment, an object's frames, statistics, random comments, sitemap). Alias `publiccache`, applied per route as `['filter' => 'publiccache:<seconds>']`; only a 200 to a request without an `Authorization` header gets the header, with `Vary: Locale, Authorization` (the body depends on the `Locale` header). The default `no-store` is removed first — CI4's `setHeader()` appends to a multi-value header. |
| `RateLimitFilter` | Per-IP token-bucket throttling for abuse-prone public routes. Registered as alias `ratelimit` in `Config/Filters.php`; applied per-route via `['filter' => 'ratelimit:<bucket>,<capacity>,<seconds>']` (see route table above for current buckets). Disabled when `ENVIRONMENT === 'testing'` since the `file` cache backend is shared across test cases. Uses CI4's built-in `Services::throttler()`. |
| `SecureHeaders` (CI4) | Global `after` filter (alias `secureheaders`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` and the like on every response of the app; the static files of `public/` get `nosniff` from `public/.htaccess` |
| `NoIndexFilter` | Global `after` filter (alias `noindex`): `X-Robots-Tag: noindex` on every response that goes through the app, so search engines don't index the API's JSON. The photos and covers in `public/` are static files the web server sends itself and stay indexable for image search |
| `ObservatoryAgentFilter` | Alias `observatoryagent`: only lets through `Authorization: Bearer <observatory.agentToken>` (constant-time compare; a token shorter than 32 characters or none refuses everything) — the observatory agent's endpoints |

### CLI Commands (`app/Commands/`)
| Command | Group | Purpose |
|---|---|---|
| `system:cron` | system | The API's one cron job, every minute, in one process: frees the seats of expired unpaid bookings (`EventBookingLibrary::releaseExpiredBookings()`, the same as the site: each payment checked with the bank first, one paid after its hold expired is confirmed with the ticket or refunded, one the bank gave no outcome for is failed after `PaymentLibrary::STALE_HOLD_HOURS`), then sends the transactional emails and the mailing campaigns (`EmailQueueProcessor`, campaigns under the `Config\MailingLimits` day/hour caps) and the Web Push deliveries (`PushQueueProcessor`, batch 50, no cap; a 404/410 subscription is deleted), then keeps the archive's answers for the catalog and the statistics fresh (`ObservatoryArchive::warm()`: a call to observatory-api once a day, in the last hour before the cached answer expires). An idle minute is one indexed query per queue (`hasQueued()`) and no output; the mailer and the push client are built before the first row, so a broken config fails the run and leaves the queue as is; a run that outlives its minute holds `writable/cron.lock` and the next one exits, so nothing is sent twice; a failing step is logged and the next one runs |
| `events:covers-webp` | Events | One-time: converts the covers stored before WebP (JPEG/PNG/GIF, deleted events too) to `cover-<random>.webp` + preview and points the event at them (`EventCoverLibrary::toWebp()`), the old files removed only after the row is updated; a report only, unless `--apply`; `--keep` leaves the old files, `--event ID` one event. A PNG poster shrinks ~8× |
| `objects:archive-names` | Observatory | Renames the objects to the names observatory-api keeps their frames under (`ObjectArchiveNames`): a report of what matches, what would be renamed, what is ambiguous or taken, what has no frames and what the archive has with no object; `--apply` renames, `--map "OLD=NEW,…"` decides by hand. A renamed object's old address redirects to the new one while `renamedTo()` is kept. Run once after the 4.19.0 deploy, then whenever a name differs |
| `objects:archive-sync` | Observatory | Compares the catalog with observatory-api (`ObjectArchiveSync`): a report of the archive's names without an object, other spellings of existing objects, objects without frames and what the objects lack; `--create` makes an object of every new archive name (public at once: title, position, category, SIMBAD facts — the description and the picture are filled in the object form), narrowed by `--only "A,B"` / `--skip "A,B"`; `--refresh` looks up in SIMBAD the objects without SIMBAD facts. Run `objects:archive-names` first: a name that is only another spelling is a rename, not a new object |
| `photos:solve` | Observatory | Plate-solves photos from the command line by looping `AstrometrySolver::step()` (about a minute each): `--limit N` (default 3) rows in progress, `--all` first queues every never-solved photo (the one-time backfill of the archive), `--photo ID` (re)solves one photo. Spark passes options as `--name value`; the command also accepts `--name=value`. Not a cron job — new uploads are solved from the editor's browser via `POST /photos/:id/astrometry` |

The hosting cron (outside this repo) runs `php8.4 <path>/spark system:cron` every minute (`* * * * *`).

There is no automatic cleanup of abandoned chunked uploads (tab closed or network dropped without a cancel): their parts stay in `UPLOAD_EVENTS/{eventId}/tmp/{sessionId}/` and the `events_media_uploads` row stays `uploading`/`finalizing`. Uploads are rare, so these are removed by hand on the server.

### IDs
- Most models use `$useAutoIncrement = false` with string `uniqid()` PKs from `ApplicationBaseModel::generateId` (`beforeInsert`).
- Auto-increment integer PKs: `CategoryModel`, `RolesModel`, `ObservatoryEquipmentModel`.

### Testing
- Always run `composer test` after any change.
- Tests live in `server/tests/` and use PHPUnit 12.5 against in-memory SQLite (`phpunit.xml.dist`) — no live DB needed.
- Layout: `tests/unit/{Entities,Helpers,Libraries,Models}`, `tests/feature` (controller guards), `tests/database` (against real tables on SQLite — `TelescopeTables` creates the telescope ones from their migrations), fixtures in `tests/_support/`.
