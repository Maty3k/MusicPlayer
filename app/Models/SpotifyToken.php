<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['access_token', 'refresh_token', 'expires_at'])]
// Never serialized with its user (User::hasSpotifyToken loads it)
#[Hidden(['access_token', 'refresh_token'])]
class SpotifyToken extends Model
{
    protected function casts(): array
    {
        return [
            // Encrypted at rest — these grant access to the user's Spotify account.
            'access_token' => 'encrypted',
            'refresh_token' => 'encrypted',
            'expires_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
