<?php

namespace App\Controllers;

use App\Entities\MailingEmailEntity;
use App\Entities\MailingEntity;
use App\Enums\Permission;
use App\Libraries\EmailLibrary;
use App\Libraries\LocaleLibrary;
use App\Libraries\SessionLibrary;
use App\Models\EventsUsersModel;
use App\Models\MailingEmailsModel;
use App\Models\MailingsModel;
use App\Models\MailingUnsubscribesModel;
use App\Models\UsersModel;
use CodeIgniter\HTTP\ResponseInterface;
use CodeIgniter\I18n\Time;
use Config\Database;
use Config\MailingLimits;
use Config\Services;
use Exception;

/**
 * Class Mailings
 * @package App\Controllers
 *
 * Manages email newsletter campaigns. All endpoints except unsubscribe require ADMIN role.
 */
class Mailings extends BaseApiController
{
    private SessionLibrary $session;
    protected $model;

    public function __construct()
    {
        LocaleLibrary::init();

        $this->session = new SessionLibrary();
        $this->model   = new MailingsModel();
    }

    /**
     * GET /mailings
     * List all campaigns ordered by created_at DESC (ADMIN only).
     */
    public function list(): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        try {
            $mailings = $this->model
                ->orderBy('created_at', 'DESC')
                ->findAll();

            $items = array_map(fn($m) => [
                'id'         => $m->id,
                'subject'    => $m->subject,
                'status'     => $m->status,
                'totalCount' => (int) $m->total_count,
                'sentCount'  => (int) $m->sent_count,
                'errorCount' => (int) $m->error_count,
                'createdAt'  => $m->created_at,
                'sentAt'     => $m->sent_at,
            ], $mailings);

            return $this->respond([
                'count' => count($items),
                'items' => $items,
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * GET /mailings/:id
     * Get single campaign with full data (ADMIN only).
     */
    public function show($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        try {
            $mailing = $this->model->find($id);

            if (!$mailing) {
                return $this->respondNotFound();
            }

            $mailingEmailsModel = new MailingEmailsModel();
            $sentToday          = $mailingEmailsModel->countSentToday();
            $sentThisHour       = $mailingEmailsModel->countSentThisHour();

            // Resolve audience label and count
            $audienceType      = $mailing->audience_type ?? 'all';
            $audienceEventId   = $mailing->audience_event_id;
            $audienceLabelRu   = 'Все пользователи';
            $audienceLabelEn   = 'All Users';
            $audienceCount     = 0;

            if ($audienceType === 'event' && !empty($audienceEventId)) {
                $eventsUsersModel = new EventsUsersModel();
                $row              = $eventsUsersModel->getMailingAudienceByEventId($audienceEventId);

                if ($row) {
                    $audienceLabelRu = $row['title_ru'] ?? $row['title_en'] ?? '';
                    $audienceLabelEn = $row['title_en'] ?? $row['title_ru'] ?? '';
                    $audienceCount   = (int) $row['user_count'];
                }
            } else {
                $usersModel    = new UsersModel();
                $subscribers   = $usersModel->getNewsletterSubscribers();
                $audienceCount = count($subscribers);
            }

            return $this->respond([
                'id'               => $mailing->id,
                'subject'          => $mailing->subject,
                'content'          => $mailing->content,
                'image'            => $mailing->image,
                'status'           => $mailing->status,
                'totalCount'       => (int) $mailing->total_count,
                'sentCount'        => (int) $mailing->sent_count,
                'errorCount'       => (int) $mailing->error_count,
                'createdBy'        => $mailing->created_by,
                'createdAt'        => $mailing->created_at,
                'updatedAt'        => $mailing->updated_at,
                'sentAt'           => $mailing->sent_at,
                'limitDay'         => MailingLimits::DAY_LIMIT,
                'limitHour'        => MailingLimits::HOUR_LIMIT,
                'sentToday'        => $sentToday,
                'sentThisHour'     => $sentThisHour,
                'audienceType'     => $audienceType,
                'audienceEventId'  => $audienceEventId,
                'audienceLabelRu'  => $audienceLabelRu,
                'audienceLabelEn'  => $audienceLabelEn,
                'audienceCount'    => $audienceCount,
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * POST /mailings
     * Create a new draft campaign (ADMIN only).
     */
    public function create(): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $input = $this->request->getJSON(true);

        $rules = [
            'subject'          => 'required|string|max_length[255]',
            'content'          => 'required|string',
            'audienceType'     => 'if_exist|in_list[all,event]',
            'audienceEventId'  => 'if_exist|permit_empty|string|max_length[15]',
        ];

        $this->validator = Services::Validation()->setRules($rules);

        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        $audienceType    = $input['audienceType'] ?? 'all';
        $audienceEventId = $input['audienceEventId'] ?? null;

        if ($audienceType === 'event' && empty($audienceEventId)) {
            return $this->respondValidationErrors([
                'audienceEventId' => lang('Mailings.audienceEventIdRequired'),
            ]);
        }

        // Reset event ID if type is 'all'
        if ($audienceType === 'all') {
            $audienceEventId = null;
        }

        try {
            $mailing                    = new MailingEntity();
            $mailing->subject           = $input['subject'];
            $mailing->content           = $input['content'];
            $mailing->status            = MailingEntity::STATUS_DRAFT;
            $mailing->audience_type     = $audienceType;
            $mailing->audience_event_id = $audienceEventId;
            $mailing->created_by        = $this->session->user->id;

            $this->model->save($mailing);

            $mailingId = $this->model->getInsertID();
            $created   = $this->model->find($mailingId);

            return $this->respondCreated($created);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * PATCH /mailings/:id
     * Update a draft campaign (ADMIN only, only when status = draft).
     */
    public function update($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        if ($mailing->status !== MailingEntity::STATUS_DRAFT) {
            return $this->respondConflict(lang('Mailings.onlyDraftEditable'));
        }

        $input = $this->request->getJSON(true);

        $rules = [
            'subject'         => 'if_exist|string|max_length[255]',
            'content'         => 'if_exist|string',
            'audienceType'    => 'if_exist|in_list[all,event]',
            'audienceEventId' => 'if_exist|permit_empty|string|max_length[15]',
        ];

        $this->validator = Services::Validation()->setRules($rules);

        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        // Validate audience combination when audienceType is being set
        if (isset($input['audienceType'])) {
            $audienceType    = $input['audienceType'];
            $audienceEventId = $input['audienceEventId'] ?? null;

            if ($audienceType === 'event' && empty($audienceEventId)) {
                return $this->respondValidationErrors([
                    'audienceEventId' => lang('Mailings.audienceEventIdRequired'),
                ]);
            }
        }

        try {
            $updateData = [];

            if (isset($input['subject'])) {
                $updateData['subject'] = $input['subject'];
            }

            if (isset($input['content'])) {
                $updateData['content'] = $input['content'];
            }

            if (isset($input['audienceType'])) {
                $updateData['audience_type'] = $input['audienceType'];

                // Explicitly clear event ID when switching back to 'all'
                $updateData['audience_event_id'] = $input['audienceType'] === 'event'
                    ? ($input['audienceEventId'] ?? null)
                    : null;
            } elseif (isset($input['audienceEventId'])) {
                // Allow updating event ID independently (only meaningful when type is 'event')
                $updateData['audience_event_id'] = $input['audienceEventId'];
            }

            // An event campaign always names its event: without one it would go to everybody
            if (
                ($updateData['audience_type'] ?? $mailing->audience_type) === 'event'
                && array_key_exists('audience_event_id', $updateData)
                && empty($updateData['audience_event_id'])
            ) {
                return $this->respondError(lang('Mailings.audienceEventIdRequired'));
            }

            if (!empty($updateData)) {
                $this->model->update($id, $updateData);
            }

            return $this->respond($this->model->find($id));
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * DELETE /mailings/:id
     * Soft-delete a draft campaign (ADMIN only, only when status = draft).
     */
    public function delete($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        if ($mailing->status !== MailingEntity::STATUS_DRAFT) {
            return $this->respondConflict(lang('Mailings.onlyDraftDeletable'));
        }

        try {
            // Remove attachments directory if it exists
            $attachDir = FCPATH . 'attachments/' . $id;

            if (is_dir($attachDir)) {
                foreach (glob($attachDir . '/*') as $file) {
                    if (is_file($file)) {
                        unlink($file);
                    }
                }

                rmdir($attachDir);
            }

            $this->model->delete($id);

            return $this->respondDeleted(['id' => $id]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * POST /mailings/:id/upload
     * Upload an image attachment for a campaign (ADMIN only).
     */
    public function upload($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        $file = $this->request->getFile('image') ?? $this->request->getFile('upload');

        if (!$file || !$file->isValid()) {
            return $this->respondError(lang('General.fileUploadFailed'), 400);
        }

        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

        if (!in_array($file->getMimeType(), $allowedMimes, true)) {
            return $this->respondError(lang('General.invalidFileType'), 400);
        }

        try {
            $uploadDir = FCPATH . 'attachments/' . $id . '/';

            if (!is_dir($uploadDir)) {
                mkdir($uploadDir, 0755, true);
            }

            $newName = $file->getRandomName();
            $file->move($uploadDir, $newName, true);

            $imagePath = 'attachments/' . $id . '/' . $newName;

            $this->model->update($id, ['image' => $imagePath]);

            return $this->respond([
                'image' => '/' . $imagePath,
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * GET /mailings/:id/preview
     * Returns the campaign rendered through the same HTML template used for the
     * real send, so the admin can see exactly what a subscriber's inbox will show
     * (ADMIN only). Read-only — no email is sent.
     */
    public function preview($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        try {
            $locale = $this->session->user->locale ?? 'ru';

            $html = $this->renderNewsletterBody($mailing, $locale, 'preview');

            return $this->respond(['html' => $html]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * POST /mailings/:id/test
     * Send a test email immediately to the requesting admin (ADMIN only).
     */
    public function test($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        if (empty($this->session->user->email)) {
            return $this->respondError(lang('Mailings.noAdminEmail'), 400);
        }

        try {
            $locale = $this->session->user->locale ?? 'ru';

            $body = $this->renderNewsletterBody($mailing, $locale, 'test');

            $emailLibrary = new EmailLibrary();
            $emailLibrary->send(
                $this->session->user->email,
                '[TEST] ' . $mailing->subject,
                $body
            );

            return $this->respond(['success' => true]);
        } catch (Exception $e) {
            // EmailLibrary::send() already wrote the full SMTP debug dump
            // (headers/subject/body) to the dedicated email-*.log — keep the
            // shared app log to a short line. Requires
            // Config\Logger::$threshold >= 5 in production to appear at all.
            log_message('warning', 'Failed to send test email for mailing ID {id} to {email}', [
                'id'    => $mailing->id,
                'email' => $this->session->user->email,
            ]);

            return $this->respondServerError(lang('Mailings.testEmailFailed'));
        }
    }

    /**
     * Renders the `email_newsletter` view for a campaign — the single source of
     * truth for "what does this email look like", shared by preview() and test()
     * (the real bulk send in `App\Libraries\EmailQueueProcessor` renders it independently
     * since it runs per-recipient with a per-recipient unsubscribe link).
     */
    private function renderNewsletterBody(MailingEntity $mailing, string $locale, string $unsubscribeMailParam): string
    {
        $siteUrl = rtrim(getenv('app.siteUrl'), '/');
        $apiUrl  = rtrim(getenv('app.baseURL'), '/');

        $imageUrl = null;

        if (!empty($mailing->image)) {
            $imageUrl = $apiUrl . '/' . $mailing->image;
        }

        return view('email_newsletter', [
            'subject'        => $mailing->subject,
            'content'        => $mailing->content,
            'imageUrl'       => $imageUrl,
            'unsubscribeUrl' => $siteUrl . '/unsubscribe?mail=' . $unsubscribeMailParam,
            'locale'         => $locale,
        ]);
    }

    /**
     * POST /mailings/:id/send
     * Launch a campaign: enqueue all eligible users (ADMIN only).
     */
    public function send($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        if ($mailing->status !== MailingEntity::STATUS_DRAFT) {
            return $this->respondConflict(lang('Mailings.onlyDraftLaunchable'));
        }

        try {
            $usersModel = new UsersModel();

            $audienceType = $mailing->audience_type ?? 'all';

            // An event campaign that lost its event must never fall through to "everybody"
            if ($audienceType === 'event' && empty($mailing->audience_event_id)) {
                return $this->respondConflict(lang('Mailings.audienceEventIdRequired'));
            }

            if ($audienceType === 'event') {
                $eventsUsersModel = new EventsUsersModel();
                $users            = $eventsUsersModel->getMailingRecipientsByEventId($mailing->audience_event_id);
            } else {
                $users = $usersModel->getNewsletterSubscribers();
            }

            $mailingEmailsModel = new MailingEmailsModel();
            $insertBatch        = [];

            $now = date('Y-m-d H:i:s');

            foreach ($users as $user) {
                $insertBatch[] = [
                    'id'         => uniqid(),  // generateId callback does not run on insertBatch
                    'mailing_id' => $id,
                    'user_id'    => $user['id'],
                    'email'      => $user['email'],
                    'locale'     => $user['locale'] ?? 'ru',
                    'status'     => 'queued',
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }

            $count = count($insertBatch);

            // The draft is claimed and its recipients queued in one transaction: a second
            // launch (a double click, a retry) finds no draft to claim and queues nothing,
            // and a failure partway through leaves the campaign a draft with an empty queue.
            $db = Database::connect();
            $db->transBegin();

            $this->model->builder()
                ->where('id', $id)
                ->where('status', MailingEntity::STATUS_DRAFT)
                ->update([
                    'status'      => MailingEntity::STATUS_SENDING,
                    'total_count' => $count,
                    'sent_at'     => Time::now()->toDateTimeString(),
                    // The builder skips the model's timestamps
                    'updated_at'  => Time::now()->toDateTimeString(),
                ]);

            if ($db->affectedRows() !== 1) {
                $db->transRollback();

                return $this->respondConflict(lang('Mailings.onlyDraftLaunchable'));
            }

            // Insert in chunks to avoid overly large queries
            foreach (array_chunk($insertBatch, 200) as $chunk) {
                $mailingEmailsModel->insertBatch($chunk);
            }

            if ($db->transStatus() === false) {
                $db->transRollback();

                return $this->respondServerError(lang('General.serverError'));
            }

            $db->transCommit();

            return $this->respond(['queued' => $count]);
        } catch (Exception $e) {
            Database::connect()->transRollback();
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * POST /mailings/:id/cancel
     * Cancel a campaign that hasn't finished sending yet (ADMIN only).
     *
     * A draft is simply marked canceled — nothing has been queued yet. A
     * campaign mid-send additionally has its still-queued `mailing_emails`
     * rows flipped to 'canceled', so `system:cron` (which only ever
     * pulls rows with status = 'queued') stops delivering it. Completed or
     * already-canceled campaigns can't be canceled again; a second request
     * for an already-canceled campaign is treated as an idempotent no-op
     * rather than an error, to survive a double-click safely.
     */
    public function cancel($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $mailing = $this->model->find($id);

        if (!$mailing) {
            return $this->respondNotFound();
        }

        if ($mailing->status === MailingEntity::STATUS_CANCELED) {
            return $this->respond(['success' => true]);
        }

        if (!in_array($mailing->status, [MailingEntity::STATUS_DRAFT, MailingEntity::STATUS_SENDING], true)) {
            return $this->respondConflict(lang('Mailings.onlyDraftOrSendingCancelable'));
        }

        try {
            if ($mailing->status === MailingEntity::STATUS_SENDING) {
                $mailingEmailsModel = new MailingEmailsModel();
                $mailingEmailsModel
                    ->where('mailing_id', $id)
                    ->where('status', MailingEmailEntity::STATUS_QUEUED)
                    ->update(null, ['status' => MailingEmailEntity::STATUS_CANCELED]);
            }

            $this->model->update($id, ['status' => MailingEntity::STATUS_CANCELED]);

            return $this->respond(['success' => true]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * GET /mailings/audiences
     * Returns the list of available audience options for a campaign (ADMIN only).
     *
     * Items include an "all users" option (newsletter subscribers count) and one
     * entry per event that has at least one registered user with a valid email.
     */
    public function audiences(): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::MAILINGS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        try {
            // "All users" option — count newsletter subscribers
            $usersModel      = new UsersModel();
            $subscriberCount = count($usersModel->getNewsletterSubscribers());

            $items = [
                [
                    'type'     => 'all',
                    'eventId'  => null,
                    'labelRu'  => 'Все пользователи',
                    'labelEn'  => 'All Users',
                    'count'    => $subscriberCount,
                ],
            ];

            // Per-event options — only events with at least 1 registered user with a valid email
            $eventsUsersModel = new EventsUsersModel();
            $eventRows        = $eventsUsersModel->getMailingAudienceEvents();

            foreach ($eventRows as $row) {
                $items[] = [
                    'type'    => 'event',
                    'eventId' => $row['event_id'],
                    'labelRu' => $row['title_ru'] ?? $row['title_en'] ?? '',
                    'labelEn' => $row['title_en'] ?? $row['title_ru'] ?? '',
                    'count'   => (int) $row['user_count'],
                ];
            }

            return $this->respond(['items' => $items]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * GET /mailings/unsubscribe?mail=<mailing_email_id>
     * Public endpoint — no auth required.
     * Marks the user as unsubscribed and logs an audit record.
     */
    public function unsubscribe(): ResponseInterface
    {
        // POST on purpose: a link-scanning mail client prefetching a GET must not
        // unsubscribe anyone; the frontend page asks for a click first
        // getJSON() throws on a body that is not JSON (an empty or form-encoded POST):
        // that is a bad request, not a server error
        try {
            $input = $this->request->getJSON(true);
        } catch (\CodeIgniter\HTTP\Exceptions\HTTPException) {
            $input = null;
        }

        $mailId = (is_array($input) ? ($input['mail'] ?? null) : null) ?? $this->request->getPost('mail');
        $mailId = is_string($mailId) ? trim($mailId) : '';

        if ($mailId === '' || !preg_match('/^[a-zA-Z0-9]{1,32}$/', $mailId)) {
            return $this->respondInvalidRequest('unsubscribe() called without a valid mail id');
        }

        try {
            $mailingEmailsModel = new MailingEmailsModel();
            $mailingEmail       = $mailingEmailsModel->find($mailId);

            if (!$mailingEmail) {
                return $this->respondNotFound(lang('Mailings.unsubscribeLinkNotFound'));
            }

            // Idempotent: the same link opened twice is one unsubscribe, not two audit rows
            $unsubscribesModel = new MailingUnsubscribesModel();

            if ($unsubscribesModel->where('mailing_email_id', $mailId)->first()) {
                return $this->respond([
                    'success' => true,
                    'message' => lang('Mailings.unsubscribeSuccess'),
                ]);
            }

            $usersModel = new UsersModel();
            $user       = $usersModel->find($mailingEmail->user_id);

            if ($user) {
                // Merge subscribe_newsletter=false into existing settings array
                $currentSettings = is_array($user->settings) ? $user->settings : [];

                $currentSettings['subscribe_newsletter'] = false;

                $usersModel->update($user->id, [
                    'settings' => json_encode($currentSettings),
                ]);
            }

            // Insert audit record
            $unsubscribesModel->insert([
                'mailing_email_id' => $mailId,
                'user_id'          => $mailingEmail->user_id,
                'email'            => $mailingEmail->email,
            ]);

            return $this->respond([
                'success' => true,
                'message' => lang('Mailings.unsubscribeSuccess'),
            ]);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }
}
