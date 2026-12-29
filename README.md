# Music Player

A vinyl-room music player — YouTube, MP3, and Spotify playback with playlists,
a records-conveyor collection view, a Song Scanner (ID3 tags + Gemini
album-cover identification), a Vinyl GIF Maker, and crackle SFX — rebuilt as a
multi-user **Laravel 13** app.

- **Accounts**: registration, login, email verification (Resend in
  production, `log` mailer locally).
- **Per-user libraries**: playlists and songs live in the database (SQLite
  locally, Postgres on Laravel Cloud). Uploaded audio files go to the
  configured storage disk (a bucket in production, see DEPLOY.md).
- **Spotify**: per-user OAuth (tokens encrypted at rest), playlist import,
  one-click whole-library import (Liked Songs + every playlist, re-runnable
  to sync), Web Playback SDK streaming for Premium, and automatic
  Spotify→YouTube resolution so non-Premium accounts can play imports too.
- **Frontend**: the original hand-built vinyl UI (plain CSS/JS, no build
  step) served from `public/`, driven by Blade + JSON endpoints.

## Local development

```bash
composer install
cp .env.example .env && php artisan key:generate
touch database/database.sqlite
php artisan migrate
php artisan serve
```

Register at `http://localhost:8000/register`; the verification link lands in
`storage/logs/laravel.log` (local mailer is `log`). To load the pre-rewrite
library snapshot into your account:

```bash
php artisan music:import you@example.com
```

## Cloudflare source (your own MP3/M4A files)

Settings → **Source** switches the Search tab between your playlists and the
files in a Cloudflare R2 bucket, served by a Worker (`/list`, `/file/<key>`,
`/upload/<key>`, each with `?t=<token>`). Set both in `.env` (never
committed; on Laravel Cloud as environment variables):

```bash
CLOUD_MUSIC_URL=https://name.account.workers.dev
CLOUD_MUSIC_TOKEN=...
```

The token is one secret for every account, so it stays on the server: the
page only talks to `/cloud-music/*` (`CloudMusicController`), which adds it
to each call to the Worker and streams the files on with HTTP Range. The
songs play through one reused `<audio>` element, so they keep playing on a
locked iPhone, with lock-screen controls. The page side is in
`public/js/cloud-music.js`.

Songs can also be kept on the device, for listening with no connection:
Settings → Source → **On this device** (Download all), the button on each
Search row, or a playlist's Save for offline. They sit in the service
worker's `cloud-v1` cache under each song's exact address, and `public/sw.js`
plays them from there, ranges and all, together with the last copy of the
list. With no connection, or the server failing, Search and Next offer
only the kept songs. Logging out removes them, like everything else the app
keeps on a device.

## Deployment

See [DEPLOY.md](DEPLOY.md) for the Laravel Cloud walkthrough (Postgres,
Resend, Spotify/Gemini keys).

## Repo layout

- `app/Http/Controllers` — player page + JSON endpoints (`/save-music`,
  `/spotify`, `/spotify-library`, `/spotify-resolve`, `/search-youtube`, `/scan-cover`).
- `resources/js` — the app's script, which the page loads joined as
  `/js/script.js` (`AppBuild::SCRIPT`), and `resources/css` its styles, joined
  as `/css/styles.css` (`AppBuild::STYLES`).
- `public/js`, `public/vendor/gif.js` — the rest of the vinyl UI's files, and `public/sw.js`, the service worker.
- `database/legacy/music.json` — library snapshot used by `music:import`.
- `MusicPlayerMobile/` — Expo/React Native shell (targets the legacy API;
  needs a Sanctum flow before it works against this backend).
- The original vanilla-PHP implementation lives in git history: the
  `vanilla` tag is its last state (`git checkout vanilla`), and the
  `laravel` tag is the rewrite as first merged.

## Contributing

Changes are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the
app and its tests, how to send a change, and how to add a new music source
(for example your own Navidrome or Jellyfin server).

Found a security problem? Please report it privately, as described in
[SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). `public/vendor/gif.js` is [gif.js](https://github.com/jnordberg/gif.js)
by Johan Nordberg, also MIT.

This is an independent hobby project. It is not affiliated with or endorsed by
YouTube, Google, Spotify or Apple; their names are used only to say what the
app can connect to.
