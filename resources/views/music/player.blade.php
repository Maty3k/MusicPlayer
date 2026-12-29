@php
    // Render-side sanitizers ported from the legacy sanitize.php. Colors are
    // validated before being interpolated raw into style="..." attributes.
    if (!function_exists('nt_safe_css_color')) {
        function nt_safe_css_color($c, string $fallback = '#d4a574'): string
        {
            if (!is_string($c)) {
                return $fallback;
            }
            $c = trim($c);
            if (preg_match('/^#[0-9a-fA-F]{3,8}$/', $c)) {
                return $c;
            }
            if (preg_match('/^(rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s]+\)$/i', $c)) {
                return $c;
            }
            if (preg_match('/^[a-zA-Z]{1,30}$/', $c)) {
                return $c;
            }
            return $fallback;
        }
    }
@endphp<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    {{-- This page's build (App\Support\AppBuild): script.js compares it with
         /version to notice a deploy that came out after the page opened --}}
    <meta name="app-build" content="{{ \App\Support\AppBuild::id() }}">
    <title>Music Player</title>
    {{-- Errors this page hits in the browser go to /client-error (logged, and
         emailed through App\Support\ErrorAlerts). First in the page so the
         scripts below are covered. Only this site's own scripts: another
         site's (YouTube, Spotify) reach the page as a bare "Script error."
         with nothing to act on. At most 5 distinct errors per page load. --}}
    <script>
        (function () {
            var sent = {}, count = 0;
            var NOISE = /ResizeObserver loop|^Script error\.?$/;
            function report(message, source, line, column, stack) {
                message = String(message || '').slice(0, 500);
                if (!message || NOISE.test(message) || count >= 5) return;
                var key = message + '|' + source + '|' + line;
                if (sent[key]) return;
                sent[key] = true;
                count++;
                try {
                    var token = document.querySelector('meta[name="csrf-token"]');
                    fetch('/client-error', {
                        method: 'POST',
                        keepalive: true,
                        credentials: 'same-origin',
                        headers: {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                            'X-CSRF-TOKEN': token ? token.content : ''
                        },
                        body: JSON.stringify({
                            message: message, source: source || '', line: line || 0, column: column || 0,
                            stack: String(stack || '').slice(0, 3000), page: location.pathname
                        })
                    }).catch(function () {});
                } catch (e) { /* reporting must never break the page */ }
            }
            function ownScript(file) {
                return !file || file.indexOf(location.origin + '/') === 0;
            }
            window.addEventListener('error', function (e) {
                // Script errors only: a failed image or audio has no message
                if (!e || !e.message || !ownScript(e.filename)) return;
                report(e.message, e.filename, e.lineno, e.colno, e.error && e.error.stack);
            });
            window.addEventListener('unhandledrejection', function (e) {
                var r = e && e.reason;
                // Aborted requests (a song change cancels its fetches) aren't errors
                if (!r || r.name === 'AbortError') return;
                var stack = r.stack || '';
                if (stack && stack.indexOf(location.origin + '/') === -1 && /https?:\/\//.test(stack)) return;
                report('Unhandled promise rejection: ' + (r.message || String(r)), '', 0, 0, stack);
            });
        })();
    </script>
    <link rel="manifest" href="/manifest.webmanifest">
    <meta name="theme-color" content="#14262b">
    {{-- Brave's Night Mode (Dark Reader) would recolour a page that is dark already --}}
    <meta name="darkreader-lock">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <link rel="apple-touch-icon" href="/icons/icon-192.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="{{ asset('css/styles.css') }}?v={{ filemtime(public_path('css/styles.css')) }}">
    <script>
        /* Room theme, applied before first paint so no default-color flash.
           Kept in sync with ROOM_THEMES in script.js. */
        (function () {
            try {
                window.__roomThemeColors = { 'blue-hour': '#14262b', 'golden-hour': '#211a16', 'after-hours': '#14171e', 'velvet': '#201318', 'greenroom': '#171d13' };
                var t = localStorage.getItem('musicTheme');
                if (t && t !== 'blue-hour' && window.__roomThemeColors[t]) {
                    document.documentElement.setAttribute('data-theme', t);
                    var m = document.querySelector('meta[name="theme-color"]');
                    if (m) m.setAttribute('content', window.__roomThemeColors[t]);
                }
                if (localStorage.getItem('sleeveStyle') === 'lean') {
                    document.documentElement.setAttribute('data-sleeve', 'lean');
                }
            } catch (e) { /* private mode etc. — default theme */ }
        })();
        /* Phone shell, before first paint: the React Native app (?app=1) gets
           none of the tab bar (the phone CSS can't tell it apart otherwise),
           and a reload reopens the tab its history entry was on. */
        (function () {
            var root = document.documentElement;
            // Brave (on iPhone a WebKit browser like Safari, with opaque bars
            // of its own): Safari's edge strips would only add bands there
            // (styles.css, IPHONE), and it can't add apps to the Home Screen
            // (phone.js, the Install sheet)
            window.IS_BRAVE = !!navigator.brave || /\bBrave\b/.test(navigator.userAgent);
            if (window.IS_BRAVE) root.classList.add('m-brave');
            if (window.ReactNativeWebView || new URLSearchParams(location.search).has('app')) {
                root.classList.add('app-shell');
                return;
            }
            // Desktop redesign scope (html.dv2): wider than 600px and not a
            // short landscape touch phone, i.e. outside both phone shells.
            // Same query as phone.js's shellMq, which keeps it in sync.
            if (!window.matchMedia('(max-width: 600px), (min-width: 601px) and (max-height: 500px) and (pointer: coarse)').matches) {
                root.classList.add('dv2');
            }
            var tab = 'home';
            try {
                var st = history.state;
                if (st && st.mDepth > 0 && (st.mTab === 'search' || st.mTab === 'library')) tab = st.mTab;
                // The You page over Home (phone.js drops this if it doesn't adopt it)
                else if (st && st.mDepth > 0 && st.mStack && st.mStack[0] && st.mStack[0].n === 'you') root.classList.add('m-you');
            } catch (e) {}
            root.setAttribute('data-m-tab', tab);
            // The browser's install prompt can fire before script.js runs:
            // keep it for the phone You page's Install row (and the desktop
            // avatar menu's). Only phone-width pages swap the browser's own
            // install UI for that row.
            window.addEventListener('beforeinstallprompt', function (e) {
                if (window.matchMedia('(max-width: 600px)').matches) e.preventDefault();
                window.__installPrompt = e;
            });
        })();
    </script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jsmediatags/3.9.5/jsmediatags.min.js" defer></script>
</head>
<body>

    {{-- Desktop: "Skip to content", the first stop for Tab (html.dv2 only;
         display:none everywhere else). desktop.js (desktopKeys) moves focus
         to the page's heading (the Search page's field). --}}
    <a href="#music-section" class="dv-skip" id="dvSkip">Skip to content</a>

    {{-- The offers at the top, outside #music-section: its z-index (200)
         would cap theirs, and the desktop side panel (250) covered their
         buttons. Here they sit over the page, its panel, bar and dock, and
         under every sheet (10000). --}}
    {{-- A newer build than this page (script.js, "New versions"). Shown
         only when it can't reload by itself: music on, a sheet open… --}}
    <div class="app-flash app-flash-offer" id="appUpdateOffer" role="status" hidden>
        <span>A new version of the app is ready.</span>
        <span class="app-flash-actions">
            <button type="button" class="app-flash-btn" id="appUpdateNow">Refresh</button>
            <button type="button" class="app-flash-btn app-flash-btn-quiet" id="appUpdateLater">Later</button>
        </span>
    </div>
    @if (!empty($pendingShare))
    {{-- Saved from a share page before signing in: offered, never copied
         without a click. Named by its question (a form landmark, outside
         the main one). --}}
    <form class="app-flash app-flash-offer" id="pendingShareOffer" method="POST" action="{{ route('shared.add', $pendingShare['token']) }}" aria-labelledby="pendingShareText">
        @csrf
        <span id="pendingShareText">Save “{{ $pendingShare['name'] }}” ({{ $pendingShare['count'] }} {{ Str::plural('song', $pendingShare['count']) }}) to your library?</span>
        <span class="app-flash-actions">
            <button type="submit" class="app-flash-btn">Save</button>
            <button type="button" class="app-flash-btn app-flash-btn-quiet" onclick="this.closest('form').remove()">No thanks</button>
        </span>
    </form>
    @endif

    {{-- Desktop sidebar: Home, Search, Your Library, + (html.dv2 only;
         display:none everywhere else). desktop.js (desktopSidebar) fills the
         playlist rows from playlistsMeta and keeps them in step. --}}
    <nav id="dvSide" aria-label="Library and navigation">
        <ul class="dv-side-nav">
            <li>
                <button type="button" class="dv-side-link" id="dvSideHome" aria-current="page" title="Home">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.6v-5.6H9.6V20H5a1 1 0 0 1-1-1z"/></svg>
                    <span class="dv-side-label">Home</span>
                </button>
            </li>
            <li>
                <button type="button" class="dv-side-link" id="dvSideSearch" aria-keyshortcuts="/ Control+K" title="Search (/)">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m20 20-4.4-4.4"/></svg>
                    <span class="dv-side-label">Search</span>
                </button>
            </li>
        </ul>
        <section class="dv-side-lib" aria-labelledby="dvSideLibTitle">
            <div class="dv-side-lib-head">
                <h2 class="dv-side-lib-title" id="dvSideLibTitle">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4v16M9.5 4v16"/><path d="m14 4.6 4.6 15"/></svg>
                    <span class="dv-side-label">Your Library</span>
                </h2>
                <div class="dv-side-add-wrap">
                    <button type="button" class="dv-side-icon-btn" id="dvSideAdd" aria-haspopup="menu" aria-expanded="false" aria-controls="dvSideAddMenu" aria-label="Add to your library" title="Add to your library">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                    </button>
                    <div class="dv-side-menu" id="dvSideAddMenu" role="menu" aria-label="Add to your library" hidden>
                        <button type="button" role="menuitem" data-dv-add="new">New playlist</button>
                        <button type="button" role="menuitem" data-dv-add="bring" aria-haspopup="dialog">Bring your music over</button>
                    </div>
                </div>
            </div>
            <div class="dv-side-chips" role="group" aria-label="Show playlists from">
                <button type="button" class="dv-side-chip" data-dv-source="all" aria-pressed="true">All</button>
                <button type="button" class="dv-side-chip" data-dv-source="user" aria-pressed="false">Local</button>
                <button type="button" class="dv-side-chip" data-dv-source="spotify" aria-pressed="false">Spotify</button>
            </div>
            <ul class="dv-side-list" id="dvSideList" aria-labelledby="dvSideLibTitle"></ul>
            <p class="dv-side-empty" id="dvSideEmpty" hidden>No playlists yet. Use + to make one or bring your music over.</p>
        </section>
        {{-- The deck extras the old crate rail held (pitch stays on the deck) --}}
        <div class="dv-side-foot" role="group" aria-label="Turntable extras">
            <button type="button" class="dv-side-extra" id="dvSideCrackle" aria-pressed="false" title="Vinyl crackle between songs">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/></svg>
                <span class="dv-side-label">Crackle</span>
            </button>
            <button type="button" class="dv-side-extra" id="dvSideGif" aria-haspopup="dialog" title="Make a spinning vinyl GIF">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3a9 9 0 0 1 9 9" stroke-width="2.4"/></svg>
                <span class="dv-side-label">Make GIF</span>
            </button>
        </div>
    </nav>

    <main id="music-section">
        @php
            // The account (the phone Home avatar and You page, the desktop avatar menu)
            // Avatar initial: the display name unless it's a signup
            // placeholder, else the email, else a note.
            $acctName = trim((string) auth()->user()->name);
            if (in_array($acctName, ['New member', 'Spotify listener'], true)) $acctName = '';
            $acctInitial = mb_strtoupper(mb_substr($acctName !== '' ? $acctName : (string) auth()->user()->email, 0, 1));
            if ($acctInitial === '') $acctInitial = '♪';
            // Under the name on the phone You page: the email, the member
            // number, or how a Spotify-only account signs in.
            $acctSub = (string) auth()->user()->email;
            if ($acctSub === '' && auth()->user()->member_number !== null) $acctSub = 'Member ' . auth()->user()->formattedMemberNumber();
            if ($acctSub === '' && auth()->user()->signsInWithSpotify()) $acctSub = 'Signed in with Spotify';
            // A password (or PIN) the user knows: Spotify-only accounts
            // have none, so Settings offers them no password forms.
            $acctHasLogin = auth()->user()->email || auth()->user()->member_number !== null;
            // Spotify is offered only when this server is set up for it.
            $spotifyOn = (bool) config('services.spotify.client_id');
            // And linked to this account (a stored token, never the token
            // itself): the page starts Spotify's player as it loads.
            $spotifyLinked = $spotifyOn && auth()->user()?->hasLinkedSpotify() === true;
            // Or connected, with the server not yet knowing whose Spotify
            // account it is: the page asks Spotify's status as it loads
            // (not while Spotify couldn't say lately)
            $spotifyLinkUnknown = $spotifyOn && ! $spotifyLinked && auth()->user()?->shouldAskSpotifyStatus() === true;
            // Record-cover recognition (the Song Scanner) needs a Gemini key.
            $geminiOn = (bool) config('services.gemini.key');
            // MP3/M4A files from the Cloudflare Worker (Settings → Source). Only
            // whether it's set up reaches the page; its address and token don't.
            $cloudOn = \App\Support\CloudMusic::configured();
            // The desktop avatar's label: the name, else how the account signs in
            $acctDisplay = $acctName !== '' ? $acctName : ($acctSub !== '' ? $acctSub : 'your account');
        @endphp
        {{-- Desktop avatar menu (desktop step 9; html.dv2 only, display:none
             everywhere else): the top right of the page, whatever page shows.
             desktop.js (desktopAccount) opens it; Log out submits the phone
             You page's logout form. --}}
        <div class="dv-acct" id="dvAcct">
            <button type="button" class="dv-acct-btn" id="dvAcctBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="dvAcctMenu" aria-label="Account: {{ $acctDisplay }}" title="{{ $acctDisplay }}">
                <span class="m-avatar" aria-hidden="true">{{ $acctInitial }}</span>
            </button>
            <div class="dv-acct-pop" id="dvAcctPop" hidden>
                <div class="dv-acct-who">
                    <span class="m-avatar" aria-hidden="true">{{ $acctInitial }}</span>
                    <span class="dv-acct-id">
                        <b id="dvAcctName">{{ $acctName !== '' ? $acctName : 'Your account' }}</b>
                        <small id="dvAcctSub"@if ($acctSub === '') hidden @endif>{{ $acctSub }}</small>
                    </span>
                </div>
                <div class="dv-acct-menu" id="dvAcctMenu" role="menu" aria-label="Account">
                    <button type="button" role="menuitem" data-dv-acct="stats" aria-haspopup="dialog">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V13"/><path d="M10 20V6"/><path d="M16 20V10"/><path d="M3 20h18"/></svg>
                        <span>Your listening</span>
                    </button>
                    <button type="button" role="menuitem" data-dv-acct="bring" aria-haspopup="dialog">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>
                        <span>Bring your music over</span>
                    </button>
                    <div class="dv-acct-sep" role="separator"></div>
                    <div class="dv-acct-group" role="group" aria-label="Settings">
                        <div class="dv-acct-label" aria-hidden="true">Settings</div>
                        <button type="button" role="menuitem" data-dv-acct="playback" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                            <span>Playback</span>
                        </button>
                        <button type="button" role="menuitem" data-dv-acct="appearance" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg>
                            <span>Appearance</span>
                        </button>
                        @if ($cloudOn)
                        <button type="button" role="menuitem" data-dv-acct="source" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/></svg>
                            <span>Music source</span>
                        </button>
                        @endif
                        <button type="button" role="menuitem" data-dv-acct="account" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>
                            <span>Account</span>
                        </button>
                    </div>
                    <button type="button" role="menuitem" data-dv-acct="keys" aria-haspopup="dialog" aria-keyshortcuts="Shift+?">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h1M10.5 10h1M14.5 10h1M18 10h-.5M7 14h10"/></svg>
                        <span>Keyboard shortcuts</span>
                    </button>
                    {{-- Only while the browser offers to install (beforeinstallprompt) --}}
                    <button type="button" role="menuitem" data-dv-acct="install" hidden>
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 7.5v6M9.4 11.2 12 13.8l2.6-2.6M8 20.5h8"/></svg>
                        <span>Install the app</span>
                    </button>
                    <div class="dv-acct-sep" role="separator"></div>
                    <button type="button" role="menuitem" data-dv-acct="logout">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15"/></svg>
                        <span>Log out</span>
                    </button>
                </div>
            </div>
        </div>
        <!-- Vinyl Collection Room -->
        @if (session('status'))
        <div class="app-flash" id="appFlash">{{ session('status') }}</div>
        <script>setTimeout(function () { var f = document.getElementById('appFlash'); if (f) f.remove(); }, 4200);</script>
        @endif
        <div class="vinyl-crate-view" id="vinylCrateView">
            <!-- Room background: only its vignette (.room-bg::after) is left -->
            <div class="room-bg"></div>

            <!-- Main Content -->
            <div class="room-content">
                <!-- Left Side - Turntable setup -->
                <div class="room-left">
                    <div class="setup-stand">
                        <div class="mini-turntable" onclick="selectPlaylistFromCrate('{{ $activePlaylistId }}')" title="{{ $activePlaylist['name'] ?? 'Now Playing' }}">
                            <div class="turntable-base">
                                <div class="turntable-platter">
                                    <div class="mini-strobe-dots"></div>
                                    <div class="platter-vinyl" id="platterVinyl">
                                        <div class="platter-label" id="platterLabel" style="--label-color: {!! nt_safe_css_color($activePlaylist['color'] ?? '#d4a574') !!}">
                                            @if (!empty($current['cover']))
                                            <img src="{{ $current['cover'] }}" alt="">
                                            @endif
                                        </div>
                                    </div>
                                </div>
                                <div class="turntable-arm" id="miniTonearm"></div>
                                <div class="mini-tonearm-base"></div>
                                <div class="mini-pitch-slider" onclick="event.stopPropagation()">
                                    <div class="mini-pitch-track" id="miniPitchTrack">
                                        <div class="mini-pitch-thumb" id="miniPitchThumb"></div>
                                        <div class="mini-pitch-detent"></div>
                                    </div>
                                    <div class="mini-pitch-value" id="miniPitchValue">0%</div>
                                </div>
                                <div class="turntable-led" id="turntableLed"></div>
                            </div>
                        </div>
                        <div class="stand-shelf">
                            <div class="amp-unit">
                                <div class="amp-display"><span class="amp-display-text" id="ampDisplayText">{{ implode(' - ', array_filter([$current['artist'] ?? '', $current['title'] ?? ''])) ?: 'No song' }}</span></div>
                                <div class="amp-knobs">
                                    <span onclick="prevSong()" title="Previous"></span><span onclick="toggleMusic()" title="Play/Pause"></span><span onclick="nextSong()" title="Next"></span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="side-table">
                        <div class="loop-btn" id="loopCoaster" data-loop="playlist" onclick="toggleLoopMode()">
                            <div class="loop-btn-icon" id="loopIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M17 2l4 4-4 4"/>
                                    <path d="M3 11v-1a4 4 0 0 1 4-4h14"/>
                                    <path d="M7 22l-4-4 4-4"/>
                                    <path d="M21 13v1a4 4 0 0 1-4 4H3"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="loopLabel">loop all</div>
                        </div>
                        <div class="loop-btn shuffle-btn" id="shuffleBtn" data-shuffle="shuffle" onclick="toggleShuffle()">
                            <div class="loop-btn-icon" id="shuffleIcon">
                                <svg class="loop-svg shuffle-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M16 3h5v5"/>
                                    <path d="M4 20L21 3"/>
                                    <path d="M21 16v5h-5"/>
                                    <path d="M15 15l6 6"/>
                                    <path d="M4 4l5 5"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="shuffleLabel">shuffle on</div>
                        </div>
                        <div class="loop-btn make-gif-btn" id="makeGifBtn" onclick="openVinylGifModal()" title="Make a spinning vinyl GIF">
                            <div class="loop-btn-icon" id="makeGifIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="9"/>
                                    <circle cx="12" cy="12" r="3.5"/>
                                    <circle cx="12" cy="12" r="0.8" fill="currentColor"/>
                                    <path d="M12 3 A9 9 0 0 1 21 12" stroke-width="2.4"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="makeGifLabel">make gif</div>
                        </div>
                        <div class="loop-btn crackle-btn" id="crackleBtn" data-crackle="off" onclick="toggleCrackle()">
                            <div class="loop-btn-icon" id="crackleIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="10"/>
                                    <circle cx="12" cy="12" r="6"/>
                                    <circle cx="12" cy="12" r="2"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="crackleLabel">crackle</div>
                        </div>
                        <div class="loop-btn sleep-btn" id="sleepBtn" data-sleep="off" onclick="toggleSleepMenu(event)" title="Sleep timer">
                            <div class="loop-btn-icon" id="sleepIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="sleepLabel">sleep</div>
                            <div class="sleep-menu" id="sleepMenu" onclick="event.stopPropagation()" hidden>
                                <button type="button" onclick="setSleepTimer(15)">15 min</button>
                                <button type="button" onclick="setSleepTimer(30)">30 min</button>
                                <button type="button" onclick="setSleepTimer(45)">45 min</button>
                                <button type="button" onclick="setSleepTimer(60)">60 min</button>
                                <button type="button" onclick="setSleepTimer('end')">End of track</button>
                                <button type="button" class="sleep-off" onclick="setSleepTimer(0)">Off</button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Center - Records -->
                <div class="room-center" id="roomCenter">
                    {{-- Phone tabs: Home and Library headers over the same crate
                         (shown per tab by the phone CSS; .m-only keeps them off
                         desktop, landscape and the app) --}}
                    <header class="m-tab-head m-only" id="mHomeHead">
                        <h1 class="m-tab-title" id="mGreeting">Hello</h1>
                        {{-- Full screen on a tap, when the You page's "Button on
                             Home" is on (browser tabs only; phone.js shows it) --}}
                        <button type="button" class="m-icon-btn m-fs-btn" id="mFsBtn" aria-label="Full screen" data-keeps-gesture hidden>
                            <svg class="m-fs-enter" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/></svg>
                            <svg class="m-fs-exit" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20"/></svg>
                        </button>
                        <button type="button" class="m-avatar-btn" id="mAvatarBtn" aria-label="You: your listening and settings">
                            <span class="m-avatar" id="mAvatar">{{ $acctInitial }}</span>
                        </button>
                    </header>
                    <header class="m-tab-head m-only" id="mLibraryHead">
                        <h1 class="m-tab-title">Library</h1>
                        <button type="button" class="m-icon-btn" id="mLibraryNew" aria-label="Add to your library" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        </button>
                    </header>
                    <div class="greeting-text">
                        <h1>My Collection</h1>
                        <p>pick something to play</p>
                    </div>

                    @php
                    // ---- Conveyor precompute: gather one render-record per playlist ----
                    // NOTE: keeps $totalTracks / $usedCovers so the <div class="collection-stats">
                    // block that follows (tracks / playlists / vibes) still works unchanged.
                    $totalTracks = 0;
                    $usedCovers = [];
                    $cards = [];
                    foreach ($playlists as $playlistId => $playlist) {
                        $playlistSongs = $playlist['songs'] ?? [];
                        $songCount = count($playlistSongs);
                        $totalTracks += $songCount;
                        $playlistColor = $playlist['color'] ?? '#d4a574';

                        // Find cover for this playlist
                        $coverUrl = '';
                        $coverSong = null;
                        $coverSongIdx = $playlist['coverSongIndex'] ?? null;
                        if ($coverSongIdx !== null && isset($playlistSongs[$coverSongIdx]) && !empty($playlistSongs[$coverSongIdx]['cover'])) {
                            $coverUrl = $playlistSongs[$coverSongIdx]['cover'];
                            $coverSong = $playlistSongs[$coverSongIdx];
                        } else {
                            foreach ($playlistSongs as $song) {
                                $songCover = $song['cover'] ?? '';
                                if ($songCover && !in_array($songCover, $usedCovers)) {
                                    $coverUrl = $songCover;
                                    $coverSong = $song;
                                    $usedCovers[] = $songCover;
                                    break;
                                }
                            }
                            if (!$coverUrl && !empty($playlistSongs[0]['cover'])) {
                                $coverUrl = $playlistSongs[0]['cover'];
                                $coverSong = $playlistSongs[0];
                            }
                        }
                        $cards[] = [
                            'id'        => $playlistId,
                            'playlist'  => $playlist,
                            'songCount' => $songCount,
                            'color'     => $playlistColor,
                            'coverUrl'  => $coverUrl,
                            'firstSong' => $coverSong ?? $playlistSongs[0] ?? null,
                        ];
                    }

                    // Interleave into two rows so they stay balanced even with odd totals.
                    // The creation index rides along so the phone grid can restore
                    // true creation order via CSS order:var(--ord).
                    $row1 = $row2 = [];
                    foreach ($cards as $i => $c) {
                        $c['ord'] = $i;
                        if ($i % 2 === 0) $row1[] = $c;
                        else              $row2[] = $c;
                    }

                    $renderCard = function ($c) use ($activePlaylistId) {
                        $playlistId = $c['id'];
                        $playlist   = $c['playlist'];
                        $songCount  = $c['songCount'];
                        // Validate before it is interpolated raw into style="" attributes below.
                        $color      = nt_safe_css_color($c['color'] ?? '#d4a574');
                        $coverUrl   = $c['coverUrl'];
                        $firstSong  = $c['firstSong'];
                        // Card source for the Local/Spotify filter: an explicit
                        // 'source' field wins; otherwise a playlist is Spotify only
                        // if it has songs and every one carries a spotify_id (which
                        // survives YouTube resolution — that only ADDS youtube_id).
                        $plSongs = $playlist['songs'] ?? [];
                        if (($playlist['source'] ?? '') === 'spotify') {
                            $source = 'spotify';
                        } elseif (!empty($plSongs) && count(array_filter($plSongs, fn($s) => !empty($s['spotify_id']))) === count($plSongs)) {
                            $source = 'spotify';
                        } else {
                            $source = 'user';
                        }

                        $pid        = htmlspecialchars($playlistId);
                        $ord        = (int) ($c['ord'] ?? 0);
                        $nowPlaying = ($playlistId === $activePlaylistId ? ' now-playing' : '') . ($songCount === 0 ? ' is-empty' : '');
                        $plName     = htmlspecialchars($playlist['name']);
                        $countText  = $songCount . ($songCount === 1 ? ' song' : ' songs');
                        $vinylImg   = $coverUrl ? '<img src="' . htmlspecialchars($coverUrl) . '" alt="">' : '';
                        $coverMain  = $coverUrl ? '<img src="' . htmlspecialchars($coverUrl) . '" alt="" class="cover-main">' : '';
                        $preview    = '';
                        if ($firstSong) {
                            $preview = '<span class="preview-track">' . htmlspecialchars(substr($firstSong['title'], 0, 48)) . (strlen($firstSong['title']) > 48 ? '...' : '') . '</span>';
                        }
                        echo <<<HTML
                        <div class="record-card{$nowPlaying}"
                             data-playlist="{$pid}"
                             data-source="{$source}"
                             style="--card-color: {$color}; --ord: {$ord}"
                             onclick="selectPlaylistFromCrate('{$pid}')">
                            <div class="record-card-vinyl">
                                <div class="vinyl-peek">
                                    <div class="vinyl-grooves"></div>
                                    <div class="vinyl-shine"></div>
                                    <div class="vinyl-label">{$vinylImg}</div>
                                    <div class="vinyl-hole"></div>
                                </div>
                            </div>
                            <div class="record-card-cover" role="button" tabindex="0" aria-label="{$plName}, {$countText}">
                                <div class="cover-art" style="background: linear-gradient(135deg, {$color} 0%, {$color}99 100%);">
                                    {$coverMain}
                                    <div class="cover-overlay"></div>
                                    <div class="cover-texture"></div>
                                </div>
                                <div class="cover-badge" style="--pl-color: {$color};">{$songCount}</div>
                                <div class="cover-info">
                                    <div class="cover-title">{$plName}</div>
                                    <div class="cover-preview">{$preview}</div>
                                </div>
                                <div class="cover-glow"></div>
                            </div>
                            <div class="play-hint"><span><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span></div>
                            <button class="playlist-edit-btn" onclick="event.stopPropagation(); showPlaylistEditModal('{$pid}')" title="Edit playlist">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14">
                                    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
                                </svg>
                            </button>
                            <div class="card-reflection"></div>
                            <div class="card-caption m-only">
                                <span class="card-caption-text">
                                    <span class="card-caption-title">{$plName}</span>
                                    <span class="card-caption-meta"><span class="card-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="card-caption-count">{$countText}</span></span>
                                </span>
                                <button type="button" class="card-more" onclick="event.stopPropagation(); showPlaylistEditModal('{$pid}')" aria-label="Edit {$plName}">
                                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
                                </button>
                            </div>
                        </div>
                        HTML;
                    };
                    @endphp
                    <div class="collection-toolbar">
                        <div class="source-filter" id="sourceFilter">
                            <button class="source-filter-btn active" data-source-filter="all"     onclick="setSourceFilter('all')">All</button>
                            <button class="source-filter-btn"        data-source-filter="user"    onclick="setSourceFilter('user')">Local</button>
                            <button class="source-filter-btn"        data-source-filter="spotify" onclick="setSourceFilter('spotify')">Spotify</button>
                        </div>
                        <button class="new-playlist-btn" onclick="showPlaylistCreateModal()" title="New playlist">+ New<span class="new-playlist-word"> playlist</span></button>
                        <button class="new-playlist-btn crate-search-btn" onclick="showSearchModal()" title="Search your whole library"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>Search</button>
                        <button class="new-playlist-btn crate-stats-btn" onclick="showStatsModal()" title="Your listening stats"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><path d="M4 20V13"/><path d="M10 20V6"/><path d="M16 20V10"/><path d="M3 20h18"/></svg>Stats</button>
                        <button class="new-playlist-btn crate-settings-btn" onclick="showSettingsModal()" title="Settings"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><path d="M4 7.5h7M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="14.5" cy="7.5" r="2.2"/><circle cx="8" cy="16.5" r="2.2"/></svg>Settings</button>
                    </div>
                    @if ($totalTracks === 0)
                    {{-- Desktop only (hidden elsewhere by CSS): first-run nudge while the crate has no songs --}}
                    <div class="crate-empty-hint" id="crateEmptyHint">
                        <div class="crate-empty-disc" aria-hidden="true"></div>
                        <div class="crate-empty-copy">
                            <p class="crate-empty-title">Start your collection</p>
                            <p class="crate-empty-text">Where&rsquo;s your music now? Bring it over from Spotify, Apple Music, YouTube or your files, or add songs one by one.</p>
                        </div>
                        <div class="crate-empty-actions">
                            {{-- "Where's your music now?" (script.js showBringMusicModal) --}}
                            <button type="button" class="is-primary" id="crateEmptyBring" onclick="showBringMusicModal()" aria-haspopup="dialog">Bring your music over</button>
                            <button type="button" onclick="showAddSongModal()">Add a song</button>
                        </div>
                    </div>
                    @endif
                    {{-- Recently played songs — a Spotify-style "jump back in"
                         shelf. Filled + shown by updateRecentSongs() from the
                         injected `recentSongs`; stays hidden when empty. --}}
                    <div class="recent-songs hidden" id="recentSongsShelf">
                        <div class="recent-songs-label">Jump back in</div>
                        <div class="recent-songs-track" id="recentSongsTrack"></div>
                    </div>
                    {{-- Phone Home: recently opened playlists, filled by the phone shell --}}
                    <div class="m-recent-playlists m-only" id="mRecentPlaylists"></div>
                    <section class="crate-shelf">
                    <div class="recent-songs-label">Your playlists</div>
                    <div class="records-conveyor" id="recordsConveyor">
                        <div class="conveyor-rows">
                            <div class="conveyor-row" data-row="1">
                                <div class="conveyor-track">
                                    @php foreach ($row1 as $c) $renderCard($c); @endphp
                                    {{-- Marquee loop clones: display:contents on desktop, hidden on phones --}}
                                    <div class="conveyor-dupes" aria-hidden="true">
                                        @php foreach ($row1 as $c) $renderCard($c); @endphp
                                    </div>
                                </div>
                            </div>
                            <div class="conveyor-row" data-row="2">
                                <div class="conveyor-track">
                                    @php foreach ($row2 as $c) $renderCard($c); @endphp
                                    <div class="conveyor-dupes" aria-hidden="true">
                                        @php foreach ($row2 as $c) $renderCard($c); @endphp
                                    </div>
                                </div>
                            </div>
                            {{-- Desktop only (hidden elsewhere by CSS): an empty sleeve at the end of the grid --}}
                            <button type="button" class="crate-new-tile" onclick="showPlaylistCreateModal()">
                                <span class="crate-new-tile-icon" aria-hidden="true">+</span>
                                <span class="crate-new-tile-label">New playlist</span>
                            </button>
                            {{-- Desktop only, next to it: "Where's your music now?" any time --}}
                            <button type="button" class="crate-new-tile crate-bring-tile" id="crateBringTile" onclick="showBringMusicModal()" aria-haspopup="dialog">
                                <span class="crate-new-tile-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                                <span class="crate-new-tile-label">Bring your music over</span>
                            </button>
                        </div>
                    </div>
                    </section>

                    <div class="collection-stats">
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.6"/><circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none"/></svg></span>
                            <span class="stat-num">{{ $totalTracks }}</span>
                            <span class="stat-text">{{ Str::plural('track', $totalTracks) }}</span>
                        </div>
                        <div class="stat-divider"></div>
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="6" width="17" height="13" rx="1.5"/><path d="M7 6v13M12 6v13M17 6v13" opacity="0.65"/></svg></span>
                            <span class="stat-num">{{ count($playlists) }}</span>
                            <span class="stat-text">{{ Str::plural('playlist', count($playlists)) }}</span>
                        </div>
                        <div class="stat-divider"></div>
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 3.5c.7 4.6 2.9 6.8 7.5 7.5-4.6.7-6.8 2.9-7.5 7.5-.7-4.6-2.9-6.8-7.5-7.5 4.6-.7 6.8-2.9 7.5-7.5z"/><path d="M18.5 15.5c.3 1.9 1.2 2.8 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.2 2.7-1.1 3-3z" opacity="0.65"/></svg></span>
                            <span class="stat-num stat-num-infinity">&#8734;</span>
                            <span class="stat-text">vibes</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        {{-- Phone Search tab: a page inside #music-section (under the Now
             Playing sheet, over the crate). Its own field and results, so the
             landscape search modal can't clear them. The desktop redesign
             shows it too, as its Search page (html.dv2.dv-search). --}}
        <section class="m-search-page m-only" id="mSearchPage" aria-label="Search">
            <header class="m-tab-head m-search-head">
                <h1 class="m-tab-title">Search</h1>
            </header>
            <div class="m-search-field" role="search">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m20 20-4.4-4.4"/></svg>
                <input type="search" id="mSearchInput" placeholder="Songs, artists or a link" autocomplete="off" enterkeyhint="search" aria-label="Search your library and YouTube">
                <button type="button" class="m-search-clear" id="mSearchClear" aria-label="Clear search" hidden>
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
                </button>
            </div>
            <div class="m-search-results" id="mSearchResults" tabindex="-1"></div>
            <div class="m-sr-only" id="mSearchStatus" role="status" aria-live="polite"></div>
        </section>

        {{-- Phone You page, opened from the Home avatar: who you are, your
             listening, the doors into Settings, log out. A layer over Home
             (phone.js registers it for back), under the Now Playing sheet. --}}
        <section class="m-you-page m-only" id="mYouPage" aria-labelledby="mAccountName" tabindex="-1">
            <div class="m-you-bar">
                <button type="button" class="m-icon-btn" id="mYouBack" aria-label="Back to Home">
                    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>
                </button>
            </div>
            <header class="m-you-head">
                <span class="m-avatar m-avatar-xl" aria-hidden="true">{{ $acctInitial }}</span>
                <div class="m-you-id">
                    <h1 class="m-you-name"><b id="mAccountName">{{ $acctName !== '' ? $acctName : 'Your account' }}</b></h1>
                    <p class="m-you-sub" id="mYouSub"@if ($acctSub === '') hidden @endif>{{ $acctSub }}</p>
                    <p class="m-you-counts" id="mYouCounts"></p>
                </div>
            </header>
            <section class="m-you-card" aria-labelledby="mYouListenTitle">
                <div class="m-you-card-head">
                    <h2 class="m-you-h2" id="mYouListenTitle">Your listening</h2>
                    <button type="button" class="m-you-link" id="mYouSeeAll" hidden>See all</button>
                </div>
                <div class="m-you-listen" id="mYouListen"></div>
            </section>
            {{-- "Where's your music now?" any time (script.js opens it) --}}
            <h2 class="m-you-group">Your music</h2>
            <div class="m-you-list">
                <button type="button" class="m-you-row" id="mYouBring" aria-haspopup="dialog">
                    <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                    <span class="m-you-text"><b>Bring your music over</b><small>From Spotify, Apple Music, YouTube or files</small></span>
                    <svg class="m-you-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>
                </button>
            </div>
            <h2 class="m-you-group">Settings</h2>
            <div class="m-you-list">
                <button type="button" class="m-you-row" data-m-you="playback">
                    <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg></span>
                    <span class="m-you-text"><b>Playback</b><small>Crossfade, lyrics, record crackle</small></span>
                    <svg class="m-you-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>
                </button>
                <button type="button" class="m-you-row" data-m-you="appearance">
                    <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg></span>
                    <span class="m-you-text"><b>Appearance</b><small>Room colors</small></span>
                    <svg class="m-you-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>
                </button>
                @if ($cloudOn)
                <button type="button" class="m-you-row" data-m-you="source">
                    <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/></svg></span>
                    <span class="m-you-text"><b>Music source</b><small id="mYouSourceSub">Your playlists or Cloudflare</small></span>
                    <svg class="m-you-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>
                </button>
                @endif
                <button type="button" class="m-you-row" data-m-you="account">
                    <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg></span>
                    <span class="m-you-text"><b>Account</b><small>{{ $acctHasLogin ? 'Name and password' : 'Your name' }}{{ $spotifyOn ? ', Spotify' : '' }}</small></span>
                    <svg class="m-you-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>
                </button>
            </div>
            {{-- Only in a browser tab (phone.js shows them): the whole screen,
                 now or by installing the app --}}
            <div class="m-you-device" id="mYouDevice" hidden>
                <h2 class="m-you-group">This phone</h2>
                <div class="m-you-list">
                    <button type="button" class="m-you-row" id="mYouFullscreen" data-keeps-gesture hidden>
                        <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/></svg></span>
                        <span class="m-you-text"><b>Full screen</b><small>Hide the browser bars · back exits</small></span>
                    </button>
                    <button type="button" class="m-you-row m-you-subrow" id="mYouFsAuto" role="switch" aria-checked="false" data-keeps-gesture hidden>
                        <span class="m-you-text"><b>Open in full screen</b><small>Starts with your first tap</small></span>
                        <span class="m-you-switch" aria-hidden="true"></span>
                    </button>
                    <button type="button" class="m-you-row m-you-subrow" id="mYouFsButton" role="switch" aria-checked="false" data-keeps-gesture hidden>
                        <span class="m-you-text"><b>Button on Home</b><small>Full screen next to your avatar</small></span>
                        <span class="m-you-switch" aria-hidden="true"></span>
                    </button>
                    <button type="button" class="m-you-row" id="mYouInstall" hidden>
                        <span class="m-you-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M12 7.5v6.5M9.2 11.4 12 14.2l2.8-2.8"/></svg></span>
                        <span class="m-you-text"><b>Install the app</b><small>Opens without the address bar</small></span>
                    </button>
                </div>
            </div>
            <form method="POST" action="{{ route('logout') }}" class="m-you-logout-form">
                @csrf
                <button type="submit" class="m-you-logout">Log out</button>
            </form>
            {{-- Which version this phone runs, to read out when asked --}}
            <p class="m-you-version" id="mYouVersion">Version {{ \App\Support\AppBuild::label() }}</p>
        </section>

        <!-- Music Player View (hidden initially) -->
        <div class="music-player-view" id="musicPlayerView">
            <!-- Sidebar with song list -->
            <div class="music-sidebar" id="musicSidebar">
            <div class="sidebar-resize-handle" id="sidebarResizeHandle"></div>
            <button class="sidebar-collapse-btn" id="sidebarCollapseBtn" title="Collapse sidebar">&#8249;</button>

            {{-- Phone playlist screen: a compact top bar (portrait web shell only,
                 wired by the phone shell in phone.js). The title slides in once
                 the big one scrolls away; Done ends reorder mode. --}}
            <div class="m-pl-bar m-only" id="mPlBar">
                <button type="button" class="m-icon-btn m-pl-back" id="mPlBack" aria-label="Back">
                    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>
                </button>
                <span class="m-pl-bar-title" id="mPlBarTitle" aria-hidden="true"></span>
                <button type="button" class="m-icon-btn m-pl-find" id="mPlFind" aria-label="Find in this playlist" aria-expanded="false">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m20 20-4.4-4.4"/></svg>
                </button>
                <button type="button" class="m-icon-btn m-pl-more" id="mPlMore" aria-label="Playlist options" aria-haspopup="dialog">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
                </button>
                <button type="button" class="m-pl-done" id="mPlDone">Done</button>
            </div>

            <button class="back-to-crate" id="backToCrate" onclick="showPlaylistPicker()">
                <span class="back-arrow">&#8592;</span>
                <span class="back-text">Crate</span>
            </button>

            <div class="sidebar-header-area">
                {{-- Desktop (html.dv2) playlist page header: cover, name, count
                     (display:none everywhere else; desktop.js desktopPlaylist
                     fills it from #playlistTitle and the list on screen) --}}
                <div class="dv-pl-head" id="dvPlHead">
                    <div class="dv-pl-cover" id="dvPlCover" aria-hidden="true"></div>
                    <div class="dv-pl-info">
                        <p class="dv-pl-kicker">Playlist</p>
                        <h1 class="dv-pl-name" id="dvPlName">{{ $activePlaylist['name'] ?? 'My Records' }}</h1>
                        <p class="dv-pl-meta" id="dvPlMeta"></p>
                    </div>
                </div>
                <div class="sidebar-header-row">
                    <div class="music-sidebar-title" id="playlistTitle">{{ $activePlaylist['name'] ?? 'My Records' }}</div>
                    <button class="add-song-btn queue-btn" onclick="openQueueModal()" title="Up next queue">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/><path d="M21 18h-6"/></svg>
                        <span class="queue-count-badge" id="queueCountBadge" style="display:none">0</span>
                    </button>
                    <button class="add-song-btn settings-gear-btn" onclick="showSettingsModal()" title="Settings &amp; Spotify"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7.5h7M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="14.5" cy="7.5" r="2.2"/><circle cx="8" cy="16.5" r="2.2"/></svg></button>
                        <button class="scan-songs-btn" onclick="showScanModal()" title="Scan for songs">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
                                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                            </svg>
                        </button>
                    <button class="scan-songs-btn offline-toggle-btn" id="offlineBtn" onclick="toggleOfflinePlaylist()" title="Save playlist for offline">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                    </button>
                    <button class="add-song-btn" onclick="showAddSongModal()" title="Add a song">+</button>
                </div>
                <div class="sidebar-track-count">{{ count($songs) }} {{ count($songs) === 1 ? 'song' : 'songs' }}</div>
                {{-- Desktop (html.dv2) only: plays the list on screen; one that's
                     only being shown becomes the playing one (desktop.js) --}}
                <button type="button" class="dv-pl-play" id="dvPlPlay">
                    <svg class="dv-pl-ic-play" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg>
                    <svg class="dv-pl-ic-pause" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg>
                    <span class="dv-pl-play-label">Play</span>
                </button>
                {{-- Desktop (html.dv2) only, beside Play: shuffle (the global
                     mode), the playlist's ⋯ menu, and Done for reorder mode --}}
                <button type="button" class="dv-pl-tool" id="dvPlShuffle" aria-pressed="false" aria-label="Shuffle" title="Shuffle">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h4v4"/><path d="M4 20 20 4"/><path d="M20 16v4h-4"/><path d="m15 15 5 5"/><path d="m4 4 5 5"/></svg>
                    <span class="dv-pl-dot" aria-hidden="true"></span>
                </button>
                <div class="dv-pl-more-wrap" id="dvPlMoreWrap">
                    <button type="button" class="dv-pl-tool" id="dvPlMore" aria-haspopup="menu" aria-expanded="false" aria-controls="dvPlMenu" aria-label="More options for this playlist" title="More options">
                        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
                    </button>
                    <div class="dv-pl-menu" id="dvPlMenu" role="menu" aria-label="Playlist options" hidden>
                        <button type="button" role="menuitem" data-dv-pl="add" aria-haspopup="dialog">Add songs</button>
                        <button type="button" role="menuitem" data-dv-pl="import" aria-haspopup="dialog">Import into this playlist</button>
                        <button type="button" role="menuitem" data-dv-pl="reorder">Reorder songs</button>
                        <button type="button" role="menuitem" data-dv-pl="edit" aria-haspopup="dialog">Edit details</button>
                        <button type="button" role="menuitem" data-dv-pl="share">Share</button>
                        <button type="button" role="menuitem" data-dv-pl="queue" aria-haspopup="dialog">Up next</button>
                        <button type="button" role="menuitem" data-dv-pl="offline">Save for offline</button>
                        <div class="dv-pl-menu-sep" role="separator"></div>
                        <button type="button" role="menuitem" data-dv-pl="delete" class="dv-pl-menu-danger">Delete playlist</button>
                    </div>
                </div>
                <button type="button" class="dv-pl-done" id="dvPlDone" hidden>Done</button>
                {{-- Phone-only hero actions + find-in-playlist (hidden by .m-only off-phone) --}}
                <div class="m-hero-actions m-only">
                    <button type="button" class="m-pl-add" id="mPlAdd">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        Add songs
                    </button>
                    <button type="button" id="mShuffleChip" aria-pressed="false">
                        <svg class="m-shuffle-ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h4v4"/><path d="M4 20 20 4"/><path d="M20 16v4h-4"/><path d="m15 15 5 5"/><path d="m4 4 5 5"/></svg>
                        <span class="m-shuffle-label">Shuffle</span>
                    </button>
                    <button type="button" id="mPlayAll">
                        <span class="m-when-paused"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg><span class="m-play-label">Play</span></span>
                        <span class="m-when-playing"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg><span class="m-play-label">Pause</span></span>
                    </button>
                </div>
                <input class="crate-filter" type="search" id="mFilterInput" placeholder="Find in these songs" autocomplete="off" aria-label="Find in these songs">
                <div class="m-filter-empty m-only" id="mFilterEmpty" role="status"></div>
            </div>
            {{-- Desktop (html.dv2) only: the song table's column labels --}}
            <div class="dv-pl-cols" id="dvPlCols" aria-hidden="true">
                <span class="dv-col-num">#</span>
                <span class="dv-col-title">Title</span>
                <span class="dv-col-album">Album</span>
                <span class="dv-col-dur"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></span>
            </div>
            <ul class="song-list" id="songList">
                @if (count($songs) === 0)
                <li class="song-list-empty">
                    <div class="song-list-empty-icon">&#9834;</div>
                    <div class="song-list-empty-text">This playlist is empty</div>
                    <div class="song-list-empty-sub">Search for songs to add, or bring some over from Spotify or YouTube.</div>
                    <div class="song-list-empty-actions">
                        <button class="song-list-empty-add" onclick="showAddSongModal()">+ Add songs</button>
                        <button class="song-list-empty-import" onclick="showSpotifyImportModal({ into: 'current' })">Import</button>
                    </div>
                </li>
                @endif
                @foreach ($songs as $index => $song)
                <li class="song-list-item {{ $index === $currentIndex ? 'active' : '' }}"
                    data-index="{{ $index }}"
                    data-src="{{ !empty($song['mp3_url']) ? 'mp3' : (!empty($song['youtube_id']) ? 'yt' : 'spotify') }}"
                    onclick="switchSong({{ $index }})">
                    <div class="song-list-vinyl">
                        @if (!empty($song['cover']))
                        <img class="song-list-cover" src="{{ $song['cover'] }}" alt="">
                        @else
                        <div class="song-list-cover song-list-cover-empty">&#9834;</div>
                        @endif
                    </div>
                    <div class="song-list-info">
                        <div class="song-list-title">{{ $song['title'] }}</div>
                        <div class="song-list-artist">{{ $song['artist'] }}</div>
                        <div class="song-list-playing-indicator">
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                    <span class="song-list-num">{{ str_pad($index + 1, 2, '0', STR_PAD_LEFT) }}</span>
                    <div class="song-actions">
                        <button class="song-send-btn" onclick="event.stopPropagation(); showSendMenu(this, {{ $index }})" title="Send to playlist">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="13" height="13">
                                <path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>
                            </svg>
                        </button>
                        <button class="song-delete-btn" onclick="event.stopPropagation(); deleteSong({{ $index }})" title="Remove song">&times;</button>
                    </div>
                </li>
                @endforeach
            </ul>
        </div>

        <!-- Main record player area -->
        <div class="music-main">
            {{-- Phone-only Now Playing header: grab bar, collapse chevron,
                 "PLAYING FROM" context, song-options kebab --}}
            <div id="mNpHeader" class="m-only">
                <button type="button" id="mNpCollapse" aria-label="Close now playing"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/></svg></button>
                <div class="m-np-from">
                    <span class="m-np-from-label">Playing from</span>
                    <span id="mNpFromName"></span>
                </div>
                <button type="button" id="mNpKebab" aria-label="Song options"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></button>
                <div class="m-grab"></div>
            </div>
            {{-- Desktop Now Playing header (html.dv2, the player view's deck
                 mode; display:none everywhere else): back, the page heading --}}
            <div id="dvNpHead">
                <button type="button" class="dv-np-back" id="dvNpBack" aria-label="Back" title="Back (Esc)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg></button>
                <h1 class="dv-np-heading" id="dvNpHeading" tabindex="-1">Now Playing</h1>
            </div>
            <div class="music-main-backdrop" id="musicBackdrop">
                @if (!empty($current['cover']))
                <img src="{{ $current['cover'] }}" alt="" id="backdropImg">
                @else
                <img src="" alt="" id="backdropImg" style="display:none;">
                @endif
            </div>
            <div class="player-eq-visualizer" id="playerEqVis">
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
            <div class="turntable-area">
            <!-- Vinyl Sleeve - Song Info -->
            <div class="vinyl-sleeve" id="vinylSleeve">
                <div class="sleeve-art">
                    {{-- The ♪ is always there: a cover that fails to load falls back to it --}}
                    @if (!empty($current['cover']))
                        <img src="{{ $current['cover'] }}" alt="" id="sleeveArtImg">
                        <div class="sleeve-art-placeholder" id="sleeveArtPlaceholder" style="display:none;">&#9834;</div>
                    @else
                        <img src="" alt="" id="sleeveArtImg" style="display:none;">
                        <div class="sleeve-art-placeholder" id="sleeveArtPlaceholder">&#9834;</div>
                    @endif
                </div>
                <div class="sleeve-lyrics-zone">
                    <div class="sleeve-lyrics" id="sleeveLyrics">
                        <div class="lyrics-placeholder">Play a song to see lyrics</div>
                    </div>
                    <div class="lyrics-controls" id="lyricsControls">
                        <button type="button" class="lyrics-ctrl-btn" id="lyricsOffsetMinus" title="Lyrics show later (fix lyrics that run ahead)">&minus;</button>
                        <button type="button" class="lyrics-ctrl-sync" id="lyricsOffsetValue" title="Sync offset for this song — click to reset">0s</button>
                        <button type="button" class="lyrics-ctrl-btn" id="lyricsOffsetPlus" title="Lyrics show sooner (fix lyrics that lag behind)">+</button>
                        <button type="button" class="lyrics-ctrl-btn lyrics-ctrl-version" id="lyricsVersionBtn" title="Other lyrics" aria-label="Other lyrics"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h8M8 3v2M5.5 5c.8 3.4 3 6 6 7.5M10.5 5c-.8 3.4-3 6-6 7.5"/><path d="m12.5 21 4-10 4 10M14 17.5h5"/></svg></button>
                        <button type="button" class="lyrics-ctrl-btn lyrics-ctrl-toggle" id="lyricsToggleBtn" title="Lyrics on/off"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 17.4V6.2l8-1.7v11.2"/><circle cx="7.2" cy="17.4" r="2.3"/><circle cx="15.2" cy="15.7" r="2.3"/></svg></button>
                        <button type="button" class="lyrics-ctrl-btn m-only" id="mLyricsExpand" aria-label="Expand lyrics"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14.5 6-6 6 6"/></svg></button>
                    </div>
                </div>
                {{-- Phone-only now-playing line (desktop shows this in the control bay) --}}
                <div class="sleeve-mobile-nowplaying" aria-hidden="true">
                    <span class="song-title">{{ $current['title'] ?? 'No song playing' }}</span>
                    <span class="song-artist">{{ $current['artist'] ?? '' }}</span>
                </div>
                <div class="sleeve-progress">
                    <div class="sleeve-progress-times">
                        <span id="sleeveTimeElapsed">0:00</span>
                        <span id="sleeveTimeTotal">0:00</span>
                    </div>
                    <div class="sleeve-progress-bar" id="sleeveProgressBar">
                        <div class="sleeve-progress-fill" id="sleeveProgressFill"></div>
                        <div class="sleeve-progress-knob" id="sleeveProgressKnob"></div>
                    </div>
                </div>
                <div class="sleeve-catalog">
                    <span class="sleeve-side">SIDE A</span>
                    <span class="sleeve-track-num" id="sleeveTrackNum">TRACK {{ str_pad($currentIndex + 1, 2, '0', STR_PAD_LEFT) }}</span>
                </div>
            </div>

            {{-- Phone-only flat transport + volume for the Now Playing sheet
                 (the desktop control bay is mouse-sized and hidden on phones) --}}
            <div id="mTransport" class="m-only">
                <button type="button" id="mShuffleBtn" aria-pressed="false" aria-label="Shuffle">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22">
                        <path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>
                    </svg>
                </button>
                <button type="button" id="mPrevBtn" aria-label="Previous">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><rect x="5" y="5.4" width="2.4" height="13.2" rx="1.1"/><path d="M18.6 6.3a1.1 1.1 0 0 0-1.7-.93l-8 5.7a1.1 1.1 0 0 0 0 1.86l8 5.7a1.1 1.1 0 0 0 1.7-.93z"/></svg>
                </button>
                <button type="button" id="mPlayBtn" aria-label="Play or pause">
                    <span class="m-ic-play"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span><span class="m-ic-pause"><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg></span>
                </button>
                <button type="button" id="mNextBtn" aria-label="Next">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg>
                </button>
                <button type="button" id="mLoopBtn" data-mode="playlist" aria-pressed="true" aria-label="Loop mode">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22">
                        <path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>
                    </svg>
                    <span class="m-loop-one">1</span>
                </button>
            </div>
            {{-- Phone Now Playing: like, sleep timer, the queue, and the volume
                 slider on demand (portrait web shell; wired in phone.js) --}}
            <div id="mNpTools" class="m-only" role="group" aria-label="More for this song">
                <button type="button" id="mNpLike" aria-pressed="false" aria-label="Add to Favorites">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.07a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.8-8.85a5.5 5.5 0 0 0 0-7.78z"/></svg>
                </button>
                <button type="button" id="mNpSleep" aria-haspopup="dialog" aria-label="Sleep timer">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/></svg>
                    <span class="m-np-tool-label" id="mNpSleepLabel"></span>
                </button>
                <button type="button" id="mNpQueue" aria-label="Up next">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/></svg>
                    <span class="m-np-tool-badge" id="mNpQueueCount" hidden>0</span>
                </button>
                <button type="button" id="mNpVolume" aria-expanded="false" aria-controls="mVolume" aria-label="Volume">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>
                </button>
            </div>
            <div id="mVolume" class="m-only">
                <input type="range" id="mVolumeRange" min="0" max="100" value="100" aria-label="Volume">
            </div>

            <div class="record-player">
                <div class="record-player-body">
                    <div class="record-player-platter">
                        <div class="record" id="vinyl">
                            <div class="record-label">
                                @if (!empty($current['cover']))
                                    <img src="{{ $current['cover'] }}" alt="">
                                @else
                                    <div class="record-label-placeholder">&#9834;</div>
                                @endif
                            </div>
                            <div class="record-hole"></div>
                        </div>
                    </div>
                    <div class="tonearm" id="tonearm"></div>
                    <div class="tonearm-base"></div>
                    <div class="tonearm-rest" onclick="restartSong()" title="Restart song"></div>
                    <div class="tonearm-counterweight"></div>
                    <div class="record-player-right">
                        <div class="rp-song-info song-info">
                            <div class="sleeve-now-playing">NOW PLAYING</div>
                            <div class="song-title">{{ $current['title'] ?? 'No song playing' }}</div>
                            <div class="song-artist">{{ $current['artist'] ?? '' }}</div>
                            <div class="song-album">{{ $current['album'] ?? '' }}</div>
                        </div>
                        <div class="record-player-controls">
                            <button class="rp-btn" onclick="prevSong()" title="Previous"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="5" y="5.4" width="2.4" height="13.2" rx="1.1"/><path d="M18.6 6.3a1.1 1.1 0 0 0-1.7-.93l-8 5.7a1.1 1.1 0 0 0 0 1.86l8 5.7a1.1 1.1 0 0 0 1.7-.93z"/></svg></button>
                            <button class="rp-btn rp-play" id="playBtn" onclick="toggleMusic()" aria-label="Play/Pause"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></button>
                            <button class="rp-btn" onclick="nextSong()" title="Next"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg></button>
                        </div>
                        <div class="pitch-slider" id="pitchSlider">
                            <div class="pitch-track" id="pitchTrack">
                                <div class="pitch-thumb" id="pitchThumb"></div>
                                <div class="pitch-detent"></div>
                            </div>
                            <div class="pitch-value" id="pitchValue">0%</div>
                            <div class="pitch-label">PITCH</div>
                        </div>
                        {{-- Desktop Now Playing: the turntable extras beside pitch
                             (html.dv2 only; the ⋯ menu is #dvNpMenu, in #dvBar) --}}
                        <div class="dv-np-extras" id="dvNpExtras" role="group" aria-label="Turntable extras">
                            <button type="button" class="dv-np-x" id="dvNpCrackle" aria-pressed="false" title="Vinyl crackle between songs">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/></svg>
                                <span>Crackle</span>
                            </button>
                            <button type="button" class="dv-np-x dv-np-more" id="dvNpMore" aria-haspopup="menu" aria-expanded="false" aria-controls="dvNpMenu" aria-label="More" title="More">
                                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
                            </button>
                        </div>
                        <div class="record-player-volume">
                            <div class="volume-knob-wrapper" id="volumeKnobWrapper" title="Drag to adjust volume">
                                <div class="volume-knob" id="volumeKnob">
                                    <div class="knob-indicator"></div>
                                </div>
                                <div class="knob-ring"></div>
                            </div>
                            <span class="volume-label" id="volumeLabel">100</span>
                        </div>
                    </div>
                    <input type="range" class="volume-slider" id="volumeSlider" min="0" max="100" value="100" style="display:none;">
                    <div class="record-player-led" id="bigPlayerLed"></div>
                </div>
            </div>

            {{-- Desktop Now Playing: the song under the turntable (html.dv2
                 only). The .song-* spans ride setNowPlayingText's fan-out. --}}
            <div id="dvNpInfo">
                <h2 class="dv-np-song"><span class="song-title">{{ $current['title'] ?? '' }}</span></h2>
                <p class="dv-np-by"><span class="song-artist">{{ $current['artist'] ?? '' }}</span><span class="song-album">{{ $current['album'] ?? '' }}</span></p>
                <p class="dv-np-from">Playing from <span id="dvNpFromName"></span></p>
            </div>

            </div><!-- End turntable-area -->

            <!-- Hidden YouTube Player -->
            <div class="youtube-player-container" id="youtubeContainer">
                <div id="youtubePlayer"></div>
            </div>
        </div>
        </div><!-- End music-player-view -->
    </main>

    {{-- Desktop side panel (desktop step 8): Up next and Lyrics on the right
         of the page, above the bar (html.dv2 only; display:none everywhere
         else). After the page and before the bar in the markup, so Tab goes
         sidebar, page, side panel, bar (desktop step 10). The bar's queue and lyrics buttons open it on their tab.
         desktop.js (desktopPanel) moves #queueBody in here on the desktop
         and the sleeve's lyrics (.sleeve-lyrics-zone) while the Lyrics tab
         shows and Now Playing doesn't. --}}
    <aside id="dvPanel" aria-label="Up next and lyrics" data-tab="queue">
        <div class="dv-panel-box">
            <div class="dv-panel-head">
                <div class="dv-panel-tabs" role="tablist" aria-label="Side panel">
                    <button type="button" role="tab" class="dv-panel-tab" id="dvPanelTabQueue" aria-controls="dvPanelQueue" aria-selected="true">Up next</button>
                    <button type="button" role="tab" class="dv-panel-tab" id="dvPanelTabLyrics" aria-controls="dvPanelLyrics" aria-selected="false" tabindex="-1">Lyrics</button>
                </div>
                <button type="button" class="dv-panel-close" id="dvPanelClose" aria-label="Close side panel" title="Close">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
                </button>
            </div>
            <div class="dv-panel-body" id="dvPanelQueue" role="tabpanel" aria-labelledby="dvPanelTabQueue" tabindex="-1"></div>
            <div class="dv-panel-body" id="dvPanelLyrics" role="tabpanel" aria-labelledby="dvPanelTabLyrics" tabindex="-1" hidden>
                <p class="dv-panel-note" id="dvPanelLyricsNote" hidden>The lyrics are on the Now Playing page.</p>
            </div>
        </div>
    </aside>

    <!-- Mobile dock: persistent bottom transport (phones only; .m-only is
         display:none outside the mobile media query). The .song-title /
         .song-artist spans ride setNowPlayingText's querySelectorAll fan-out,
         so every track change updates the dock with no extra wiring. -->
    <div role="region" aria-label="Player">
        <div id="mDock" class="m-only" role="toolbar" aria-label="Playback">
            <div id="mDockProgress"></div>
            <button type="button" id="mDockInfo">
                <span id="mDockArtWrap">
                    @if (!empty($current['cover']))
                    <img id="mDockArt" src="{{ $current['cover'] }}" alt="">
                    @else
                    <img id="mDockArt" src="" alt="" style="display:none;">
                    @endif
                    <span class="m-dock-hole"></span>
                </span>
                <span class="m-dock-meta">
                    <span class="song-title">{{ $current['title'] ?? 'Nothing playing' }}</span>
                    <span class="song-artist">{{ $current['artist'] ?? '' }}</span>
                </span>
            </button>
            <button type="button" id="mDockPlay" aria-label="Play or pause">
                <span class="m-ic-play"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span><span class="m-ic-pause"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg></span>
            </button>
            <button type="button" id="mDockNext" aria-label="Next">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg>
            </button>
        </div>
    </div>

    {{-- Desktop player bar: wider than 600px, outside the phone shells and
         the app (html.dv2; display:none everywhere else). Hidden like the
         phone dock while nothing is loaded (html.dv2-bar, phone.js). The
         .song-title / .song-artist spans ride setNowPlayingText's fan-out. --}}
    <div id="dvBar" role="region" aria-label="Player">
        <div class="dv-bar-now">
            {{-- The cover and the title open Now Playing (desktop step 6); the
                 button is named by its text: "Open Now Playing: <title> <artist>" --}}
            <button type="button" class="dv-bar-open" id="dvBarOpen" title="Open Now Playing">
            <span class="dv-vh">Open Now Playing: </span>
            <span class="dv-bar-disc" aria-hidden="true">
                @if (!empty($current['cover']))
                <img id="dvBarArt" src="{{ $current['cover'] }}" alt="">
                @else
                <img id="dvBarArt" src="" alt="" style="display:none;">
                @endif
                <span class="dv-bar-hole"></span>
            </span>
            <span class="dv-bar-meta">
                <span class="song-title">{{ $current['title'] ?? 'Nothing playing' }}</span>
                <span class="song-artist">{{ $current['artist'] ?? '' }}</span>
            </span>
            </button>
            <button type="button" class="dv-bar-btn dv-bar-like" id="dvBarLike" aria-pressed="false" aria-keyshortcuts="L" aria-label="Favorite">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.07a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.8-8.85a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
        </div>
        <div class="dv-bar-center">
            <div class="dv-bar-transport" role="toolbar" aria-label="Playback">
                <button type="button" class="dv-bar-btn dv-bar-mode" id="dvBarShuffle" data-mode="off" aria-pressed="false" aria-keyshortcuts="S" aria-label="Shuffle">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>
                    <span class="dv-bar-dot" aria-hidden="true"></span>
                </button>
                <button type="button" class="dv-bar-btn" id="dvBarPrev" aria-keyshortcuts="Control+ArrowLeft Meta+ArrowLeft" aria-label="Previous">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="5" y="5.4" width="2.4" height="13.2" rx="1.1"/><path d="M18.6 6.3a1.1 1.1 0 0 0-1.7-.93l-8 5.7a1.1 1.1 0 0 0 0 1.86l8 5.7a1.1 1.1 0 0 0 1.7-.93z"/></svg>
                </button>
                <button type="button" class="dv-bar-play" id="dvBarPlay" aria-keyshortcuts="Space" aria-label="Play">
                    <span class="dv-ic-play"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span><span class="dv-ic-pause"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg></span>
                </button>
                <button type="button" class="dv-bar-btn" id="dvBarNext" aria-keyshortcuts="Control+ArrowRight Meta+ArrowRight" aria-label="Next">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg>
                </button>
                <button type="button" class="dv-bar-btn dv-bar-mode" id="dvBarLoop" data-mode="off" aria-pressed="false" aria-keyshortcuts="R" aria-label="Repeat">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>
                    <span class="dv-bar-loop-one" aria-hidden="true">1</span>
                    <span class="dv-bar-dot" aria-hidden="true"></span>
                </button>
            </div>
            <div class="dv-bar-seek">
                <span class="dv-bar-time" id="dvBarElapsed">0:00</span>
                <div class="dv-bar-track" id="dvBarSeek" role="slider" tabindex="0" aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight" aria-label="Seek" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="0:00 of 0:00">
                    <div class="dv-bar-rail"><div class="dv-bar-fill" id="dvBarFill"></div></div>
                    <div class="dv-bar-knob" id="dvBarKnob"></div>
                </div>
                <span class="dv-bar-time" id="dvBarTotal">0:00</span>
            </div>
        </div>
        <div class="dv-bar-extras" role="group" aria-label="More controls">
            <button type="button" class="dv-bar-btn" id="dvBarLyrics" aria-pressed="false" aria-keyshortcuts="Y" aria-label="Lyrics">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 17.4V6.2l8-1.7v11.2"/><circle cx="7.2" cy="17.4" r="2.3"/><circle cx="15.2" cy="15.7" r="2.3"/></svg>
            </button>
            <button type="button" class="dv-bar-btn" id="dvBarQueue" aria-pressed="false" aria-keyshortcuts="Q" aria-controls="dvPanel" aria-label="Up next">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/></svg>
                <span class="dv-bar-badge" id="dvBarQueueCount" hidden>0</span>
            </button>
            <div class="dv-bar-sleep-wrap">
                <button type="button" class="dv-bar-btn" id="dvBarSleep" aria-haspopup="menu" aria-expanded="false" aria-controls="dvBarSleepMenu" aria-label="Sleep timer">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/></svg>
                    <span class="dv-bar-sleep-label" id="dvBarSleepLabel"></span>
                </button>
                <div class="dv-bar-menu" id="dvBarSleepMenu" role="menu" aria-label="Sleep timer" hidden>
                    <button type="button" role="menuitem" data-dv-sleep="15">15 minutes</button>
                    <button type="button" role="menuitem" data-dv-sleep="30">30 minutes</button>
                    <button type="button" role="menuitem" data-dv-sleep="45">45 minutes</button>
                    <button type="button" role="menuitem" data-dv-sleep="60">1 hour</button>
                    <button type="button" role="menuitem" data-dv-sleep="end">End of this song</button>
                    <button type="button" role="menuitem" data-dv-sleep="0" class="dv-bar-menu-off" id="dvBarSleepOff" hidden>Turn off</button>
                </div>
            </div>
            <div class="dv-bar-volume">
                <button type="button" class="dv-bar-btn" id="dvBarMute" aria-pressed="false" aria-keyshortcuts="M" aria-label="Mute">
                    <svg class="dv-ic-vol" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>
                    <svg class="dv-ic-muted" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/></svg>
                </button>
                <input type="range" class="dv-bar-range" id="dvBarVolume" aria-keyshortcuts="Control+ArrowUp Control+ArrowDown" min="0" max="100" step="1" value="100" aria-label="Volume" aria-valuetext="100%">
            </div>
            <button type="button" class="dv-bar-btn" id="dvBarDeck" aria-pressed="false" aria-keyshortcuts="N" aria-label="Turntable">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><circle cx="10.5" cy="12" r="5"/><circle cx="10.5" cy="12" r="1.2" fill="currentColor"/><path d="M18.5 7v6.5l-2.5 2"/></svg>
            </button>
        </div>
        {{-- Now Playing's ⋯ menu (desktop step 6): a fixed popover kept in
             the Player region, so the turntable's clipped, scaled body can't
             cut it off (desktop.js places it under the deck's ⋯) --}}
        <div class="dv-np-menu" id="dvNpMenu" role="menu" aria-label="More for this song" hidden>
            <button type="button" role="menuitem" data-dv-np="gif">Make a GIF</button>
            <button type="button" role="menuitem" data-dv-np="show">Show in playlist</button>
            <button type="button" role="menuitem" data-dv-np="next">Play next</button>
            <button type="button" role="menuitem" data-dv-np="queue">Add to queue</button>
        </div>
    </div>
    {{-- Show the bar from the first paint when the playing list has songs
         (phone.js's dvSyncBarVisibility owns it from then on), and the side
         panel when it was left open on this device (desktopPanel) --}}
    <script>
        (function () {
            var root = document.documentElement;
            if (root.classList.contains('dv2') && {{ count($songs) > 0 ? 'true' : 'false' }}) root.classList.add('dv2-bar');
            try {
                var tab = localStorage.getItem('dvPanel');
                if (root.classList.contains('dv2') && (tab === 'queue' || tab === 'lyrics')) root.classList.add('dv-panel');
            } catch (e) {}
        })();
    </script>

    <!-- iPhone Safari paints the strips behind the clock and under its
         toolbar from fixed bars on the page's edges: these give it each
         screen's colour (styles.css, IPHONE; hidden everywhere else) -->
    <div class="m-edge" id="mEdgeTop" aria-hidden="true"></div>
    <div class="m-edge" id="mEdgeBottom" aria-hidden="true"></div>

    <!-- Phone tab bar (portrait phones; wired in phone.js's phone shell,
         hidden in the app and during Now Playing / typing) -->
    <nav id="mTabs" class="m-only" aria-label="Main">
        <button type="button" class="m-tab" data-tab="home">
            <span class="m-tab-ic"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path class="m-tab-fill" d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.6v-5.6H9.6V20H5a1 1 0 0 1-1-1z"/></svg></span>
            <span class="m-tab-label">Home</span>
        </button>
        <button type="button" class="m-tab" data-tab="search">
            <span class="m-tab-ic"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m20 20-4.4-4.4"/></svg></span>
            <span class="m-tab-label">Search</span>
        </button>
        <button type="button" class="m-tab" data-tab="library">
            <span class="m-tab-ic"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><circle cx="14.6" cy="12" r="7.4"/><circle cx="14.6" cy="12" r="2.5"/><rect class="m-tab-sleeve" x="2.6" y="4.6" width="9.4" height="14.8" rx="1.8"/></svg></span>
            <span class="m-tab-label">Library</span>
        </button>
    </nav>

    {{-- The windows (sheets and dialogs), hidden until something opens them:
         one file each in windows/, the phone's small sheets together. They
         open over the page and over one another in this order. --}}
    @include('music.windows.setup')
    @include('music.windows.add-song')
    @include('music.windows.edit-playlist')
    @includeWhen(session('member_card'), 'music.windows.member-welcome')
    @include('music.windows.scan')
    @include('music.windows.phone-sheets')
    @include('music.windows.bring-music')
    @include('music.windows.search')
    @include('music.windows.keys')
    @include('music.windows.queue')
    @include('music.windows.stats')
    @include('music.windows.settings')
    @include('music.windows.import')
    @include('music.windows.gif-maker')
    <!-- PHP-injected data for JavaScript -->
    @php
        $meta = [];
        foreach ($playlists as $id => $pl) {
            $covers = [];
            $seenCovers = [];
            foreach (($pl['songs'] ?? []) as $idx => $s) {
                $c = $s['cover'] ?? '';
                if ($c && !in_array($c, $seenCovers)) {
                    $seenCovers[] = $c;
                    $covers[] = ['index' => $idx, 'url' => $c, 'title' => $s['title'] ?? '',
                        'key' => \App\Models\Song::keyFor($s['youtube_id'] ?? '', $s['spotify_id'] ?? '', $s['mp3_url'] ?? '', $s['title'] ?? '', $s['artist'] ?? '')];
                }
            }
            $meta[$id] = ['name' => $pl['name'] ?? $id, 'color' => nt_safe_css_color($pl['color'] ?? '#d4a574'), 'songCount' => count($pl['songs'] ?? []), 'coverSongIndex' => $pl['coverSongIndex'] ?? null, 'covers' => $covers];
        }
    @endphp
    <script>
        let activePlaylistId = '{{ $activePlaylistId }}';
        let songsData = @json($songs);
        let currentSongIndex = {{ (int) $currentIndex }};
        let playlistsMeta = @json((object) $meta);
        // Spotify import needs this server's Spotify app (Settings, the import
        // sheet and the Search tab's link rows follow it)
        const spotifyOn = @json($spotifyOn);
        // Spotify linked to this account: its Spotify tracks play through
        // Spotify's player if the account is Premium (spotify-playback.js)
        const spotifyLinked = @json($spotifyLinked);
        // Spotify connected, but the server doesn't yet know whose Spotify
        // account it is (a link from before it kept that): the page asks
        // Spotify's status as it loads, which may make it a link
        const spotifyLinkUnknown = @json($spotifyLinkUnknown);
        let recentlyPlayed = @json($recentlyPlayed);
        let recentSongs = @json($recentSongs);
        let favoriteKeys = new Set(@json($favoriteKeys));
        let shareTokens = @json((object) $shareTokens);
        // The Cloudflare source is set up. Nothing more: the page reaches the
        // Worker only through /cloud-music/*, which adds its token on the server.
        const CLOUD_MUSIC = @json($cloudOn);
    </script>
    <!-- gif.js encoder for the Vinyl GIF Maker (client-side GIF encoding + worker) -->
    <script src="{{ asset('vendor/gif.js/gif.js') }}?v={{ filemtime(public_path('vendor/gif.js/gif.js')) }}" defer></script>
    <script src="{{ asset('js/player-debug.js') }}?v={{ filemtime(public_path('js/player-debug.js')) }}"></script>
    {{-- The app's script (script.js and the files split out of it): one
         file, of one build, made of App\Support\AppBuild::SCRIPT --}}
    <script src="{{ asset('js/script.js') }}?v={{ \App\Support\AppBuild::id() }}"></script>
    @if ($cloudOn)
    <script src="{{ asset('js/cloud-music.js') }}?v={{ filemtime(public_path('js/cloud-music.js')) }}"></script>
    @endif
    <!-- Spotify Web Playback SDK (Premium streaming). After the app's script, so
         window.onSpotifyWebPlaybackSDKReady is defined before the SDK fires it;
         async, so waiting for it doesn't hold up the page (and YouTube's
         player, which starts loading once the page is parsed). Blocked or
         offline, Spotify tracks stop waiting for it (spotifySdkMissing). -->
    <script src="https://sdk.scdn.co/spotify-player.js" async onerror="if (typeof spotifySdkMissing === 'function') spotifySdkMissing()"></script>
</body>
</html>
