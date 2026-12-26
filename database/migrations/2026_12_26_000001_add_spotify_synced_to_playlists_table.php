<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // What a Spotify mirror was last imported from, in full: Spotify's
        // version of the playlist (its snapshot_id) and the tracks that
        // import left in the mirror, as one fingerprint
        // (SpotifyLibraryImporter::syncMark). The library import doesn't read
        // again a playlist whose fingerprint still matches: unchanged at
        // Spotify, and in the app. Null: never, or that import didn't finish.
        Schema::table('playlists', function (Blueprint $table) {
            $table->string('spotify_synced', 40)->nullable()->after('share_token');
        });
    }

    public function down(): void
    {
        Schema::table('playlists', function (Blueprint $table) {
            $table->dropColumn('spotify_synced');
        });
    }
};
