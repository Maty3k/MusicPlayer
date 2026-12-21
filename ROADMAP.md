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
- [ ] **Bring `safer-song-edits` up to date with `origin/main` and merge
      it.** It is 2 commits ahead and 10 behind (the `security-updates` merge).
      The two merge cleanly.
- [x] **Stop the PHP tests depending on the local `.env`.** With
      `SPOTIFY_CLIENT_ID` set locally, 2 tests in `PhoneYouPageTest` fail
      because the You page then says "…, Spotify". Add
      `<env name="SPOTIFY_CLIENT_ID" value=""/>` (and any other optional keys:
      Gemini, Cloudflare) to `phpunit.xml`, so the tests pass on a laptop and
      in CI alike.
- [ ] **Tidy the branches.**
  - Reset the local `main` to `origin/main`. It is 134 commits behind and
    still holds 2 commits that never reached `origin/main`:
    `556a195` (song row restyle, CSS only) and `364b550` (say *why* Spotify
    is unavailable, with tests). Decide whether each is still wanted. The
    Spotify message one is probably worth rebasing onto a branch of its own.
  - `app-updates-brave`: 6 of its 8 commits are on `origin/main` under other
    hashes. Check `6fffe55` ("Bring an open page up to a new version when
    nobody is using it") and `d11df59` ("Leave Safari's edge strips out in
    Brave on iPhone") against what `queue-and-updates` shipped, then delete
    the branch.
  - Delete the merged branches (`cloudflare-offline`, `cloudflare-source`,
    `iphone-polish`, `queue-and-updates`, `queue-everywhere`,
    `security-updates`) locally and on GitHub.
  - `local-wip` (2026-08-07) holds the only copy of the fuller Expo app and
    the deepsec workspace. Keep it until the mobile decision below is made.

## Next: keep it from slipping again

- [ ] **Automate dependency updates.** Add `.github/dependabot.yml` for
      `composer`, `npm` in `tests/browser`, and `github-actions`, weekly.
      Add a `composer audit` step to `.github/workflows/tests.yml` so a new
      advisory fails CI rather than going unnoticed for months.
- [ ] **Upgrade the dev tools.** PHPUnit 12 → 13 (a major release, so check
      the deprecations first), plus Pint, Pail and Collision. Run
      `vendor/bin/pint` once and add a `pint --test` step to CI.
- [ ] **Watch the YouTube side.** Most playback and all search go through
      YouTube's public pages (`app/Support/YoutubeExtractor.php`,
      `SearchYoutubeController`), which break when YouTube changes its markup.
      Add a small scheduled GitHub Action (weekly) that runs one real search
      and one extraction and opens an issue if they fail, so breakage is
      found before users find it.
- [ ] **Error reporting in production.** Make sure Laravel Cloud's logs, or
      a service like Sentry or Flare, catch 500s. The gif.js mistake that
      took the player page down in a working copy is the kind of thing that
      should page you.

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

- [ ] **Desktop Now Playing on smaller screens (about 1024x768 and
      below).** The lyrics sit under the turntable with only a 28px strip
      showing, so the sung line and the lyric controls are below the fold
      and nothing scrolls them into view. Showing a 3–4 line lyrics box
      means shrinking the turntable from about 660px to about 470px wide
      at 1024x768. Pick one: a smaller turntable, lyrics beside it from a
      lower width, or keep it as it is.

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

## Ideas (not committed to)

- A Navidrome or Jellyfin source, following "Adding a music source" in
  CONTRIBUTING.md.
- Last.fm scrobbling from the `plays` / `play_events` tables.
- A yearly "your year in records" page from the same play history.

## Done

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
