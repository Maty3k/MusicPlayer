<?php

namespace App\Support;

use RuntimeException;

/**
 * Spotify answered 429, or a read came while one is being waited out
 * (SpotifyApi pauses an endpoint for the Retry-After its 429 gave). Carries
 * how long is left, and whether the app's quota is used up ($quota: the 429
 * said "reason": "QUOTA_EXCEEDED") rather than Spotify asking for fewer
 * requests for a moment. Its message is the sentence for the person: what
 * happened, and when to try again.
 */
class SpotifyRateLimited extends RuntimeException
{
    public function __construct(public readonly int $retryAfter, public readonly bool $quota = false)
    {
        parent::__construct(($quota ? 'Spotify’s limit for this app is used up for now.' : 'Spotify is busy right now.')
            .' Try again in '.self::wait($retryAfter).'.');
    }

    /** A wait in seconds as said to a person: "7 seconds", "about 15 minutes", "about 3 hours". */
    public static function wait(int $seconds): string
    {
        if ($seconds < 120) {
            return $seconds.($seconds === 1 ? ' second' : ' seconds');
        }

        return $seconds < 5400
            ? 'about '.(int) ceil($seconds / 60).' minutes'
            : 'about '.(int) ceil($seconds / 3600).' hours';
    }
}
