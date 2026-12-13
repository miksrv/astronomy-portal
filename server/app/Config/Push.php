<?php

namespace Config;

/**
 * Thin env-var accessor for the Web Push VAPID credentials, mirroring the
 * pattern used by MailingLimits / app.siteUrl elsewhere in this codebase.
 *
 * VAPID keys are generated once (see server/app/Libraries/WebPushLibrary.php
 * doc-block for how) and stored in .env — regenerating them invalidates
 * every existing push_subscriptions row, so treat this as a one-time,
 * deliberate setup step, not a routine credential rotation.
 */
class Push
{
    /**
     * The push services browsers hand out endpoints of (Chrome/Edge-Chromium/Yandex/Opera →
     * FCM, Firefox → Mozilla autopush, Safari → Apple, legacy Edge → WNS). The server POSTs to
     * every stored endpoint when a campaign goes out, so any other host is refused: a public,
     * guest-callable subscribe would otherwise make the server call addresses of anyone's choosing.
     * A host matches itself or any subdomain of it.
     */
    public const ENDPOINT_HOSTS = [
        'fcm.googleapis.com',
        'android.googleapis.com',
        'push.services.mozilla.com',
        'push.apple.com',
        'notify.windows.com',
    ];

    public static function isAllowedEndpoint(string $endpoint): bool
    {
        $parts = parse_url($endpoint);

        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || isset($parts['port']) || isset($parts['user'])) {
            return false;
        }

        $host = strtolower($parts['host'] ?? '');

        foreach (self::ENDPOINT_HOSTS as $allowed) {
            if ($host === $allowed || str_ends_with($host, '.' . $allowed)) {
                return true;
            }
        }

        return false;
    }

    public static function vapidPublicKey(): string
    {
        return (string) getenv('push.vapidPublicKey');
    }

    public static function vapidPrivateKey(): string
    {
        return (string) getenv('push.vapidPrivateKey');
    }

    public static function vapidSubject(): string
    {
        return (string) getenv('push.vapidSubject');
    }
}
