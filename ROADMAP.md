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
  - [x] Local `main` reset to `origin/main`. Its two unpushed commits are
    kept on `old-local-main` (local only). The Spotify one ("say *why*
    Spotify is unavailable", with tests) is rebased onto today's `main` as
    the `spotify-unavailable-reason` branch, ready for a PR. The other,
    `556a195` (a song row restyle, CSS only), predates the desktop
    redesign; decide whether any of it is still wanted, then delete
    `old-local-main`.
  - [x] `app-updates-brave` deleted: all 8 commits are on `main` (the last
    two as `9404af9` and `39d3965`, the same changes after a rebase).
  - [x] Merged branches deleted (25, locally and on GitHub, each checked
    to be fully on `main` first); `vanilla` and `laravel` became tags.
  - `local-wip` (2026-08-07) holds the only copy of the fuller Expo app and
    the deepsec workspace. Keep it until the mobile decision below is made.

## Next: keep it from slipping again

- [x] **Automate dependency updates.** Add `.github/dependabot.yml` for
      `composer`, `npm` in `tests/browser`, and `github-actions`, weekly.
      Add a `composer audit` step to `.github/workflows/tests.yml` so a new
      advisory fails CI rather than going unnoticed for months.
- [ ] **Upgrade the dev tools.** PHPUnit 12 → 13 (a major release, so check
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

- [ ] **Spotify's 2026 limits.** A 429 whose error reason is
      `QUOTA_EXCEEDED` (the Personal tier's quota, shared by everyone using
      the app) should stop every Spotify read until its Retry-After has
      passed, rather than each import waiting and trying again. Refresh
      tokens now expire 6 months after sign-in: on `invalid_grant`, drop
      the stored token so Settings offers Connect again, instead of imports
      quietly falling back to the app's own token.

## Later: make it easier to change

- [ ] **Split `public/js/script.js` (16k lines) and `public/css/styles.css`
      (20k lines).** Keep the no-build-step rule and use native ES modules
      (`<script type="module">`): pull out the self-contained pieces first,
      such as the GIF maker, the Song Scanner, the Spotify player, the queue
      and the desktop and phone layouts. Do one module per pull request, with
      the browser suites green each time.
- [ ] **Slim `resources/views/music/player.blade.php` (2.5k lines)** into
      Blade components or partials that match the JS modules above.
- [ ] **Split `MusicController` (1.3k lines)** by job: playlists, songs, and
      player state. Most of its routes already have feature tests to lean on.
- [ ] **Tidy the browser suites.** `tests/browser/suites` has names that
      come from the build steps (`step4-check.js`, `step8-fixes-check.js`,
      …). Rename them by feature, and merge each `-fixes` suite into its
      parent, so a failure says what broke.
- [ ] **Merge the two manual checklists** (`DESKTOP-TESTING.md`,
      `MOBILE-TESTING.md`) down to what the browser suites can't cover (real
      lock screens, headsets, screen readers), and run them before each
      release.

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
      where Spotify is offered, or apply for Spotify's Business tier. Before
      deciding, check with the app's keys (locally, never pasting the
      secret anywhere) whether its own token, the one used for visitors
      without Spotify linked, still reads a public playlist's details and
      `/items`, and whether `/users/{id}/playlists` (the profile import)
      still answers: if not, those imports work only for the allowed
      accounts.

## Ideas (not committed to)

- A Navidrome or Jellyfin source, following "Adding a music source" in
  CONTRIBUTING.md.
- Last.fm scrobbling from the `plays` / `play_events` tables.
- A yearly "your year in records" page from the same play history.

## Done

- 2026-12-23: Spotify imports read playlists the way Spotify's Web API has
  them since its February 2026 changes (developer.spotify.com, the Web API
  changelog): songs from `/playlists/{id}/items` (`/tracks` is gone for
  apps on its Personal tier), each under `item` (`track` before, still
  read), counts from `items.total` (`tracks.total` before). Spotify's own
  playlists (Discover Weekly…) are left out or explained, since Spotify
  keeps their songs from such apps. A re-sync whose first page holds no
  songs leaves the mirror as it was instead of emptying it, Spotify's
  failures are logged with its answer, and the profile import (which
  Spotify removed for such apps) fails with a sentence that says so.
  `SpotifyLibraryImportTest`, `ImportLimitsTest` and
  `SpotifyPlaylistReadsTest` cover it.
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
  `ui-fixes-check` covers them.
- 2026-12-21: `composer update` within the constraints (Laravel 13.38 →
  13.48, Symfony 8.1 → 8.2, Guzzle kept on 7.x): `composer audit` is clean.
  `UploadSongTest` now expects Laravel to refuse a file hidden behind an
  empty field of the same name, which later 13.x releases do.
- 2026-12-21: `phpunit.xml` blanks the Spotify and Gemini keys, so the tests
  pass with a filled-in local `.env`.
- 2026-12-21: Restored `public/vendor/gif.js`. Deleting it in a working copy
  made the player page return 500.
