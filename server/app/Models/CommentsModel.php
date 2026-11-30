<?php

namespace App\Models;

/**
 * CommentsModel
 *
 * Manages the `comments` table, which stores user reviews and comments on
 * events and photos. Supports soft deletes, UUID primary keys, and an
 * `entity_type` / `entity_id` polymorphic relationship pattern.
 */
class CommentsModel extends ApplicationBaseModel
{
    protected $table            = 'comments';
    protected $primaryKey       = 'id';
    protected $useAutoIncrement = false;
    protected $returnType       = 'array';
    protected $useSoftDeletes   = true;
    protected $protectFields    = true;

    protected $allowedFields = [
        'id',
        'user_id',
        'entity_type',
        'entity_id',
        'content',
        'rating',
        'status',
    ];

    // Dates
    protected $useTimestamps = true;
    protected $dateFormat         = 'datetime';
    protected $createdField       = 'created_at';
    protected $updatedField       = 'updated_at';
    protected $deletedField       = 'deleted_at';

    // Validation
    protected $validationRules      = [];
    protected $validationMessages   = [];
    protected $skipValidation       = true;
    protected $cleanValidationRules = true;

    // Callbacks
    protected $allowCallbacks = true;
    protected $beforeInsert   = [];
    protected $afterInsert    = [];
    protected $beforeUpdate   = [];
    protected $afterUpdate    = [];
    protected $beforeFind     = [];
    protected $afterFind      = [];
    protected $beforeDelete   = [];
    protected $afterDelete    = [];

    /**
     * Get visible comments for an entity, newest first, with author info joined.
     *
     * @param string $type     Entity type ('event' or 'photo').
     * @param string $entityId Entity ID.
     * @param int    $limit    Maximum number of results. Default is 20.
     * @param int    $offset   Number of rows to skip, for pagination. Default is 0.
     * @return array Array of formatted comment rows.
     */
    public function getForEntity(string $type, string $entityId, int $limit = 20, int $offset = 0): array
    {
        $rows = $this->db->table('comments c')
            ->select('c.id, c.user_id, c.entity_type, c.entity_id, c.content, c.rating, c.status, c.created_at, u.avatar, u.name AS author_name')
            ->join('users u', 'u.id = c.user_id', 'left')
            ->where('c.entity_type', $type)
            ->where('c.entity_id', $entityId)
            ->where('c.deleted_at IS NULL')
            ->where('c.status', 'visible')
            ->orderBy('c.created_at', 'DESC')
            ->limit($limit, $offset)
            ->get()
            ->getResultArray();

        return $this->formatRows($rows);
    }

    /**
     * Count visible comments for an entity, ignoring pagination — used to let
     * clients know the real total so they know whether more pages remain.
     *
     * @param string $type     Entity type ('event' or 'photo').
     * @param string $entityId Entity ID.
     * @return int Total number of visible comments.
     */
    public function countForEntity(string $type, string $entityId): int
    {
        return $this->db->table('comments c')
            ->where('c.entity_type', $type)
            ->where('c.entity_id', $entityId)
            ->where('c.deleted_at IS NULL')
            ->where('c.status', 'visible')
            ->countAllResults();
    }

    /**
     * Get N random visible comments of a given entity type (the reviews widget of the landing).
     * For events each row carries the event's title and date (`entity`), so a review is shown
     * with the trip it is about instead of its own date.
     *
     * @param string $type      Entity type ('event' or 'photo').
     * @param int    $limit     Maximum number of results. Default is 5.
     * @param int    $minRating Only reviews rated at least this (1–5); 0 takes all, unrated too.
     * @param int    $minLength Only reviews at least this many characters long; 0 takes all.
     * @param string $locale    Locale code for the joined event title. Default is 'ru'.
     * @return array Array of formatted comment rows.
     */
    public function getRandom(string $type, int $limit = 5, int $minRating = 0, int $minLength = 0, string $locale = 'ru'): array
    {
        helper('locale');

        $builder = $this->db->table('comments c')
            ->select('c.id, c.user_id, c.entity_type, c.entity_id, c.content, c.rating, c.status, c.created_at, u.avatar, u.name AS author_name, e.title_en AS event_title_en, e.title_ru AS event_title_ru, e.date AS event_date')
            ->join('users u', 'u.id = c.user_id', 'left')
            ->join('events e', "e.id = c.entity_id AND c.entity_type = 'event'", 'left')
            ->where('c.entity_type', $type)
            ->where('c.deleted_at IS NULL')
            ->where('c.status', 'visible')
            // Not the reviews of a deleted event
            ->where('e.deleted_at IS NULL');

        if ($minRating > 0) {
            $builder->where('c.rating >=', $minRating);
        }

        if ($minLength > 0) {
            // Characters, not bytes: a Cyrillic letter is two bytes (SQLite's LENGTH counts characters)
            $length = $this->db->DBDriver === 'SQLite3' ? 'LENGTH' : 'CHAR_LENGTH';
            $builder->where("{$length}(c.content) >=", $minLength);
        }

        $rows = $builder
            ->orderBy('c.id', 'RANDOM')
            ->limit($limit)
            ->get()
            ->getResultArray();

        return $this->formatRows($rows, false, $locale, true);
    }

    /**
     * The rating of an entity type or of one entity: how many visible reviews carry a rating and
     * their average, rounded to a tenth (null without any). The headline number of the reviews.
     *
     * @param string      $type     Entity type ('event' or 'photo').
     * @param string|null $entityId One entity, or null for all of the type.
     * @return array{count: int, average: float|null}
     */
    public function getRatingSummary(string $type, ?string $entityId = null): array
    {
        $builder = $this->db->table('comments c')
            ->select('COUNT(c.rating) AS rated, AVG(c.rating) AS average')
            ->join('events e', "e.id = c.entity_id AND c.entity_type = 'event'", 'left')
            ->where('c.entity_type', $type)
            ->where('c.deleted_at IS NULL')
            ->where('c.status', 'visible')
            ->where('c.rating IS NOT NULL')
            // Not the reviews of a deleted event
            ->where('e.deleted_at IS NULL');

        if ($entityId !== null) {
            $builder->where('c.entity_id', $entityId);
        }

        $row   = $builder->get()->getRowArray() ?? [];
        $count = (int) ($row['rated'] ?? 0);

        return [
            'count'   => $count,
            'average' => $count > 0 ? round((float) $row['average'], 1) : null,
        ];
    }

    /**
     * Get all comments written by a specific user, including entity references.
     *
     * For 'event' comments, also joins the referenced event's title, date, and
     * cover image so the profile "my reviews" list can render event context
     * without a separate lookup.
     *
     * @param string $userId The user's ID.
     * @param string $locale Locale code for the joined event title. Default is 'ru'.
     * @return array Array of formatted comment rows with entityType and entityId included.
     */
    public function getByUser(string $userId, string $locale = 'ru'): array
    {
        helper('locale');

        $rows = $this->db->table('comments c')
            ->select('c.id, c.user_id, c.entity_type, c.entity_id, c.content, c.rating, c.status, c.created_at, u.avatar, u.name AS author_name, e.title_en AS event_title_en, e.title_ru AS event_title_ru, e.date AS event_date, e.cover_file_name AS event_cover_file_name, e.cover_file_ext AS event_cover_file_ext')
            ->join('users u', 'u.id = c.user_id', 'left')
            ->join('events e', "e.id = c.entity_id AND c.entity_type = 'event'", 'left')
            ->where('c.user_id', $userId)
            ->where('c.deleted_at IS NULL')
            ->orderBy('c.created_at', 'DESC')
            ->get()
            ->getResultArray();

        return $this->formatRows($rows, true, $locale);
    }

    /**
     * Check whether a user is eligible to review an event.
     *
     * For events that require registration, eligible means the user has a
     * non-cancelled booking AND either checked in or the event date is in
     * the past. For events that never required registration (sidewalk
     * astronomy, legacy archive imports), there is no `events_users` row to
     * check against — anyone may review once the event has taken place.
     *
     * @param string $userId  The user's ID.
     * @param string $eventId The event's ID.
     * @return bool True if the user may submit a review.
     */
    public function canReviewEvent(string $userId, string $eventId): bool
    {
        $event = $this->db->table('events')
            ->select('date, requires_registration')
            ->where('id', $eventId)
            ->where('deleted_at IS NULL')
            ->get()
            ->getRow();

        if (!$event) {
            return false;
        }

        if ((int) $event->requires_registration === 0) {
            return $event->date !== null && $event->date < date('Y-m-d H:i:s');
        }

        $count = $this->db->table('events_users eu')
            ->join('events e', 'e.id = eu.event_id')
            ->where('eu.user_id', $userId)
            ->where('eu.event_id', $eventId)
            ->where('eu.deleted_at IS NULL')
            // A failed or never-paid booking did not attend
            ->where('eu.status', 'confirmed')
            ->groupStart()
                ->where('eu.checkin_at IS NOT NULL')
                ->orWhere('e.date <', date('Y-m-d H:i:s'))
            ->groupEnd()
            ->countAllResults();

        return $count > 0;
    }

    /**
     * Check whether a user has already submitted a review for a specific entity.
     *
     * @param string $userId   The user's ID.
     * @param string $type     Entity type ('event' or 'photo').
     * @param string $entityId The entity's ID.
     * @return bool True if a non-deleted review already exists.
     */
    public function hasReviewed(string $userId, string $type, string $entityId): bool
    {
        $count = $this->db->table('comments')
            ->where('user_id', $userId)
            ->where('entity_type', $type)
            ->where('entity_id', $entityId)
            ->where('deleted_at IS NULL')
            ->countAllResults();

        return $count > 0;
    }

    /**
     * Bulk version of hasReviewed() scoped to entity_type='event' — returns the subset of
     * $eventIds the user has already left a (non-deleted) review for. Used by Events::list() to
     * attach a per-event `hasReviewed` flag to a whole page of events in one query instead of one
     * query per event.
     *
     * @param string        $userId   The user's ID.
     * @param array<string> $eventIds Candidate event ids to check.
     * @return array<string> The subset of $eventIds the user has reviewed.
     */
    public function getReviewedEventIds(string $userId, array $eventIds): array
    {
        if (empty($eventIds)) {
            return [];
        }

        $rows = $this->db->table('comments')
            ->select('entity_id')
            ->where('user_id', $userId)
            ->where('entity_type', 'event')
            ->whereIn('entity_id', $eventIds)
            ->where('deleted_at IS NULL')
            ->get()
            ->getResultArray();

        return array_column($rows, 'entity_id');
    }

    /**
     * Normalise raw DB rows into the camelCase API shape with an embedded author object.
     *
     * @param array  $rows       Raw result rows from the query builder.
     * @param bool   $keepEntity Whether to include entityType/entityId (and joined event info) in the output.
     * @param string $locale     Locale code for the joined event title, when present. Default is 'ru'.
     * @param bool   $withEvent  Whether to add the joined event's title and date (`entity`) without the entity ids.
     * @return array Formatted rows.
     */
    private function formatRows(array $rows, bool $keepEntity = false, string $locale = 'ru', bool $withEvent = false): array
    {
        foreach ($rows as &$row) {
            $row['createdAt'] = $row['created_at'] ?? null;
            $row['author']    = [
                'id'     => $row['user_id'] ?? null,
                'name'   => $this->truncateAuthorName((string) ($row['author_name'] ?? '')),
                'avatar' => $row['avatar'] ?? null,
            ];

            if ($keepEntity) {
                $row['entityType'] = $row['entity_type'] ?? null;
                $row['entityId']   = $row['entity_id'] ?? null;

                if (($row['entity_type'] ?? null) === 'event' && (($row['event_title_en'] ?? null) !== null || ($row['event_title_ru'] ?? null) !== null)) {
                    $row['entity'] = [
                        'title'         => getLocalizedString($locale, $row['event_title_en'] ?? null, $row['event_title_ru'] ?? null),
                        'date'          => $row['event_date'] ?? null,
                        'coverFileName' => $row['event_cover_file_name'] ?? null,
                        'coverFileExt'  => $row['event_cover_file_ext'] ?? null,
                    ];
                }
            } elseif ($withEvent && (($row['event_title_en'] ?? null) !== null || ($row['event_title_ru'] ?? null) !== null)) {
                $row['entity'] = [
                    'title' => getLocalizedString($locale, $row['event_title_en'] ?? null, $row['event_title_ru'] ?? null),
                    'date'  => $row['event_date'] ?? null,
                ];
            }

            unset(
                $row['created_at'], $row['author_name'], $row['avatar'], $row['user_id'],
                $row['entity_type'], $row['entity_id'], $row['status'],
                $row['event_title_en'], $row['event_title_ru'], $row['event_date'],
                $row['event_cover_file_name'], $row['event_cover_file_ext']
            );
        }
        unset($row);

        return $rows;
    }

    /**
     * Truncate an author's full name to "FirstName L." format for privacy.
     *
     * @param string $name Full name string.
     * @return string Truncated name, or the original first token if no last name is present.
     */
    private function truncateAuthorName(string $name): string
    {
        if (empty(trim($name))) {
            return '';
        }

        $parts = explode(' ', trim($name));

        if (count($parts) === 1) {
            return $parts[0];
        }

        $firstName   = $parts[0];
        $lastInitial = mb_substr($parts[1], 0, 1, 'UTF-8');

        return $firstName . ' ' . $lastInitial . '.';
    }
}
