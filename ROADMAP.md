# Roadmap

What to work on to keep the Music Player healthy, in order. It is a hobby
project with one maintainer, so each item is sized to fit an evening or a
weekend. Tick items off here as they land, and move finished sections to the
log at the bottom.

Last reviewed: 2026-12-21.

## Now: make the base safe and green

- [x] **Clear the security advisories.** `composer audit --locked` on
      `origin/main` reports 85 advisories in 14 packages, most of them in
      `laravel/framework` (28), `symfony/http-foundation` (13),
      `symfony/http-kernel` (9), `guzzlehttp/guzzle` (6), `symfony/mime` (6)
      and `symfony/routing` (6). Run `composer update` within the current
      constraints (Laravel 13.19 → 13.48 at the time of writing), run both
      test suites, and deploy. The live site at music4u.online is probably
      running these versions too.
- [x] **`safer-song-edits` is already merged.** Its two commits are on
      `origin/main`; the branch can be deleted with the others below.
- [x] **Stop the PHP tests depending on the local `.env`.** With
      `SPOTIFY_CLIENT_ID` set locally, 2 tests in `PhoneYouPageTest` fail
      because the You page then says "…, Spotify". Add
      `<env name="SPOTIFY_CLIENT_ID" value=""/>` (and any other optional keys:
      Gemini, Cloudflare) to `phpunit.xml`, so the tests pass on a laptop and
      in CI alike.
- [ ] **Tidy the branches.**
  - [x] Local `main` reset to `origin/main`, and `old-local-main`, which
    kept its two unpushed commits, deleted. The Spotify one ("say *why*
    Spotify is unavailable", with tests) is on `main` as `77970ba`. The
    other, `556a195` (a song row restyle, CSS only), was replaced by the
    desktop redesign.
  - [x] `app-updates-brave` deleted: all 8 commits are on `main` (the last
    two as `9404af9` and `39d3965`, the same changes after a rebase).
  - [x] Merged branches deleted (25, locally and on GitHub, each checked
    to be fully on `main` first); `vanilla` and `laravel` became tags.
  - `local-wip` (2026-08-07) holds the only copy of the fuller Expo app and
    the deepsec workspace. Keep it until the mobile decision below is made.

- [ ] **After the Spotify playback fix deploys** (Done, 2026-12-23):
      every account with Spotify linked connects it again once (Settings →
      Account: Disconnect, then Connect), since only a new sign-in grants
      the new `user-modify-playback-state` permission; until then its page
      plays Spotify tracks from YouTube and says so. In Spotify's dashboard
      the app's owner account needs Premium, and each listener has to be
      added under User Management (the Personal tier allows the owner plus
      5). The tests run against a stand-in for Spotify's SDK, modelled on
      v1.10's code, never Spotify itself: try it with a Premium account in
      Chrome and Safari, on a real iPhone (lock screen, a song ending while
      locked) and on Android (the notification's controls), and with
      repeat on in the Spotify app (the page turns the account's repeat
      off). The Developer Policy decision (below) covers what this does
      too: playing Spotify songs from YouTube, with lyrics.

## Next: keep it from slipping again

- [x] **Automate dependency updates.** Add `.github/dependabot.yml` for
      `composer`, `npm` in `tests/browser`, and `github-actions`, weekly.
      Add a `composer audit` step to `.github/workflows/tests.yml` so a new
      advisory fails CI rather than going unnoticed for months.
- [x] **Upgrade the dev tools.** PHPUnit 12 → 13 (a major release, so check
      the deprecations first), plus Pint, Pail and Collision. Run
      `vendor/bin/pint` once and add a `pint --test` step to CI.
- [x] **Watch the YouTube side.** Most playback and all search go through
      YouTube's public pages (`app/Support/YoutubeExtractor.php`,
      `SearchYoutubeController`), which break when YouTube changes its markup.
      Add a small scheduled GitHub Action (weekly) that runs one real search
      and one extraction and opens an issue if they fail, so breakage is
      found before users find it.
- [x] **Error reporting in production.** Make sure Laravel Cloud's logs, or
      a service like Sentry or Flare, catch 500s. The gif.js mistake that
      took the player page down in a working copy is the kind of thing that
      should page you. Done by email through Resend (no new service): set
      `ERROR_ALERTS_TO` in Laravel Cloud to turn it on. If the emails ever
      get too many or too few, Sentry is the next step.

- [ ] **Spotify's 2026 limits** (developer.spotify.com, the Personal
      tier's rate-limit, access-token and refresh-token pages):
      - [x] Spotify's 429s, its quota used up (`QUOTA_EXCEEDED`, shared by
        everyone using the app) or a moment's rate limit: the endpoint that
        answered isn't asked again until the Retry-After has passed, and
        every read says why and when to try again (2026-12-26, see Done).
      - [x] Spend less of that quota: keep each mirror's `snapshot_id` (the
        playlist's version, in `/me/playlists`) and skip re-reading
        playlists that haven't changed (2026-12-26, see Done).
      - [x] A 401: refresh the token (or fetch a new app token) and try once
        more, as Spotify asks (2026-12-26, see Done).
      - [x] Refresh tokens expire 6 months after sign-in. On `invalid_grant`,
        drop the stored token and say so where it shows (2026-12-26, see
        Done).
      - [x] Link accounts by `account_id` from `/v1/me` rather than `id`:
        Spotify says the user id is not for account linking and the
        account id never changes (2026-12-26, see Done).
      - [ ] `/v1/me` no longer has `email` or `product` on the Personal tier
        (unless Spotify's postponement for apps made before 11 February
        2026 covers them), so `user-read-email` and `user-read-private`
        give nothing, and `status()`'s `premium` (from `product`) is false
        for everyone. The player page doesn't rely on it: Spotify's player
        starts for a linked account, and its `ready` or `account_error`
        decides Premium. Drop the two scopes once it's clear the SDK
        doesn't need them. Spotify's Personal-tier scopes page lists only
        `streaming` and `app-remote-control` as SDK scopes, and says
        Personal apps never receive the data the two give; the SDK's own
        pages list no scopes. Settle it live: connect a Premium account
        with the two left out of `SpotifyController`'s scopes, and play a
        song.

## Later: make it easier to change

- [x] **Split `resources/js/script.js` (15k lines when this started) and
      `public/css/styles.css` (20k lines).** Keep the no-build-step rule: pull out the self-contained
      pieces first, such as the GIF maker, the Song Scanner, the Spotify
      player, the queue and the desktop and phone layouts. Do one piece per
      pull request, with the browser suites green each time. Each piece goes
      in `resources/js/` and `AppBuild::SCRIPT`: the browser gets them
      joined into one script, `/js/script.js`, so it never runs pieces of
      two builds together.
      - [x] The GIF maker → `resources/js/gif-maker.js`.
      - [x] The Song Scanner → `resources/js/song-scanner.js`.
      - [x] Spotify playback (the Web Playback SDK and the Settings →
        Spotify connection) → `resources/js/spotify-playback.js`.
      - [x] The Up next queue → `resources/js/queue.js` (all but
        `followSongChanges`, which wraps script.js's `updateAmpDisplay` as the
        page loads and stays with it in script.js).
      - [x] The playlist import (the Import window: a pasted list, a YouTube
        link, Spotify) → `resources/js/playlist-import.js`. The toasts it
        shares with other actions stay in script.js.
      - [x] The synced lyrics → `resources/js/lyrics.js`. The phone's
        full-screen lyrics and where the desktop shows them are part of the
        layouts.
      - [x] The desktop layout → `resources/js/desktop.js`, as one function
        that the phone shell calls where the code used to be, with what it
        uses of the shell.
      - [x] The phone shell (`mobileV2`) → `resources/js/phone.js`. It goes
        after script.js, not before it: it uses script.js's `let` and `const`
        as the page loads.
      - [x] The stylesheet → 22 files in `resources/css`, which the browser
        gets joined into one, `/css/styles.css`, like the script. They are
        cut where one section ended and the next began, and
        `AppBuild::STYLES` keeps the old order: later rules win over earlier
        ones.
- [x] **Slim `resources/views/music/player.blade.php` (2.6k lines when this
      started, 340 now)** into partials, a piece at a time. The HTML stays
      the same, and every template counts toward the build (`AppBuild`), so
      open pages still notice a deploy.
      - [x] The windows (Settings, Import, Add songs, the GIF maker, the
        first-run setup and the other sheets and dialogs) →
        `resources/views/music/windows`, one file each.
      - [x] The screens and bars (Home and the Library, Search, You, Now
        Playing with its song list, the desktop's sidebar, side panel and
        bar, the phone's dock and tabs) → `resources/views/music/page`, one
        file each.
- [x] **Split `MusicController` (1.3k lines)** by job: playlists, songs, and
      player state, in `app/Http/Controllers/Music`. The address
      (`POST /save-music`), its actions and their answers stay the same.
- [x] **Tidy the browser suites.** Those named after build steps
      (`step4-check`, `step8-fixes-check`, …) are named after what they check
      (`phone-library-check`, `phone-search-check`, …), and each `-fixes`
      suite is part of its parent, so a failure says what broke.
- [x] **Merge the two manual checklists** (`DESKTOP-TESTING.md`,
      `MOBILE-TESTING.md`, 295 items) into `MANUAL-TESTING.md`: what the
      browser suites can't check (real lock screens, headsets, screen
      readers, other browsers), by device. What a suite could check and none
      did is in the suites now.

## Decisions to make

- [ ] **The mobile app (`MusicPlayerMobile/`).** Its README calls it
      unverified scaffolding. It targets the pre-Laravel PHP API
      (`save-music.php`, `config.php`), which no longer exists. Since then
      the web app has become a home-screen app on iPhone with lock-screen
      playback and offline songs. Either:
      1. remove it from `main` (it stays in git history and on `local-wip`), or
      2. commit to it: add Laravel Sanctum tokens, point it at the JSON
         endpoints, and add a CI typecheck.

      Option 1 is less to maintain unless there is something only a native
      app can do.
- [ ] **gif.js.** It is vendored, no longer maintained upstream,
      and only used by the Vinyl GIF Maker. Keep it as is (it works, MIT,
      already credited in the README), or replace it with a maintained
      encoder later if it ever causes trouble.

- [ ] **Spotify on its Personal tier.** Spotify's apps for individuals
      work only for the app owner (who needs Premium) and up to 5 accounts
      added in the dashboard's User Management; for anyone else every
      request with their token answers 403. Either stay on it and say so
      where Spotify is offered, or apply for Spotify's Business tier.
      Spotify's docs leave open whether the app's own token (used for
      accounts without Spotify linked) can read a playlist's songs:
      `/items` lists the `playlist-read-private` permission, which that
      token can't have, though the old `/tracks` listed it too and served
      that token. If Spotify refuses it, link imports work only for the
      allowed accounts (they say "Spotify didn't share this playlist's
      songs" then). Check with the app's keys (locally, never pasting the
      secret anywhere) whether it reads a public playlist's details and
      `/items`, and whether `/users/{id}/playlists` (the profile import)
      still answers: Spotify postponed removing endpoints for apps made
      before 11 February 2026, with no new date.
- [ ] **Spotify's Developer Policy from 7 January 2027**
      (developer.spotify.com/personal/documentation/policy). Read it
      before then; these rules touch how the app works today:
      - I.1.2: when someone disconnects Spotify, delete their personal
        data within five days. Disconnect deletes only the token; the
        mirrored Liked Songs and playlists stay. Whether copies of
        playlists count as personal data isn't said.
      - III.5: no product "integrated with streams or any other content
        from another service, including but not limited to song lyrics".
        Spotify songs play from YouTube matches (on a Premium page, from
        YouTube whenever Spotify can't play them), and LRCLIB's lyrics
        show with every song, Spotify's included.
      - III.9: no transfer of Spotify data to another service, except a
        user's own personal data or "the metadata of the user's own
        playlists". Looking up YouTube matches for someone else's playlist
        is outside that: a pasted link, a profile import, and the
        playlists someone follows, which "Import everything" mirrors and
        "Your playlists" lists.
      - III.14: no use of Spotify Content "to train a machine learning or
        AI model or otherwise ingest Spotify Content into a machine
        learning or AI model". Recommendations send up to 120 "Artist –
        Title" lines from every playlist, Spotify's mirrors included, to
        Gemini (`RecommendationsController`, when `GEMINI_API_KEY` is set).
      - III.7: no segueing, mixing or overlapping Spotify audio with other
        audio. Crossfade fades one song out and the next in on one player,
        never both at once; whether that is a "segue" when one of the two
        streams from Spotify is worth a look (or turn it off for those).
      - II.4 and II.5: attribute Spotify, link back to the album or
        playlist, and show cover art and metadata while a Spotify song
        plays.

## Ideas (not committed to)

- A Navidrome or Jellyfin source, following "Adding a music source" in
  CONTRIBUTING.md.
- Last.fm scrobbling from the `plays` / `play_events` tables.
- A yearly "your year in records" page from the same play history.

## Done

- 2026-12-26: "Continue with Spotify" finds an account by `/v1/me`'s
  `account_id`, which Spotify says never changes and is the one to link
  accounts by, rather than by the user id (`users.spotify_account_id`,
  kept with `spotify_user_id`). An account linked before is found by its
  user id once more and keeps the account id from then on, so a Spotify
  user id that changes later still finds it. One linked with another
  account id is another Spotify account's, whatever its user id: never
  signed in to on the user id alone. When Spotify gives no account id, the
  user id decides, as before.
- 2026-12-26: Import everything reads only what changed. Each playlist it
  imports in full keeps what it was imported from: Spotify's version of
  it (`snapshot_id`, read with its name just before its first page) and
  the tracks the import left in the mirror, as one fingerprint
  (`playlists.spotify_synced`). The next plan marks a playlist unchanged
  when Spotify lists it at that version and the mirror still holds those
  tracks, and the page leaves it as it is ("3 unchanged since the last
  import"), sparing Spotify's limit for this app. A mirror changed in the
  app (a song taken out, moved or added) is read again, as before, and so
  is one whose import was cut short or begun again and left. Liked Songs
  has no version, and is always read. An unchanged mirror takes its name
  from Spotify, as an import would give it.
- 2026-12-26: Spotify's tokens, as its docs ask. A read Spotify answers 401
  gets a new token (the account's refreshed, or a new one of the app's) and
  one more try; another 401 is the answer, and the reads after it use the
  new token. A refresh Spotify refuses (`invalid_grant`: six months after
  the account connected, or access taken back), or a token kept without a
  refresh token, ends the connection: the stored token goes, as Disconnect
  takes it (the Spotify account "Continue with Spotify" signs in with
  stays), so pages stop starting Spotify's player and asking for a token
  that can't come. Where it shows, it is said once: beside Connect in
  Settings, in "Your playlists", in a pasted link or a playlist's songs
  (rather than reading them quietly with the app's own token, which Spotify
  may not let read them), in Import everything (which stops there), and by
  the player page as a Spotify song next starts. After that the account
  reads as one never connected.
- 2026-12-26: Spotify's 429s are waited out, and said. A 429 (the app's
  quota used up, `"reason": "QUOTA_EXCEEDED"`, or a moment's rate limit)
  stops every read of the endpoint that answered (`/me`, `/me/playlists`,
  a playlist's songs…) for everyone until its Retry-After has passed (at
  most a day), without asking Spotify, as its docs ask. Other endpoints are
  still read: Spotify counts the quota by groups of endpoints it doesn't
  name, so a library import that used up the playlists' quota doesn't stop
  "Continue with Spotify". Settings says the connection is there but its
  account can't be read just now (not "Connect Spotify"); "Your playlists",
  a pasted link, a playlist's songs, "Continue with Spotify" and connecting
  say Spotify's limit and when to try again; a list cut short keeps what
  was read and says so; and Import everything stops at the limit, or at
  any wait over a minute, rather than sitting it out, and names the
  playlists left. A used-up quota is logged as a warning.
- 2026-12-26: The dev tools are current: PHPUnit 13 (13.5.6, from 12.5:
  the suite used nothing 12 had deprecated, and runs the same 379 tests and
  2,623 assertions), Collision 8.10 and pao 1.1.7; Pint and Pail already
  were. Installing them needs PHP 8.4.1 or later, which CI, Laravel Cloud
  and CONTRIBUTING.md already use (the app itself still allows 8.3). Pint's
  one finding is formatted (`MemberAccessController`'s imports), and the
  tests workflow checks the code style on every run, naming each file to
  format beside it in a pull request (`.github/scripts/annotate_pint.py`).
- 2026-12-23: Spotify Premium plays through Spotify again. It never
  could on the live site: starting a track on the Web Playback SDK's device
  (`PUT /v1/me/player/play`) needs the `user-modify-playback-state`
  permission, which the app never asked for (`SpotifyController::SCOPES`
  has it now; a link made before lacks it until it is made again). And
  Spotify stopped telling apps on its Personal tier who has Premium
  (`/v1/me` has had no `product` since February 2026), while the page only
  asked when Settings opened, so every Spotify track played from YouTube
  and had the match stored on it. Now the page says when Spotify is linked
  (`spotifyLinked`, `User::hasLinkedSpotify`: a token and the Spotify
  account it belongs to) and starts Spotify's player as it loads: its
  `ready` or `account_error` decides Premium. No YouTube match is stored on
  a linked account's Spotify track any more (`SpotifyResolveController`),
  a Premium page streams every Spotify track, those that had a match
  stored before included, and a re-sync gives each track the video it had
  (`SpotifyLibraryImporter`), so no song's key changes. The page follows
  what Spotify answers and says: a refusal of the whole page (401, or a 403
  not about the track) plays Spotify tracks from YouTube and says to
  connect again; a player that goes away hands its song to YouTube; another
  device taking over shows paused, and Play asks for the track again; a
  track that ends moves on once, and repeat one starts it again; a track
  that never starts, or that Spotify can't load, plays from YouTube; too
  many requests, or the app's quota used up, play from YouTube without
  barring the track, and so do a play request that gets no answer,
  Spotify failing (5xx) and a device Spotify still doesn't know after a
  second try; the account's repeat is turned off so ends are seen; a copy
  of the track Spotify swaps in counts as it; the song playing asked for
  again starts over on the play Spotify holds; the browser holding the
  sound back shows the song paused, and Play resumes it. The sign-in
  refuses an account Spotify turns away (an app on the Personal tier works
  only for the accounts its owner adds) and unlinks it. A connection whose
  Spotify account isn't known here (made before the server kept it, or
  one whose Spotify account another account here signs in with) learns it
  as the page loads: a link for playing through Spotify, kept for 30 days
  in the cache, never for signing in ("Continue with Spotify" still signs
  in only to the account a sign-in or a connection set it for,
  `users.spotify_user_id`). "Your playlists" says to connect again only
  when Spotify turned the link down. `spotify-playback-check` (C, S),
  `LinkedSpotifyKeepsItsTracksTest`, and tests in `SpotifyLoginTest`,
  `SpotifyLibraryImportTest` and `SpotifyPlaylistReadsTest` cover it,
  against a stand-in for Spotify's SDK: not yet tried with Spotify itself.
- 2026-12-23: Spotify imports read playlists the way Spotify's Web API has
  them since its February 2026 changes (developer.spotify.com, the Web API
  changelog): songs from `/playlists/{id}/items` (`/tracks` is gone for
  apps on its Personal tier), each under `item` (`track` before, still
  read), counts from `items.total` (`tracks.total` before). Spotify's own
  playlists (Discover Weekly…) are left out or explained, since Spotify
  keeps their songs from such apps. Local files, episodes and songs
  Spotify no longer has are skipped. A re-sync leaves the mirror as it was,
  instead of emptying it, when Spotify's first page has no entries of a
  playlist it says has some, or entries in a shape this code doesn't read.
  A pasted link or a row of "Your playlists" that gives no songs says why
  (refused, busy, nothing that can come here). A failed read of a
  playlist's songs or of "Import everything" (not a rate limit) is logged
  with Spotify's answer, and the profile import (which Spotify removed for
  such apps) fails with a sentence that says so. `SpotifyLibraryImportTest`,
  `ImportLimitsTest`, `SpotifyPlaylistReadsTest` and
  `SpotifyApiEntriesTest` cover it.
- 2026-12-22: The app's script is one file for the browser,
  `/js/script.js`, made by the server from the files `AppBuild::SCRIPT`
  lists (`AppScriptController`; they live in `resources/js/`), so that
  `script.js` can be split: split files could run parts of two builds
  together while a deploy rolls over, or offline. A server asked for
  another build's script answers `no-store`, which browsers, Cloudflare and
  now the service worker never keep. `app-script-check` covers it, an
  offline start included.
- 2026-12-22: server errors and the player page's browser errors are
  logged and emailed to `ERROR_ALERTS_TO` (`App\Support\ErrorAlerts`,
  `/client-error`), each distinct error at most once an hour.
- 2026-12-21: `tests/Live` checks search, Spotify→YouTube matching and
  playlist import (past its first page) against the real YouTube; the
  `youtube` workflow runs it every Wednesday and on pull requests that
  touch the YouTube code, and opens, updates and closes a `youtube-check`
  issue.
- 2026-12-21: Dependabot opens weekly update PRs (Composer, the browser
  suites' npm packages, GitHub Actions; minor and patch grouped) and
  security-fix PRs as soon as an advisory lands. The tests workflow runs
  `composer audit` on every push and pull request and every Monday, so a
  new advisory fails a run within a week.
- 2026-12-21: Desktop Now Playing keeps the lyrics beside the turntable
  whenever that leaves the turntable at least 360px (so 1024x768 and
  800x600 too); below it, only their top had shown and the sung line sat
  below the fold. Decided: a smaller turntable beats hidden lyrics.
- 2026-12-21: Lyrics pick the song's own language (title and artist must
  match, then the script most entries of the played version agree on);
  "Other lyrics" switches and is remembered per song. LRC offsets,
  repeated timestamps and instrumental breaks are timed right.
  `lyrics-check` covers it.
- 2026-12-21: Phone landscape is a split: playlist left, playing song
  right with the full transport; the installed app may rotate.
  `landscape-check` covers it.
- 2026-12-21: A UI audit's fixes: broken covers fall back to the ♪, and
  the phone lyrics' expand chip and "0s" chip no longer overlap or squash.
  `broken-covers-check` and `lyrics-check` cover them.
- 2026-12-21: `composer update` within the constraints (Laravel 13.38 →
  13.48, Symfony 8.1 → 8.2, Guzzle kept on 7.x): `composer audit` is clean.
  `UploadSongTest` now expects Laravel to refuse a file hidden behind an
  empty field of the same name, which later 13.x releases do.
- 2026-12-21: `phpunit.xml` blanks the Spotify and Gemini keys, so the tests
  pass with a filled-in local `.env`.
- 2026-12-21: Restored `public/vendor/gif.js`. Deleting it in a working copy
  made the player page return 500.
