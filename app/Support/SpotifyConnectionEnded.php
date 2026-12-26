<?php

namespace App\Support;

use RuntimeException;

/**
 * A read that Spotify answered 401, whose token Spotify then wouldn't
 * refresh (SpotifyApi::send()): the account's connection has ended, and its
 * stored token is gone. Its message is the sentence for the person.
 */
class SpotifyConnectionEnded extends RuntimeException
{
    public function __construct()
    {
        parent::__construct(SpotifyApi::ENDED.' Connect Spotify again in Settings → Account.');
    }
}
