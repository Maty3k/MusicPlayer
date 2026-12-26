<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // The Spotify account behind "Continue with Spotify", by the id
            // Spotify says never changes and is the one to link accounts by
            // (/v1/me's account_id). Set with spotify_user_id; an account
            // linked before this column existed gets it at its next sign-in
            // (SpotifyController::linkedUser).
            $table->string('spotify_account_id', 64)->nullable()->unique()->after('spotify_user_id');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['spotify_account_id']);
            $table->dropColumn('spotify_account_id');
        });
    }
};
