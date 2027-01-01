<?php

namespace App\Controllers;

use App\Entities\EventEntity;
use App\Enums\Permission;
use App\Libraries\EventBookingLibrary;
use App\Libraries\EventCoverLibrary;
use App\Libraries\LocaleLibrary;
use App\Libraries\PaymentLibrary;
use App\Libraries\SessionLibrary;
use App\Models\CommentsModel;
use App\Models\EventsMediaModel;
use App\Models\EventsUsersModel;
use App\Models\PaymentsModel;
use CodeIgniter\HTTP\ResponseInterface;
use CodeIgniter\I18n\Time;
use Config\Services;
use Exception;

/**
 * Class Events
 * @package App\Controllers
 *
 * @method ResponseInterface upcoming() Retrieves the upcoming event details.
 * @method ResponseInterface list() Retrieves a list of past events with localized details.
 * @method ResponseInterface show(int|null $id) Retrieves detailed information for a specific past event by its ID with localized content.
 * @method ResponseInterface create() Creates a new event with the provided details.
 * @method ResponseInterface delete(int|null $id) Deletes an event by its ID.
 * @method ResponseInterface statistic($id = null) Returns aggregated statistics for an event.
 */
class Events extends BaseApiController
{
    // Default venue coordinates, used when a new event is created without an
    // explicit pin (matches the `events` table column defaults).
    private const DEFAULT_LATITUDE  = 51.8250225;
    private const DEFAULT_LONGITUDE = 55.7107200;

    private SessionLibrary $session;

    protected $model;

    public function __construct()
    {
        LocaleLibrary::init();

        $this->session = new SessionLibrary();
        $this->model   = new \App\Models\EventsModel();
    }

    public function upcoming(): ResponseInterface
    {
        try {
            $locale    = $this->request->getLocale();
            $eventData = $this->model->getUpcomingEvent($locale);

            if (empty($eventData)) {
                return $this->respond('');
            }

            $eventUsersModel = new EventsUsersModel();

            // Free seats held by expired, unpaid reservations before counting
            // tickets or resolving the current user's booking state, so a stale
            // pending booking does not linger or occupy capacity. Only an event
            // that takes bookings can have any: for the rest this is skipped, so
            // a guest GET never touches the payment gateway without a reason.
            if ($eventData->requiresRegistration) {
                (new EventBookingLibrary())->releaseExpiredBookings($eventUsersModel, new PaymentLibrary());
            }

            $bookedEvents    = $this->session->isAuth && $this->session->user->id
                ? $eventUsersModel->where(['event_id' => $eventData->id, 'user_id' => $this->session->user->id])->first()
                : false;

            $currentTickets = $eventUsersModel
                ->selectSum('adults')
                ->where('event_id', $eventData->id)
                ->whereIn('status', ['pending', 'confirmed'])
                ->first();

            $currentTickets = (int) $currentTickets->adults;

            $eventData->registered = false;

            if ($bookedEvents) {
                $eventData->registered    = true;
                $eventData->bookedId      = $bookedEvents->id;
                $eventData->bookingStatus = $bookedEvents->status;
                $eventData->canceled      = !empty($bookedEvents->deleted_at);
                $eventData->members       = [
                    'adults'       => $bookedEvents->adults ?? 0,
                    'children'     => $bookedEvents->children ?? 0,
                    // Exposed so a declined/expired payment can be retried
                    // (new order for the same resurrected booking) without
                    // re-entering the children's ages.
                    'childrenAges' => $bookedEvents->children_ages ?? []
                ];

                // A pending booking holds the seat until its payment expires.
                // Expose the order so the UI can show a countdown and a
                // "return to payment" button that resumes the same Alfa-Bank order.
                if ($bookedEvents->status === 'pending' && !empty($bookedEvents->payment_id)) {
                    $payment = (new PaymentsModel())->find($bookedEvents->payment_id);

                    if ($payment && $payment->status === 'pending') {
                        // Send remaining seconds, not an absolute timestamp: the
                        // stored value is app-timezone wall-clock and serialising
                        // it lets the client misread the zone. A server-computed
                        // diff (absolute timestamps) is timezone-proof.
                        $expiresInSeconds = max(
                            0,
                            Time::parse((string) $payment->expires_at, 'UTC')->getTimestamp() - Time::now('UTC')->getTimestamp()
                        );

                        $eventData->payment = [
                            'orderId'          => $payment->order_id,
                            'formUrl'          => $payment->form_url,
                            'expiresInSeconds' => $expiresInSeconds,
                        ];
                    }
                }
            }

            // The address is a perk of a live booking (a failed one — a declined or
            // expired payment — is kept in the table but is not one); an event without
            // registration has nothing to gate (same rule as show())
            $hasLiveBooking = $bookedEvents && in_array($bookedEvents->status, ['pending', 'confirmed'], true);

            if ($eventData->requiresRegistration && !$hasLiveBooking) {
                unset($eventData->address, $eventData->latitude, $eventData->longitude);
            }

            $eventData->max_tickets = $eventData->max_tickets - $currentTickets;

            if ($eventData->max_tickets < 0) {
                $eventData->max_tickets = 0;
            }

            unset($eventData->created_at, $eventData->updated_at, $eventData->deleted_at);

            return $this->respond($eventData);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Returns the next upcoming event the authenticated user is registered for.
     */
    public function upcomingRegistered(): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        $locale = $this->request->getLocale();

        $eventUsersModel = new EventsUsersModel();
        $booking = $eventUsersModel->getUpcomingRegisteredBooking($this->session->user->id);

        if (empty($booking)) {
            return $this->respond(['item' => null]);
        }

        // Locale-resolved, camelCased event data — same shape as every other
        // event response (Events::show(), Events::upcoming()) — so the client
        // can reuse the same components regardless of which endpoint served it.
        $eventData = $this->model->getPastEventsList($locale, $booking->event_id);

        if (empty($eventData)) {
            return $this->respond(['item' => null]);
        }

        $event = $eventData[0];

        $event->bookedId      = $booking->booking_id;
        $event->registered    = true;
        $event->bookingStatus = $booking->status;
        $event->members       = [
            'adults'   => (int) $booking->adults,
            'children' => (int) $booking->children
        ];

        // A pending booking still holds its seat on a payment timer — expose the
        // order so the profile can render the same countdown / "return to
        // payment" panel as the stargazing page, instead of showing nothing
        // while the payment is still being reconciled (e.g. the user paid but
        // closed the bank tab before it redirected back).
        if ($booking->status === 'pending' && !empty($booking->payment_id)) {
            $payment = (new PaymentsModel())->find($booking->payment_id);

            if ($payment && $payment->status === 'pending') {
                $expiresInSeconds = max(
                    0,
                    Time::parse((string) $payment->expires_at, 'UTC')->getTimestamp() - Time::now('UTC')->getTimestamp()
                );

                $event->payment = [
                    'orderId'          => $payment->order_id,
                    'formUrl'          => $payment->form_url,
                    'expiresInSeconds' => $expiresInSeconds
                ];
            }
        }

        return $this->respond(['item' => $event]);
    }

    /**
     * Retrieves a list of past events with localized details and returns them in a structured response.
     *
     * This method fetches the list of past events using the specified locale, which is obtained from the
     * request object. The response includes the count of events and an array of event items.
     * If an error occurs, a server error response is returned and the exception is logged.
     *
     * @return ResponseInterface Returns a JSON response with the count and items or an error message on failure.
     */
    public function list(): ResponseInterface
    {
        $locale = $this->request->getLocale();
        $userId = $this->request->getGet('userId', FILTER_SANITIZE_FULL_SPECIAL_CHARS, FILTER_FLAG_STRIP_LOW | FILTER_FLAG_STRIP_HIGH);
        $userId = $userId !== '' ? $userId : null;

        $sessionUserId = $this->session->isAuth ? $this->session->user->id : null;

        // A `userId` that isn't the caller's own id is silently ignored — never
        // used to filter, never used to attach the viewer-scoped fields below.
        // Honouring an arbitrary id here (or even 403-ing on a mismatch) would
        // let anyone probe "was user X at event Y" / "did user X review it" for
        // any id; the only supported use is a user filtering their own history
        // (the profile page), which is why the check is an exact match against
        // the current session rather than a permission.
        $isOwnUserId = $userId !== null && $sessionUserId !== null && $userId === $sessionUserId;

        try {
            // Fetch data from models — filtered to $userId's own bookings only
            // when it's genuinely their own id; otherwise behaves exactly like
            // the plain, unfiltered call.
            $result = $this->model->getPastEventsList($locale, null, $isOwnUserId ? $userId : null);

            $eventUsersModel = new EventsUsersModel();
            $usersData = $eventUsersModel->getUsersCountGroupedByEventId(
                array_map(static fn ($event) => $event->id, $result)
            );

            // Convert $usersData to an associative array for fast lookup by event_id
            $usersDataByEventId = [];
            foreach ($usersData as $item) {
                $usersDataByEventId[$item->event_id] = $item;
            }

            foreach ($result as $event) {
                if (isset($usersDataByEventId[$event->id])) {
                    $item = $usersDataByEventId[$event->id];
                    $event->members = (object) [
                        'total'    => $item->total_adults + $item->total_children,
                        'adults'   => $item->total_adults ?? 0,
                        'children' => $item->total_children ?? 0
                    ];
                }
            }

            // Viewer-scoped "did I attend this event / did I already review
            // it" flags — attached for an authenticated session as long as it
            // isn't being asked to look through someone else's `userId` (see
            // above). This runs for a plain request too (not just the
            // self-filtered one), so the same cards on /stargazing and
            // /stargazing/history pick up a "Посещено"/review badge for any
            // event the logged-in viewer personally attended, not only inside
            // their filtered profile history.
            if ($sessionUserId !== null && ($userId === null || $isOwnUserId)) {
                $eventIds = array_map(static fn ($event) => $event->id, $result);

                $bookingsByEventId = [];
                foreach ($eventUsersModel->getBookingsForUserByEventIds($sessionUserId, $eventIds) as $booking) {
                    $bookingsByEventId[$booking->event_id] = $booking;
                }

                $reviewedEventIds = array_flip((new CommentsModel())->getReviewedEventIds($sessionUserId, $eventIds));

                foreach ($result as $event) {
                    if (isset($bookingsByEventId[$event->id])) {
                        $booking = $bookingsByEventId[$event->id];
                        $event->registered    = true;
                        $event->bookedId      = $booking->id;
                        $event->bookingStatus = $booking->status;
                    } else {
                        $event->registered = false;
                    }

                    $event->hasReviewed = isset($reviewedEventIds[$event->id]);
                }
            }

            // Return the response with count and items
            return $this->respond([
                'count' => count($result),
                'items' => $result
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Counts one view of an event. Called by the event page from the browser once it
     * is open, so server renders and crawlers no longer inflate the counter, and a GET
     * stays free of writes.
     *
     * @param string|null $id The event ID.
     * @return ResponseInterface 204 whether or not the event exists.
     */
    public function view($id = null): ResponseInterface
    {
        if (is_string($id) && $id !== '') {
            $this->model->incrementViews($id);
        }

        return $this->response->setStatusCode(204);
    }

    /**
     * Retrieves detailed information for a specific past event by its ID with localized content.
     *
     * This method fetches event details based on the provided event ID, utilizing the specified locale
     * from the request to return translated content if available. If the event is not found, a 404
     * response is returned. Additionally, any exceptions encountered are logged, and a server error
     * response is returned.
     *
     * @param int|null $id The ID of the event to retrieve. Defaults to null.
     *
     * @return ResponseInterface Returns a JSON response with the event details if found, or a 404
     * error response if the event does not exist. In case of an error, a server error message is returned.
     */
    public function show($id = null): ResponseInterface
    {
        $locale = $this->request->getLocale();

        try {
            // Fetch data from models
            $result = $this->model->getPastEventsList($locale, $id);

            if (empty($result)) {
                return $this->respondNotFound();
            }

            $event = $result[0];

            $eventUsersModel = new EventsUsersModel();

            // The exact address and coordinates are only shown once the viewer
            // has a booking for the event — same rule as Events::upcoming().
            // `location` (general venue name) stays public. Past events have
            // nothing left to protect, so they're exempt. Staff who can edit
            // the event are exempt too — otherwise EVENTS_UPDATE staff editing
            // an event they haven't personally booked would see the address
            // field silently blank out on /stargazing/form (nothing wrong on
            // save, since the omitted field is just left unchanged there, but
            // confusing/misleading to look at while editing).
            if ($event->requiresRegistration && $this->model->isUpcoming($event)) {
                $canEditEvent = $this->session->isAuth && $this->session->can(Permission::EVENTS_UPDATE);

                $hasBooking = $this->session->isAuth && $this->session->user->id
                    ? $eventUsersModel
                        ->where(['event_id' => $id, 'user_id' => $this->session->user->id])
                        // A failed booking (declined or expired payment) stays in the table
                        ->whereIn('status', ['pending', 'confirmed'])
                        ->first()
                    : false;

                if (!$canEditEvent && !$hasBooking) {
                    unset($event->address, $event->latitude, $event->longitude);
                }
            }

            $usersCount = $eventUsersModel->getUsersCountByEventId($id);

            if ($usersCount->total_adults || $usersCount->total_children) {
                $event->members = (object) [
                    'total'    => $usersCount->total_adults + $usersCount->total_children,
                    'adults'   => $usersCount->total_adults ?? 0,
                    'children' => $usersCount->total_children ?? 0
                ];
            }

            return $this->respond($event);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Returns aggregated statistics for a specific event.
     *
     * Restricted to users with the `admin` or `moderator` role.
     * Delegates all aggregation to EventsUsersModel::getStatisticByEventId().
     *
     * @param string|null $id The event ID.
     * @return ResponseInterface JSON response with aggregated statistics or an error on failure.
     */
    public function statistic($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_STATISTIC)) {
            return $this->respondForbidden();
        }

        try {
            if (empty($id)) {
                return $this->respondInvalidRequest('statistic() called without an event id');
            }

            $eventUsersModel = new EventsUsersModel();
            $statistic = $eventUsersModel->getStatisticByEventId($id);

            return $this->respond($statistic);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * The event's end from the request (`endDate`, Orenburg wall-clock time) as UTC: null when
     * none was sent, the validation error when it can't be read or isn't after the start.
     */
    private function parseEndDate(array $input, string $startUtc): string|ResponseInterface|null
    {
        if (!isset($input['endDate'])) {
            return null;
        }

        $endUtc = $this->parseOrenburgDateTime($input['endDate']);

        if ($endUtc === null) {
            return $this->respondValidationErrors(['endDate' => lang('Events.invalidDateFormat')]);
        }

        if ($endUtc <= $startUtc) {
            return $this->respondValidationErrors(['endDate' => lang('Events.invalidEventEndDate')]);
        }

        return $endUtc;
    }

    /**
     * Parses a wall-clock string as Orenburg/Yekaterinburg local time and
     * converts it to a UTC datetime string for storage. Returns null when
     * the input cannot be parsed as a date, so callers can return a 400
     * instead of letting a malformed date fall through to a generic 500.
     */
    private function parseOrenburgDateTime(string $value): ?string
    {
        try {
            return Time::parse($value, 'Asia/Yekaterinburg')->setTimezone('UTC')->toDateTimeString();
        } catch (\Exception $e) {
            return null;
        }
    }

    /**
     * Creates a new event with the provided details.
     *
     * Validates user permissions and input data, processes the uploaded cover image,
     * converts event and registration dates to UTC, and saves the event.
     * Returns the created event data or an error response on failure.
     *
     * @return ResponseInterface JSON response with the created event or error message.
     */
    public function create(): ResponseInterface {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_CREATE)) {
            return $this->respondForbidden();
        }

        $input = $this->request->getPost();
        $file  = $this->request->getFile('upload');

        $requiresRegistration = true;

        if (isset($input['requiresRegistration'])) {
            $requiresRegistration = filter_var($input['requiresRegistration'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);

            if ($requiresRegistration === null) {
                return $this->respondValidationErrors(['requiresRegistration' => lang('Events.invalidRequiresRegistrationValue')]);
            }
        }

        $rules = [
            'title'             => 'required|string|max_length[250]',
            'content'           => 'if_exist|string',
            'tickets'           => 'required|integer|greater_than[0]|less_than[5000]',
            'ticketPrice'       => 'if_exist|decimal|greater_than_equal_to[0]',
            'date'              => 'required|string|max_length[50]',
            'endDate'           => 'if_exist|string|max_length[50]',
            'registrationStart' => $requiresRegistration ? 'required|string|max_length[50]' : 'if_exist|string|max_length[50]',
            'registrationEnd'   => $requiresRegistration ? 'required|string|max_length[50]' : 'if_exist|string|max_length[50]',
            'location'          => 'if_exist|string|max_length[150]',
            'address'           => 'if_exist|string|max_length[255]',
            'latitude'          => 'if_exist|decimal',
            'longitude'         => 'if_exist|decimal',
            'minAge'            => 'if_exist|integer|greater_than_equal_to[0]',
        ];

        $this->validator = Services::Validation()->setRules($rules);

        if (!$file || !$file->isValid()) {
            return $this->respondValidationErrors(['upload' => lang('General.fileUploadFailed')]);
        }

        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!in_array($file->getMimeType(), $allowedMimes, true)) {
            return $this->respondValidationErrors(['upload' => lang('General.invalidFileType')]);
        }

        // Check input data validation rules
        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        // Parse and validate the dates before touching the filesystem, so a
        // malformed date or an inconsistent registration window fails fast
        // (400) without leaving an orphaned upload directory behind.
        $eventDateUtc = $this->parseOrenburgDateTime($input['date']);

        if ($eventDateUtc === null) {
            return $this->respondValidationErrors(['date' => lang('Events.invalidDateFormat')]);
        }

        $eventEndDateUtc = $this->parseEndDate($input, $eventDateUtc);

        if ($eventEndDateUtc instanceof ResponseInterface) {
            return $eventEndDateUtc;
        }

        $registrationStartUtc = null;
        $registrationEndUtc   = null;

        if ($requiresRegistration) {
            $registrationStartUtc = $this->parseOrenburgDateTime($input['registrationStart']);
            $registrationEndUtc   = $this->parseOrenburgDateTime($input['registrationEnd']);

            if ($registrationStartUtc === null || $registrationEndUtc === null) {
                return $this->respondValidationErrors([
                    'registrationStart' => lang('Events.invalidDateFormat'),
                    'registrationEnd'   => lang('Events.invalidDateFormat'),
                ]);
            }

            if ($registrationStartUtc >= $registrationEndUtc || $registrationEndUtc > $eventDateUtc) {
                return $this->respondValidationErrors([
                    'registrationStart' => lang('Events.invalidRegistrationWindow'),
                    'registrationEnd'   => lang('Events.invalidRegistrationWindow'),
                ]);
            }
        }

        try {
            $event = new EventEntity();
            $event->id                 = uniqid();
            $event->title_ru           = $input['title'];
            $event->title_en           = $input['title'];
            $event->content_ru         = $input['content'] ?? '';
            $event->content_en         = $input['content'] ?? '';
            $event->max_tickets        = $input['tickets'];
            $event->requiresRegistration = $requiresRegistration;
            $event->ticket_price       = isset($input['ticketPrice']) ? (float) $input['ticketPrice'] : 0;
            $event->location           = $input['location'] ?? null;
            $event->address            = $input['address'] ?? null;
            $event->latitude           = isset($input['latitude']) ? (float) $input['latitude'] : self::DEFAULT_LATITUDE;
            $event->longitude          = isset($input['longitude']) ? (float) $input['longitude'] : self::DEFAULT_LONGITUDE;
            $event->minAge             = isset($input['minAge']) ? (int) $input['minAge'] : null;
            $event->date               = $eventDateUtc;
            $event->endDate            = $eventEndDateUtc;
            $event->registration_start = $registrationStartUtc;
            $event->registration_end   = $registrationEndUtc;
            $event->views              = 0;

            if ($file) {
                // Stored as WebP with its 585×400 preview, whatever was uploaded
                $cover = (new EventCoverLibrary())->store($file, $event->id);

                $event->coverFileName = $cover['name'];
                $event->coverFileExt  = $cover['ext'];
            }

            $this->model->save($event);

            return $this->respondCreated($event);
        } catch (\Exception $e) {
            log_message('error', $e->getMessage());
            return $this->respondServerError(lang('General.couldNotSaveData'));
        }
    }

    /**
     * Replaces the cover image for an existing event.
     *
     * Accepts a multipart file upload under the 'upload' key, validates the MIME type,
     * stores it as WebP under a new name (cover-<random>.webp + a 585x400 _preview, see
     * EventCoverLibrary) inside the event's upload directory, so a replaced cover gets a new
     * address. Updates the DB record with the new file info.
     *
     * @param string|null $id The event ID.
     * @return ResponseInterface
     */
    public function cover($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_UPDATE)) {
            return $this->respondForbidden();
        }

        $event = $this->model->find($id);

        if (!$event) {
            return $this->respondNotFound();
        }

        $file = $this->request->getFile('upload');

        if (!$file || !$file->isValid()) {
            return $this->respondValidationErrors(['upload' => lang('General.fileUploadFailed')]);
        }

        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!in_array($file->getMimeType(), $allowedMimes, true)) {
            return $this->respondValidationErrors(['upload' => lang('General.invalidFileType')]);
        }

        try {
            // Stored as WebP with its 585×400 preview; the files of the old cover are removed
            // only once the event points at the new one
            $covers = new EventCoverLibrary();
            $cover  = $covers->store($file, $event->id);

            $this->model->update($id, [
                'cover_file_name' => $cover['name'],
                'cover_file_ext'  => $cover['ext'],
            ]);

            $covers->removeOtherCovers($event->id, $cover['name']);

            return $this->respondUpdated([
                'coverFileName' => $cover['name'],
                'coverFileExt'  => $cover['ext'],
            ]);
        } catch (Exception $e) {
            log_message('error', $e->getMessage());
            return $this->respondServerError();
        }
    }

    public function delete($id = null): ResponseInterface {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_DELETE)) {
            return $this->respondForbidden();
        }

        try {
            $eventData = $this->model->find($id);

            if (!$eventData) {
                return $this->respondNotFound();
            }

            if (!$this->model->isUpcoming($eventData)) {
                return $this->respondConflict(lang('Events.cannotDeletePastEvent'));
            }

            $hasRegistrations = (new EventsUsersModel())
                ->whereIn('status', ['pending', 'confirmed'])
                ->where('event_id', $id)
                ->countAllResults() > 0;

            if ($hasRegistrations) {
                return $this->respondConflict(lang('Events.hasRegistrations'));
            }

            $this->model->delete($id);

            // The events -> events_media foreign key is CASCADE, but that
            // only fires on a hard DELETE — this is a soft delete, so the
            // media must be soft-deleted explicitly or it would keep being
            // served forever by GET /events/media.
            (new EventsMediaModel())->where('event_id', $id)->delete();

            return $this->respondDeleted($eventData);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Update an existing event.
     *
     * @param string|null $id The event ID.
     * @return ResponseInterface
     */
    public function update($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized();
        }

        if (!$this->session->can(Permission::EVENTS_UPDATE)) {
            return $this->respondForbidden();
        }

        $eventData = $this->model->find($id);

        if (!$eventData) {
            return $this->respondNotFound();
        }

        $input = (array) $this->request->getJSON(true);

        // An optional field the editor emptied: cleared, while one that isn't sent stays as it is
        $cleared = [];

        foreach (['endDate' => 'end_date', 'minAge' => 'min_age'] as $field => $column) {
            if (array_key_exists($field, $input) && in_array($input[$field], ['', null], true)) {
                $cleared[$column] = null;
                unset($input[$field]);
            }
        }

        // No price is a free event, the same as on create
        if (($input['ticketPrice'] ?? null) === '') {
            $input['ticketPrice'] = '0';
        }

        $rules = [
            'title'                 => 'if_exist|string|max_length[250]',
            'content'               => 'if_exist|string',
            'tickets'               => 'if_exist|integer|greater_than[0]|less_than[5000]',
            'ticketPrice'           => 'if_exist|decimal|greater_than_equal_to[0]',
            'date'                  => 'if_exist|string|max_length[50]',
            'endDate'               => 'if_exist|string|max_length[50]',
            'requiresRegistration'  => 'if_exist',
            'registrationStart'     => 'if_exist|string|max_length[50]',
            'registrationEnd'       => 'if_exist|string|max_length[50]',
            'location'              => 'if_exist|string|max_length[150]',
            'address'               => 'if_exist|string|max_length[255]',
            'latitude'              => 'if_exist|decimal',
            'longitude'             => 'if_exist|decimal',
            'minAge'                => 'if_exist|integer|greater_than_equal_to[0]',
        ];

        $this->validator = Services::Validation()->setRules($rules);

        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        // Effective "requires registration" for this update: the incoming
        // value if sent, otherwise whatever the event already has.
        $requiresRegistration = (bool) $eventData->requiresRegistration;

        if (isset($input['requiresRegistration'])) {
            $requiresRegistration = filter_var($input['requiresRegistration'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);

            if ($requiresRegistration === null) {
                return $this->respondValidationErrors(['requiresRegistration' => lang('Events.invalidRequiresRegistrationValue')]);
            }
        }

        if (isset($input['requiresRegistration']) && !$requiresRegistration && (bool) $eventData->requiresRegistration) {
            $hasActiveBookings = (new EventsUsersModel())
                ->where('event_id', $id)
                ->whereIn('status', ['pending', 'confirmed'])
                ->countAllResults() > 0;

            if ($hasActiveBookings) {
                return $this->respondConflict(lang('Events.cannotDisableRegistrationWithBookings'));
            }
        }

        // Re-validate the registration window whenever any of the three date
        // fields changes, using the existing stored value for whichever ones
        // weren't sent — so a partial update can't leave the event with an
        // inconsistent window (e.g. registration closing after the event).
        // Skipped entirely when the event doesn't require registration.
        // Also runs when registration is being turned back on, so it can't
        // silently keep the null dates left behind by a prior disable.
        $eventDateUtc = $registrationStartUtc = $registrationEndUtc = null;

        $togglingRegistrationOn = isset($input['requiresRegistration'])
            && $requiresRegistration
            && !(bool) $eventData->requiresRegistration;

        if ($requiresRegistration && (isset($input['date']) || isset($input['registrationStart']) || isset($input['registrationEnd']) || $togglingRegistrationOn)) {
            $rawEvent = $eventData->toRawArray();

            $eventDateUtc = isset($input['date'])
                ? $this->parseOrenburgDateTime($input['date'])
                : $rawEvent['date'];

            $registrationStartUtc = isset($input['registrationStart'])
                ? $this->parseOrenburgDateTime($input['registrationStart'])
                : $rawEvent['registration_start'];

            $registrationEndUtc = isset($input['registrationEnd'])
                ? $this->parseOrenburgDateTime($input['registrationEnd'])
                : $rawEvent['registration_end'];

            if ($eventDateUtc === null || $registrationStartUtc === null || $registrationEndUtc === null) {
                return $this->respondValidationErrors([
                    'date'              => lang('Events.invalidDateFormat'),
                    'registrationStart' => lang('Events.invalidDateFormat'),
                    'registrationEnd'   => lang('Events.invalidDateFormat'),
                ]);
            }

            if ($registrationStartUtc >= $registrationEndUtc || $registrationEndUtc > $eventDateUtc) {
                return $this->respondValidationErrors([
                    'registrationStart' => lang('Events.invalidRegistrationWindow'),
                    'registrationEnd'   => lang('Events.invalidRegistrationWindow'),
                ]);
            }
        } elseif (isset($input['date'])) {
            $eventDateUtc = $this->parseOrenburgDateTime($input['date']);

            if ($eventDateUtc === null) {
                return $this->respondValidationErrors(['date' => lang('Events.invalidDateFormat')]);
            }
        }

        $eventEndDateUtc = $this->parseEndDate($input, $eventDateUtc ?? $eventData->toRawArray()['date']);

        if ($eventEndDateUtc instanceof ResponseInterface) {
            return $eventEndDateUtc;
        }

        try {
            $updateData = $cleared;

            if (isset($input['title'])) {
                $updateData['title_ru'] = $input['title'];
                $updateData['title_en'] = $input['title'];
            }

            if (isset($input['content'])) {
                $updateData['content_ru'] = $input['content'];
                $updateData['content_en'] = $input['content'];
            }

            if (isset($input['tickets'])) {
                $updateData['max_tickets'] = $input['tickets'];
            }

            if (isset($input['ticketPrice'])) {
                $updateData['ticket_price'] = (float) $input['ticketPrice'];
            }

            if (isset($input['date'])) {
                $updateData['date'] = $eventDateUtc;
            }

            if (isset($input['endDate'])) {
                $updateData['end_date'] = $eventEndDateUtc;
            }

            if (isset($input['requiresRegistration'])) {
                $updateData['requires_registration'] = $requiresRegistration ? 1 : 0;

                if (!$requiresRegistration) {
                    $updateData['registration_start'] = null;
                    $updateData['registration_end']   = null;
                }
            }

            if ($requiresRegistration && isset($input['registrationStart'])) {
                $updateData['registration_start'] = $registrationStartUtc;
            }

            if ($requiresRegistration && isset($input['registrationEnd'])) {
                $updateData['registration_end'] = $registrationEndUtc;
            }

            if (isset($input['location'])) {
                $updateData['location'] = $input['location'];
            }

            if (isset($input['address'])) {
                $updateData['address'] = $input['address'];
            }

            if (isset($input['latitude'])) {
                $updateData['latitude'] = (float) $input['latitude'];
            }

            if (isset($input['longitude'])) {
                $updateData['longitude'] = (float) $input['longitude'];
            }

            if (isset($input['minAge'])) {
                $updateData['min_age'] = (int) $input['minAge'];
            }

            if (!empty($updateData)) {
                $this->model->update($id, $updateData);
            }

            return $this->respondUpdated($this->model->find($id));
        } catch (Exception $e) {
            log_message('error', $e->getMessage());
            return $this->respondServerError();
        }
    }
}
