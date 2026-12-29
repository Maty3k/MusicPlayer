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

    {{-- The page's parts, one file each in page/, in the order Tab goes
         through them. What they share is worked out here (the account, which
         services are on) or comes from PlayerController; a variable one of
         them sets stays inside it. --}}
    @include('music.page.desktop-sidebar')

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

        @include('music.page.desktop-account')
        @if (session('status'))
        <div class="app-flash" id="appFlash">{{ session('status') }}</div>
        <script>setTimeout(function () { var f = document.getElementById('appFlash'); if (f) f.remove(); }, 4200);</script>
        @endif
        @include('music.page.home')

        @include('music.page.search')

        @include('music.page.you')

        <!-- Music Player View (hidden initially) -->
        <div class="music-player-view" id="musicPlayerView">
            @include('music.page.song-list')
            @include('music.page.now-playing')
        </div><!-- End music-player-view -->
    </main>

    @include('music.page.desktop-panel')

    @include('music.page.phone-dock')

    @include('music.page.desktop-bar')

    <!-- iPhone Safari paints the strips behind the clock and under its
         toolbar from fixed bars on the page's edges: these give it each
         screen's colour (styles.css, IPHONE; hidden everywhere else) -->
    <div class="m-edge" id="mEdgeTop" aria-hidden="true"></div>
    <div class="m-edge" id="mEdgeBottom" aria-hidden="true"></div>

    @include('music.page.phone-tabs')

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
