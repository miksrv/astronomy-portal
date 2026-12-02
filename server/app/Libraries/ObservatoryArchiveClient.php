<?php

namespace App\Libraries;

use Config\ObservatoryArchive as ArchiveConfig;
use Config\Services;
use RuntimeException;

/**
 * HTTP calls to observatory-api (`/api/v1`, `X-API-Key`). Knows nothing about caching or the
 * portal's shapes: that is `ObservatoryArchive`. Every failure — no key, no answer, a status
 * other than 200 (a 404 only where the caller expects one), a body that isn't JSON — is a RuntimeException.
 */
class ObservatoryArchiveClient
{
    /**
     * `GET /api/v1/<path>`. A 404 is null only with `$notFoundIsNull` and the archive's own
     * "no such object" body (an object it has no frames of); any other 404 is a failure — a wrong
     * address or a half-deployed archive must not pass for "no data".
     *
     * @param array<string, scalar|null> $query
     * @return array<string, mixed>|null
     */
    public function get(string $path, array $query = [], bool $notFoundIsNull = false): ?array
    {
        $key = ArchiveConfig::key();

        if ($key === '') {
            throw new RuntimeException('observatory-api: observatoryApi.key is not set');
        }

        $query = array_filter($query, static fn ($value) => $value !== null && $value !== '');
        $url   = ArchiveConfig::baseUrl() . '/api/v1/' . ltrim($path, '/') . ($query ? '?' . http_build_query($query) : '');

        try {
            $response = $this->http()->get($url, [
                'headers' => ['X-API-Key' => $key, 'Accept' => 'application/json'],
            ]);
        } catch (\Throwable $e) {
            throw new RuntimeException('observatory-api: ' . $e->getMessage(), 0, $e);
        }

        $status = $response->getStatusCode();

        // Only the archive's own "no such object": the 404 of a wrong address or of an archive older
        // than 1.7.0 (no `stats/object` route yet) would otherwise be cached as "no frames" for a day
        if ($status === 404 && $notFoundIsNull && self::isNoSuchObject((string) $response->getBody())) {
            return null;
        }

        if ($status !== 200) {
            throw new RuntimeException("observatory-api: HTTP {$status} for {$path}");
        }

        $data = json_decode((string) $response->getBody(), true);

        if (!is_array($data)) {
            throw new RuntimeException("observatory-api: not JSON for {$path}");
        }

        return $data;
    }

    /**
     * Whether a 404 body is the archive's answer for an object it has no light frames of
     * (`{"error": "…", "details": {"object": "<name>"}}`), not the 404 of an unknown route.
     */
    public static function isNoSuchObject(string $body): bool
    {
        $data = json_decode($body, true);

        return is_array($data) && is_array($data['details'] ?? null) && array_key_exists('object', $data['details']);
    }

    private function http(): \CodeIgniter\HTTP\CURLRequest
    {
        // Not the shared instance: its options would stick to the next caller
        return Services::curlrequest([
            'timeout'         => ArchiveConfig::TIMEOUT,
            'connect_timeout' => min(3, ArchiveConfig::TIMEOUT),
            'http_errors'     => false,
        ], null, null, false);
    }
}
