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
