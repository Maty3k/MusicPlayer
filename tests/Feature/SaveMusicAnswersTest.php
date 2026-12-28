<?php

namespace Tests\Feature;

use App\Models\Playlist;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * What POST /save-music answers where no other test looks: renaming and
 * recolouring, the refusals, and where the resume point goes when songs
 * leave. The page, and pages opened before a deploy, read these answers word
 * for word (assertExactJson), whichever class behind MusicController gives
 * them.
 */
class SaveMusicAnswersTest extends TestCase
{
    use RefreshDatabase;

    private function user(): User
    {
        return User::forceCreate([
            'name' => 'Curator',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
    }

    /** @param  array<int, string>  $titles */
    private function playlist(User $user, string $slug, array $titles = [], int $current = 0): Playlist
    {
        $playlist = $user->playlists()->create([
            'slug' => $slug, 'name' => ucfirst($slug), 'color' => '#d4a574',
            'current_index' => $current, 'source' => 'user', 'position' => $user->playlists()->count(),
        ]);
        foreach ($titles as $i => $title) {
            $playlist->songs()->create(['position' => $i, 'title' => $title, 'artist' => 'Artist', 'youtube_id' => str_pad($title, 11, '_')]);
        }

        return $playlist;
    }

    /** @param  array<string, mixed>  $data */
    private function save(User $user, array $data): TestResponse
    {
        return $this->actingAs($user)->postJson('/save-music', $data)->assertOk();
    }

    /** @return array<int, string> */
    private function titles(Playlist $playlist): array
    {
        return $playlist->songs()->pluck('title')->all();
    }

    private function refused(string $error): array
    {
        return ['success' => false, 'error' => $error];
    }

    public function test_an_unknown_action_is_refused(): void
    {
        $user = $this->user();

        foreach ([[], ['action' => ''], ['action' => 'nope'], ['action' => 'Rename'], ['action' => ['rename']]] as $data) {
            $this->save($user, $data)->assertExactJson($this->refused('Invalid action'));
        }
    }

    public function test_rename_takes_up_to_90_characters_and_trims(): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'mix');
        $long = str_repeat('é', 90);

        $this->save($user, ['action' => 'rename', 'playlist' => 'mix', 'name' => '  Late night  '])->assertExactJson(['success' => true]);
        $this->assertSame('Late night', $mix->refresh()->name);
        $this->save($user, ['action' => 'rename', 'playlist' => 'mix', 'name' => $long])->assertExactJson(['success' => true]);
        $this->assertSame($long, $mix->refresh()->name);

        foreach ([['mix', ''], ['mix', '   '], ['mix', $long.'é'], ['mix', ['x']], ['nope', 'Name'], ['', 'Name']] as [$slug, $name]) {
            $this->save($user, ['action' => 'rename', 'playlist' => $slug, 'name' => $name])
                ->assertExactJson($this->refused('Invalid playlist or empty name'));
        }
        $this->assertSame($long, $mix->refresh()->name);
    }

    public function test_recolor_takes_a_six_digit_colour_only(): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'mix');

        $this->save($user, ['action' => 'recolor', 'playlist' => 'mix', 'color' => '#7eB8da'])->assertExactJson(['success' => true]);
        $this->assertSame('#7eB8da', $mix->refresh()->color);

        foreach ([['mix', ''], ['mix', 'red'], ['mix', '#fff'], ['mix', '#7eb8da;x'], ['nope', '#7eb8da']] as [$slug, $color]) {
            $this->save($user, ['action' => 'recolor', 'playlist' => $slug, 'color' => $color])
                ->assertExactJson($this->refused('Invalid playlist or color format'));
        }
        $this->assertSame('#7eB8da', $mix->refresh()->color);
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function refusals(): array
    {
        return [
            'switching to no playlist' => [['action' => 'switchPlaylist', 'playlist' => 'nope'], 'Invalid playlist'],
            'adding nothing' => [['action' => 'add'], 'Missing song data'],
            'adding a song with no title' => [['action' => 'add', 'song' => ['title' => ' ', 'youtube_id' => 'aaaaaaaaaaa']], 'Missing song data'],
            'importing nothing' => [['action' => 'addBatch', 'songs' => []], 'No songs to import'],
            'importing something else' => [['action' => 'addBatch', 'songs' => 'x'], 'No songs to import'],
            'moving to the same playlist' => [['action' => 'moveSong', 'fromPlaylist' => 'mix', 'toPlaylist' => 'mix', 'songIndex' => 0], 'Cannot move to same playlist'],
            'copying to the same playlist' => [['action' => 'copySong', 'fromPlaylist' => 'mix', 'toPlaylist' => 'mix', 'songIndex' => 0], 'Cannot copy to same playlist'],
            'unsharing no playlist' => [['action' => 'unshare', 'playlist' => 'nope'], 'Invalid playlist'],
            'a cover for no playlist' => [['action' => 'setCover', 'playlist' => 'nope', 'songIndex' => 0], 'Invalid playlist'],
            'liking nothing' => [['action' => 'favorite'], 'Missing song data'],
            'liking a song with no title' => [['action' => 'favorite', 'song' => ['artist' => 'Nobody']], 'Missing song data'],
        ];
    }

    /** @param  array<string, mixed>  $data */
    #[DataProvider('refusals')]
    public function test_it_says_why_it_refuses(array $data, string $error): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'mix', ['one', 'two']);

        $this->save($user, $data)->assertExactJson($this->refused($error));

        $this->assertSame(['one', 'two'], $this->titles($mix));
        $this->assertSame(1, $user->playlists()->count());
    }

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function editsOfAPlaylist(): array
    {
        $song = ['title' => 'New', 'youtube_id' => 'nnnnnnnnnnn'];

        return array_map(fn (array $data): array => [$data], [
            'switch' => ['action' => 'switch', 'playlist' => 'theirs', 'index' => 1, 'activate' => true],
            'switchPlaylist' => ['action' => 'switchPlaylist', 'playlist' => 'theirs'],
            'add' => ['action' => 'add', 'playlist' => 'theirs', 'song' => $song],
            'addBatch' => ['action' => 'addBatch', 'playlist' => 'theirs', 'songs' => [$song]],
            'delete' => ['action' => 'delete', 'playlist' => 'theirs', 'index' => 0],
            'rename' => ['action' => 'rename', 'playlist' => 'theirs', 'name' => 'Mine now'],
            'recolor' => ['action' => 'recolor', 'playlist' => 'theirs', 'color' => '#000000'],
            'deletePlaylist' => ['action' => 'deletePlaylist', 'playlist' => 'theirs'],
            'moveSong from it' => ['action' => 'moveSong', 'fromPlaylist' => 'theirs', 'toPlaylist' => 'mine', 'songIndex' => 0],
            'moveSong into it' => ['action' => 'moveSong', 'fromPlaylist' => 'mine', 'toPlaylist' => 'theirs', 'songIndex' => 0],
            'copySong from it' => ['action' => 'copySong', 'fromPlaylist' => 'theirs', 'toPlaylist' => 'mine', 'songIndex' => 0],
            'copySong into it' => ['action' => 'copySong', 'fromPlaylist' => 'mine', 'toPlaylist' => 'theirs', 'songIndex' => 0],
            'setCover' => ['action' => 'setCover', 'playlist' => 'theirs', 'songIndex' => 1],
            'reorder' => ['action' => 'reorder', 'playlist' => 'theirs', 'order' => [1, 0]],
            'share' => ['action' => 'share', 'playlist' => 'theirs'],
            'unshare' => ['action' => 'unshare', 'playlist' => 'theirs'],
            'getPlaylist' => ['action' => 'getPlaylist', 'playlist' => 'theirs'],
        ]);
    }

    /** @param  array<string, mixed>  $data */
    #[DataProvider('editsOfAPlaylist')]
    public function test_someone_elses_playlist_is_as_good_as_none(array $data): void
    {
        $other = $this->user();
        $theirs = $this->playlist($other, 'theirs', ['one', 'two']);
        $theirs->update(['share_token' => 'their-link']);
        $me = $this->user();
        $mine = $this->playlist($me, 'mine', ['three']);
        $before = $theirs->refresh()->toArray();

        $answer = $this->save($me, $data)->assertJson(['success' => false]);

        $this->assertSame(['success', 'error'], array_keys($answer->json()));
        $this->assertSame($before, $theirs->refresh()->toArray());
        $this->assertSame(['one', 'two'], $this->titles($theirs));
        $this->assertSame(['three'], $this->titles($mine));
        $this->assertSame(['mine'], $me->playlists()->pluck('slug')->all());
    }

    public function test_an_import_into_an_empty_account_makes_favorites(): void
    {
        $user = $this->user();

        $this->save($user, ['action' => 'addBatch', 'songs' => [['title' => 'One', 'youtube_id' => 'aaaaaaaaaaa']]])
            ->assertExactJson(['success' => true, 'added' => 1, 'skipped' => 0, 'total' => 1, 'playlistId' => 'favorites']);

        $this->assertSame([['favorites', 'Favorites', '#d4a574', 0]], $user->playlists()->get()->map(fn ($p) => [$p->slug, $p->name, $p->color, $p->position])->all());
    }

    public function test_an_import_never_makes_any_other_missing_playlist(): void
    {
        $user = $this->user();
        $user->update(['active_playlist_slug' => 'gone']);

        $this->save($user, ['action' => 'addBatch', 'songs' => [['title' => 'One']]])->assertExactJson($this->refused('Invalid active playlist'));

        $this->assertSame(0, $user->playlists()->count());
    }

    public function test_deleting_a_song_keeps_the_resume_point_on_its_song(): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'mix', ['one', 'two', 'three'], current: 1);
        $user->update(['active_playlist_slug' => 'mix']);

        // After it: stays. Before it: one down. The last one, playing: the new last.
        $this->save($user, ['action' => 'delete', 'index' => 2])->assertExactJson(['success' => true, 'newIndex' => 1]);
        $this->save($user, ['action' => 'delete', 'index' => 0])->assertExactJson(['success' => true, 'newIndex' => 0]);
        $this->assertSame([['two', 0]], $mix->songs()->get()->map(fn ($s) => [$s->title, $s->position])->all());
        $this->save($user, ['action' => 'delete', 'index' => 0])->assertExactJson(['success' => true, 'newIndex' => 0]);
    }

    public function test_moving_a_song_away_keeps_the_resume_point_on_its_song(): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'mix', ['one', 'two', 'three'], current: 2);
        $other = $this->playlist($user, 'other', ['four']);

        $this->save($user, ['action' => 'moveSong', 'fromPlaylist' => 'mix', 'toPlaylist' => 'other', 'songIndex' => 0])
            ->assertExactJson(['success' => true, 'newIndex' => 1, 'fromCount' => 2, 'toCount' => 2]);

        $this->assertSame(['two', 'three'], $this->titles($mix));
        $this->assertSame(['four', 'one'], $this->titles($other));
        $this->assertSame(1, $mix->refresh()->current_index);
    }

    public function test_a_song_does_not_move_into_a_full_playlist(): void
    {
        config(['library.playlist_songs' => 1]);
        $user = $this->user();
        $mix = $this->playlist($user, 'mix', ['one']);
        $full = $this->playlist($user, 'full', ['two']);

        $answer = $this->save($user, ['action' => 'moveSong', 'fromPlaylist' => 'mix', 'toPlaylist' => 'full', 'songIndex' => 0]);

        $this->assertFalse($answer->json('success'));
        $this->assertSame(['one'], $this->titles($mix));
        $this->assertSame(['two'], $this->titles($full));
    }

    public function test_reorder_takes_the_active_playlist_when_none_is_named(): void
    {
        $user = $this->user();
        $this->playlist($user, 'first', ['a', 'b']);
        $active = $this->playlist($user, 'active', ['one', 'two']);
        $empty = $this->playlist($user, 'empty');
        $user->update(['active_playlist_slug' => 'active']);

        $this->save($user, ['action' => 'reorder', 'order' => [1, 0]])->assertExactJson(['success' => true]);
        $this->assertSame(['two', 'one'], $this->titles($active));
        // Nothing to order: done, whatever was sent
        $this->save($user, ['action' => 'reorder', 'playlist' => $empty->slug])->assertExactJson(['success' => true]);
    }

    public function test_a_file_of_your_own_played_twice_is_one_song_in_the_history(): void
    {
        $user = $this->user();
        foreach (['Take one', 'Take one, renamed'] as $title) {
            $this->save($user, ['action' => 'recordPlay', 'song' => ['title' => $title, 'mp3_url' => '/media/a.mp3']])->assertExactJson(['success' => true]);
        }

        $this->assertSame([['mp3:'.md5('/media/a.mp3'), 'Take one, renamed', 2]], $user->plays()->get()->map(fn ($p) => [$p->dedupe_key, $p->title, (int) $p->play_count])->all());
        $this->assertSame(2, $user->playEvents()->count());
    }

    public function test_taking_a_like_back_keeps_the_resume_point_on_its_song(): void
    {
        $user = $this->user();
        $fav = $this->playlist($user, 'favorites', ['one', 'two', 'three'], current: 1);
        $like = fn (string $title) => $this->save($user, ['action' => 'favorite', 'song' => ['title' => $title, 'youtube_id' => str_pad($title, 11, '_')]]);

        $like('three')->assertExactJson(['success' => true, 'favorited' => false, 'key' => 'yt:three______']);
        $this->assertSame(1, $fav->refresh()->current_index);
        $like('one')->assertExactJson(['success' => true, 'favorited' => false, 'key' => 'yt:one________']);
        $this->assertSame(0, $fav->refresh()->current_index);
        $this->assertSame(['two'], $this->titles($fav));
    }

    public function test_an_uploaded_file_links_to_a_song_whose_artist_names_more_people(): void
    {
        $user = $this->user();
        $mix = $this->playlist($user, 'favorites');
        $mix->songs()->create(['position' => 0, 'title' => 'Under Pressure', 'artist' => 'Queen & David Bowie', 'youtube_id' => 'aaaaaaaaaaa', 'mp3_url' => '']);
        $upload = fn (string $title, string $file) => $this->save($user, ['action' => 'add', 'link' => true, 'song' => ['title' => $title, 'artist' => 'Queen', 'mp3_url' => $file]]);

        $upload('Under Pressure (Remastered)', '/media/a.mp3')->assertExactJson(['success' => true, 'linked' => true, 'index' => 0]);
        $this->assertSame('/media/a.mp3', $mix->songs()->first()->mp3_url);
        // A title with nothing to compare never links: it's a song of its own
        $upload('???', '/media/b.mp3')->assertExactJson(['success' => true, 'index' => 1]);
    }
}
