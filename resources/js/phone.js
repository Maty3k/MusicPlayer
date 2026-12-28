// ============================================================
// PHONE SHELL (mobileV2) — the phone browser's layout around the player: the
// dock, the tabs, the sheets, the full-screen lyrics, the gestures, and what
// the phone's back button closes.
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) after script.js, last: it
// runs as the page loads and uses script.js's let and const then, so
// script.js has to have run. (The other pieces go before script.js.)
// The other files reach what is in here through window (mOpenNowPlaying,
// mToast, mRetryView…), or are handed it (desktopLayout).
//
// Everything here is inert unless the viewport is a phone and we're not in
// the ReactNative WebView or ?app mode, but for what both layouts share: which
// one a window gets (html.dv2), and the call that sets up the desktop's
// (desktopLayout, in desktop.js).
// ============================================================
(function mobileV2() {
    const isAppShell = !!window.ReactNativeWebView
        || new URLSearchParams(window.location.search).has('app');

    // These two are referenced from HTML the SHEET BRANCH of showSendMenu
    // emits, and that branch also serves the RN app shell — so they must
    // exist even when the rest of mobileV2 stands down.
    window.mToast = function (text) {
        document.querySelectorAll('.m-toast').forEach((t) => t.remove());
        const toast = document.createElement('div');
        toast.className = 'm-toast';
        toast.setAttribute('role', 'status');
        toast.textContent = text;
        document.body.appendChild(toast);
        // Long enough to read: 2s, plus a little per character, up to 6s.
        setTimeout(() => toast.remove(), Math.min(6000, 2000 + String(text).length * 40));
    };

    // Two-tap inline delete confirm: first tap arms the row for 3s
    window.mArmDelete = function (row, songIndex, ctx) {
        if (row.classList.contains('m-confirm-armed')) {
            // The song the menu was opened for, before closing it
            const key = activeSendMenu ? activeSendMenu.dataset.songKey : undefined;
            closeSendMenu();
            if (songOpInFlight || reordersPending > 0) {
                mToast('Still saving your last change…');
                return;
            }
            deleteSong(songIndex, { skipConfirm: true, ctx, key });
            if (window.mToast) mToast('Removed');
            return;
        }
        row.classList.add('m-confirm-armed');
        const nameEl = row.querySelector('.send-menu-name');
        if (nameEl) {
            row.dataset.origLabel = nameEl.textContent;
            nameEl.textContent = 'Tap again to remove';
        }
        setTimeout(() => {
            if (row.isConnected && row.classList.contains('m-confirm-armed')) {
                row.classList.remove('m-confirm-armed');
                const n = row.querySelector('.send-menu-name');
                if (n && row.dataset.origLabel) n.textContent = row.dataset.origLabel;
            }
        }, 3000);
    };

    // One frame without transitions when the 600px breakpoint flips (see
    // .m-mq-flip in styles.css): the playlist fade and the Now Playing slide
    // would otherwise play across a rotation. Registered before the app-shell
    // gate: the phone CSS applies inside the app's WebView too.
    window.matchMedia('(max-width: 600px)').addEventListener('change', () => {
        const root = document.documentElement;
        root.classList.add('m-mq-flip');
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('m-mq-flip')));
    });

    if (isAppShell) return;

    const mq = window.matchMedia('(max-width: 600px)');
    const onPhone = () => mq.matches;
    // Back-button layers (playlist screen, modals) serve both phone shells:
    // portrait, and short landscape phones (same query as the CSS dock).
    // Now Playing, lyrics and the song sheet stay portrait-only (onPhone).
    const shellMq = window.matchMedia('(max-width: 600px), (min-width: 601px) and (max-height: 500px) and (pointer: coarse)');
    const inShell = () => shellMq.matches;
    // The shell and the desktop each show a playlist without playing it, in
    // their own way (the shell keeps a history layer for it, the desktop
    // doesn't): crossing between them (an unfold, a split-screen resize)
    // puts the playing list back on screen.
    shellMq.addEventListener('change', () => collapseView());

    // ---- Desktop redesign scope (html.dv2): outside both phone shells (and
    // never in the app: this is past the app-shell gate). The head script sets
    // it before first paint; this keeps it in step across resizes, rotations,
    // unfolds and split-screen. All desktop-redesign CSS hangs off it.
    const syncDv2 = () => {
        document.documentElement.classList.toggle('dv2', !shellMq.matches);
        if (shellMq.matches) dvLeaveDeck();
        dvSyncBarVisibility();
    };
    shellMq.addEventListener('change', syncDv2);
    syncDv2();

    const dock = document.getElementById('mDock');
    if (!dock) return;
    const dockInfo = document.getElementById('mDockInfo');
    const dockArt = document.getElementById('mDockArt');
    const dockPlay = document.getElementById('mDockPlay');
    const dockNext = document.getElementById('mDockNext');

    // ---- Play state: #vinyl.playing is the single source of truth toggled
    // by onPlayerStateChange for all three engines — mirror it on <body>.
    const vinyl = document.getElementById('vinyl');
    if (vinyl) {
        const syncPlaying = () => {
            document.body.classList.toggle('m-playing', vinyl.classList.contains('playing'));
            // Dock visibility depends on play state (empty-playlist case)
            if (typeof updateDockVisibility === 'function') updateDockVisibility();
        };
        new MutationObserver(syncPlaying)
            .observe(vinyl, { attributes: true, attributeFilter: ['class'] });
        // Deferred: updateDockVisibility's lexical bindings (keyboardOpen)
        // are declared further down the IIFE — calling synchronously here
        // would hit the temporal dead zone.
        setTimeout(syncPlaying, 0);
    }

    // ---- Dock art mirrors the sleeve art (updated on every track change)
    const sleeveArt = document.getElementById('sleeveArtImg');
    if (sleeveArt && dockArt) {
        const syncArt = () => {
            dockArt.src = sleeveArt.src || '';
            dockArt.style.display = sleeveArt.style.display === 'none' || !sleeveArt.src
                ? 'none' : '';
        };
        new MutationObserver(syncArt)
            .observe(sleeveArt, { attributes: true, attributeFilter: ['src', 'style'] });
    }

    // ---- Dock visibility: hidden when the playlist is empty or while the
    // software keyboard is up (a text field has focus). The tab bar follows
    // the keyboard through body.m-kb.
    let keyboardOpen = false;
    const TYPING_FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), select, textarea';
    // A mouse-driven narrow window has no on-screen keyboard to make room for.
    const softKeyboard = window.matchMedia('(pointer: coarse)');
    const typingInField = (el) => softKeyboard.matches && !!(el && el.matches && el.matches(TYPING_FIELD));
    function updateDockVisibility() {
        // An empty playlist hides the dock — unless audio is still playing
        // (switching into an empty playlist doesn't stop the old track, and
        // the dock would be the only reachable transport).
        const empty = (typeof songsData === 'undefined' || songsData.length === 0)
            && !document.body.classList.contains('m-playing')
            // A paused Cloudflare song: the dock is the way back to it
            && !(window.cloudMusic && cloudMusic.isPlaying());
        dock.classList.toggle('m-dock-hidden', empty || keyboardOpen);
        document.body.classList.toggle('m-kb', keyboardOpen);
        dvSyncBarVisibility();
    }
    // The desktop player bar follows the dock's rule (no keyboard case: a
    // desktop has none to make room for). html.dv2-bar shows it and pads
    // the page above it. Hoisted and DOM-only: syncDv2 calls it early.
    // The desktop player view's deck mode (#musicPlayerView.dv-deck, desktop
    // step 5; the Now Playing page since step 6): the turntable shows instead
    // of the playlist page. The bar's cover/title, turntable and lyrics
    // buttons start it; opening a playlist (or the playlist screen), Home,
    // "Show in playlist" and leaving the desktop layout end it.
    // Hoisted and DOM-only, like the next one.
    function dvLeaveDeck() {
        const v = document.getElementById('musicPlayerView');
        if (v && v.classList.contains('dv-deck')) v.classList.remove('dv-deck');
    }
    function dvSyncBarVisibility() {
        const root = document.documentElement;
        // A preview or a queued song (the radio path) counts too: paused
        // while the playing list is empty, the bar is its only transport.
        // (A playing list emptied with nothing playing still hides it.) The
        // phone dock keeps its own rule.
        const radio = typeof currentRadioSong !== 'undefined' && !!currentRadioSong;
        const empty = (typeof songsData === 'undefined' || songsData.length === 0)
            && !document.body.classList.contains('m-playing') && !radio;
        root.classList.toggle('dv2-bar', root.classList.contains('dv2') && !empty);
    }
    document.addEventListener('focusin', (e) => {
        if (typingInField(e.target)) {
            keyboardOpen = true;
            updateDockVisibility();
        }
    });
    document.addEventListener('focusout', () => {
        setTimeout(() => {
            keyboardOpen = typingInField(document.activeElement);
            updateDockVisibility();
        }, 150);
    });
    // Android's back button can put the keyboard away and leave the field
    // focused — the dock and tab bar would stay hidden. When the visual
    // viewport grows back (not a pinch zoom), let the field go.
    if (window.visualViewport) {
        let keyboardSeen = false;
        window.visualViewport.addEventListener('resize', () => {
            const vv = window.visualViewport;
            if (Math.abs(vv.scale - 1) > 0.01) return;
            if (vv.height < window.innerHeight - 120) {
                keyboardSeen = true;
            } else if (keyboardSeen) {
                keyboardSeen = false;
                const el = document.activeElement;
                if (keyboardOpen && typingInField(el)) el.blur();
            }
        });
    }
    // Playlist switches / song add+delete rebuild the list — piggyback on it.
    const origRebuildSongList = window.rebuildSongList;
    if (typeof origRebuildSongList === 'function') {
        window.rebuildSongList = function () {
            const out = origRebuildSongList.apply(this, arguments);
            updateDockVisibility();
            applyRowFilter();
            return out;
        };
    }
    updateDockVisibility();

    // ---- Hero actions: Play pill + shuffle chip ----
    const playAll = document.getElementById('mPlayAll');
    if (playAll) {
        playAll.addEventListener('click', () => {
            if (!listIsPlaying()) {
                // A playlist that's only shown: Play makes it the playing one,
                // at its saved song (a random one with shuffle on), then shows
                // Now Playing. Never toggleMusic: it would pause what plays.
                if (listLoading() || !viewedSongs.length) return;
                const n = viewedSongs.length;
                const at = shuffleMode !== 'off' ? Math.floor(Math.random() * n)
                    : Math.max(0, Math.min(viewedResume, n - 1));
                startInViewedList(at).then((ok) => {
                    if (ok && window.mOpenNowPlaying) window.mOpenNowPlaying();
                });
                return;
            }
            if (songsData.length === 0) return;
            const startingPlayback = !document.body.classList.contains('m-playing');
            toggleMusic();
            // Starting playback is the flagship moment — reveal Now Playing
            if (startingPlayback && window.mOpenNowPlaying) window.mOpenNowPlaying();
        });
    }

    // The chip mirrors the coaster's three-state cycle (off/shuffle/smart)
    function mSyncModes() {
        const chip = document.getElementById('mShuffleChip');
        if (chip) {
            chip.dataset.mode = shuffleMode;
            chip.setAttribute('aria-pressed', shuffleMode !== 'off' ? 'true' : 'false');
            // The label is its own span: the phone action row shows just the icon.
            const label = chip.querySelector('.m-shuffle-label');
            const text = shuffleMode === 'smart' ? 'Smart mix' : 'Shuffle';
            if (label) label.textContent = text; else chip.textContent = text;
            chip.setAttribute('aria-label', shuffleMode === 'smart' ? 'Smart mix (on)' : (shuffleMode === 'shuffle' ? 'Shuffle (on)' : 'Shuffle'));
        }
        const npShuffle = document.getElementById('mShuffleBtn');
        if (npShuffle) {
            npShuffle.dataset.mode = shuffleMode;
            npShuffle.setAttribute('aria-pressed', shuffleMode !== 'off' ? 'true' : 'false');
        }
        const npLoop = document.getElementById('mLoopBtn');
        if (npLoop) {
            npLoop.dataset.mode = loopMode;
            npLoop.setAttribute('aria-pressed', loopMode !== 'off' ? 'true' : 'false');
        }
        // The desktop player bar's pair
        const barShuffle = document.getElementById('dvBarShuffle');
        if (barShuffle) {
            const label = shuffleMode === 'smart' ? 'Smart shuffle' : 'Shuffle';
            barShuffle.dataset.mode = shuffleMode;
            barShuffle.setAttribute('aria-pressed', shuffleMode !== 'off' ? 'true' : 'false');
            barShuffle.setAttribute('aria-label', label);
            barShuffle.title = shuffleMode === 'smart' ? 'Smart shuffle' : (shuffleMode === 'shuffle' ? 'Shuffle on' : 'Shuffle off');
        }
        // The desktop playlist page's shuffle (the same global mode)
        const plShuffle = document.getElementById('dvPlShuffle');
        if (plShuffle) {
            plShuffle.dataset.mode = shuffleMode;
            plShuffle.setAttribute('aria-pressed', shuffleMode !== 'off' ? 'true' : 'false');
            plShuffle.setAttribute('aria-label', shuffleMode === 'smart' ? 'Smart shuffle' : 'Shuffle');
            plShuffle.title = shuffleMode === 'smart' ? 'Smart shuffle' : (shuffleMode === 'shuffle' ? 'Shuffle on' : 'Shuffle off');
        }
        const barLoop = document.getElementById('dvBarLoop');
        if (barLoop) {
            barLoop.dataset.mode = loopMode;
            barLoop.setAttribute('aria-pressed', loopMode !== 'off' ? 'true' : 'false');
            barLoop.setAttribute('aria-label', loopMode === 'single' ? 'Repeat one' : (loopMode === 'playlist' ? 'Repeat all' : 'Repeat'));
            barLoop.title = loopMode === 'single' ? 'Repeat this song' : (loopMode === 'playlist' ? 'Repeat the playlist' : 'Repeat off');
        }
    }

    const shuffleChip = document.getElementById('mShuffleChip');
    if (shuffleChip) {
        shuffleChip.addEventListener('click', () => {
            toggleShuffle();
            mSyncModes();
        });
    }

    // ---- Mode persistence (all platforms — desktop lost loop/shuffle on
    // every reload too). Stored on toggle; restored by DIRECT assignment,
    // mirroring the exact DOM writes the toggles perform. Never restore by
    // cycling toggleShuffle: passing through 'smart' fires radio-
    // recommendation fetches on every page load.
    const origToggleShuffle = window.toggleShuffle;
    window.toggleShuffle = function () {
        const out = origToggleShuffle.apply(this, arguments);
        try { localStorage.setItem('mShuffleMode', shuffleMode); } catch (e) {}
        mSyncModes();
        return out;
    };
    const origToggleLoopMode = window.toggleLoopMode;
    window.toggleLoopMode = function () {
        const out = origToggleLoopMode.apply(this, arguments);
        try { localStorage.setItem('mLoopMode', loopMode); } catch (e) {}
        mSyncModes();
        return out;
    };

    (function restoreModes() {
        let savedLoop = null, savedShuffle = null;
        try {
            savedLoop = localStorage.getItem('mLoopMode');
            savedShuffle = localStorage.getItem('mShuffleMode');
        } catch (e) {}

        if (savedLoop && ['off', 'playlist', 'single'].includes(savedLoop) && savedLoop !== loopMode) {
            loopMode = savedLoop;
            const btn = document.getElementById('loopCoaster');
            const icon = document.getElementById('loopIcon');
            const label = document.getElementById('loopLabel');
            if (btn) btn.dataset.loop = savedLoop;
            if (icon) icon.innerHTML = loopSvgs[savedLoop];
            if (label) {
                if (savedLoop === 'single') updateLoopSongLabel();
                else label.textContent = savedLoop === 'playlist' ? 'loop all' : 'no loop';
            }
        }

        if (savedShuffle && ['off', 'shuffle', 'smart'].includes(savedShuffle) && savedShuffle !== shuffleMode) {
            shuffleMode = savedShuffle;
            const btn = document.getElementById('shuffleBtn');
            const label = document.getElementById('shuffleLabel');
            if (btn) btn.dataset.shuffle = savedShuffle;
            if (label) {
                label.textContent = savedShuffle === 'off' ? 'shuffle'
                    : (savedShuffle === 'shuffle' ? 'shuffle on' : 'smart shuffle');
            }
            if (savedShuffle !== 'off') buildShuffleQueue();
            else shuffleQueue = [];
            // Restoring 'smart' deliberately does NOT fetch radio at boot;
            // switchSong's own low-pool branch refills on the next change.
        }
        mSyncModes();
    })();

    // ---- Find in this crate: client-side row filter ----
    const filterInput = document.getElementById('mFilterInput');
    const filterEmpty = document.getElementById('mFilterEmpty');
    function applyRowFilter() {
        if (!filterInput) return;
        const raw = filterInput.value.trim();
        const q = raw.toLowerCase();
        let shown = 0;
        // Only filter library songs — Discover rows and the now-playing radio
        // row aren't part of the crate.
        document.querySelectorAll('#songList .song-list-item:not(.discover-item):not(.radio-song-item)').forEach((row) => {
            if (!q) {
                row.classList.remove('m-filtered-out');
                return;
            }
            const text = ((row.querySelector('.song-list-title') || {}).textContent || '')
                + ' ' + ((row.querySelector('.song-list-artist') || {}).textContent || '');
            const match = text.toLowerCase().includes(q);
            row.classList.toggle('m-filtered-out', !match);
            if (match) shown++;
        });
        const echo = raw.length > 40 ? raw.slice(0, 40) + '…' : raw;
        // (Nothing to match yet while the list loads)
        if (filterEmpty) filterEmpty.textContent = q && shown === 0 && !listLoading() ? `No songs here match “${echo}”.` : '';
    }
    if (filterInput) filterInput.addEventListener('input', applyRowFilter);

    // ============================================================
    // Layer manager: every mobile surface (tab, playlist screen, NP sheet,
    // modals, song sheet) is a history entry, so hardware back / edge
    // swipe closes the topmost surface instead of leaving the app.
    // Programmatic closes route through history.back()/go() — popstate is
    // the single close path; closeFns are idempotent as insurance.
    // Each entry records {mLayer, mDepth, mTab, mStack}: the depth lets
    // popstate reconcile instead of blind-popping, the rest lets a reload
    // rebuild the stack (adoptHistory below).
    // ============================================================
    const layerStack = [];
    // One programmatic traversal at a time: double-taps on any close
    // control must not fire two history.back()s (two layers would close,
    // or the user would leave the page from the last one).
    let pendingBack = false;
    // Layers opened while that back is still in flight wait for its
    // popstate: pushing first would let the queued back pop the new entry
    // ("close this sheet, open that one" would close both).
    const afterBack = [];
    let backWatchdog = 0;
    // Bumped on every pushed layer / every tab change the USER makes (a tap,
    // or a back off a tab — not a rotation fold): a playlist that finishes
    // loading after either has moved on must not open on top of it.
    let openGen = 0;
    let tabGen = 0;

    const TABS = ['home', 'search', 'library'];
    const htmlEl = document.documentElement;
    let currentTab = TABS.includes(htmlEl.dataset.mTab) ? htmlEl.dataset.mTab : 'home';

    function stateFor() {
        const top = layerStack[layerStack.length - 1];
        return {
            mLayer: top ? top.name : null,
            mDepth: layerStack.length,
            mTab: currentTab,
            mStack: layerStack.map((l) => Object.assign({ n: l.name }, l.meta || {})),
        };
    }

    // Rewrite the CURRENT entry (never another one) — after landing on an
    // entry whose contents may be stale, or after relabelling the tab.
    function stamp() {
        try { history.replaceState(stateFor(), ''); } catch (e) {}
    }

    function openLayer(name, closeFn, meta) {
        if (pendingBack) {
            afterBack.push(() => openLayer(name, closeFn, meta));
            return;
        }
        layerStack.push({ name, closeFn, meta });
        try {
            history.pushState(stateFor(), '');
            openGen++;
        } catch (e) { layerStack.pop(); }
    }

    // Every programmatic traversal goes through here, so the latch is always
    // set. The watchdog only matters if no popstate ever arrives (history
    // and stack out of step): closes and opens must not stay dead.
    function traverse(delta) {
        pendingBack = true;
        clearTimeout(backWatchdog);
        backWatchdog = setTimeout(() => {
            if (!pendingBack) return;
            pendingBack = false;
            flushAfterBack();
        }, 2500);
        history.go(delta);
    }

    function flushAfterBack() {
        // Stop as soon as a callback starts another traversal: the rest
        // wait for that one to land.
        while (afterBack.length && !pendingBack) {
            const fn = afterBack.shift();
            try { fn(); } catch (e) {}
        }
    }

    window.addEventListener('popstate', (event) => {
        const fromApp = pendingBack;
        pendingBack = false;
        clearTimeout(backWatchdog);
        const depth = (event.state && typeof event.state.mDepth === 'number')
            ? event.state.mDepth : 0;
        if (depth > layerStack.length) {
            // Forward traversal into an entry we no longer track (e.g. the
            // user swiped forward after closing a sheet) — snap back.
            traverse(layerStack.length - depth);
            return;
        }
        // The browser's own back (on iPhone, the edge swipe that already
        // slid the screen away): the closes below skip their animation
        // (styles.css, IPHONE; nothing changes elsewhere)
        if (!fromApp) {
            htmlEl.classList.add('m-ua-back');
            requestAnimationFrame(() => requestAnimationFrame(() => htmlEl.classList.remove('m-ua-back')));
        }
        // Pop first, close after: a closeFn may open a layer (the welcome
        // card re-guards itself), and that must land above the new depth.
        const closed = layerStack.splice(depth);
        if (closed.some((l) => l.name === 'tab')) tabGen++;
        closed.reverse().forEach((layer) => { try { layer.closeFn(); } catch (e) {} });
        if (layerStack.length === depth) stamp();
        // Back on the You page: edits made above it (a delete, a like) count
        if (topLayerIs('you')) renderYouCounts();
        // Landscape has no tab bar: a bare tab layer left on top would make
        // the next back press a dead one — fold it (Home there is the full
        // crate anyway).
        if (!onPhone() && (topLayerIs('tab') || topLayerIs('you'))) backOneLayer();
        // What the closed layers covered must take focus again before any
        // queued step (Done in reorder mode, Now Playing) reaches for it.
        try { syncInert(); } catch (e) {}
        flushAfterBack();
    });

    function topLayerIs(name) {
        return layerStack.length > 0 && layerStack[layerStack.length - 1].name === name;
    }

    const hasLayer = (name) => layerStack.some((l) => l.name === name);

    // The single programmatic close path: every UI close control routes
    // here so popstate stays the one place layers actually close.
    function backOneLayer() {
        if (pendingBack || layerStack.length === 0) return;
        traverse(-1);
    }

    function popToDepth(d) {
        const n = layerStack.length - d;
        if (n <= 0 || pendingBack) return;
        traverse(-n);
    }

    // Width-change teardown (rotation to landscape, or a desktop-width
    // window): close the portrait-only surfaces (NP, lyrics, song sheet,
    // modals) but keep the playlist screen — a rotation must not kick the
    // user back to the crate — the welcome guard and the setup wizard (it
    // works at every width, its steps' layers with it). A bare tab layer
    // folds (no tab bar there). The closed entries are consumed with one
    // history.go(); the depth-reconciling popstate makes that a no-op pop.
    function teardownPhoneLayers() {
        if (pendingBack) {
            afterBack.push(teardownPhoneLayers);
            return;
        }
        const keep = (name) => name === 'playlist' || name === 'tab' || name === 'memberWelcome'
            || name === 'modal:setup' || name === 'setupStep';
        let d = layerStack.length;
        while (d > 0 && !keep(layerStack[d - 1].name)) d--;
        if (d > 0 && layerStack[d - 1].name === 'tab') d--;
        const closed = layerStack.splice(d);
        if (!closed.length) return;
        closed.reverse().forEach((layer) => { try { layer.closeFn(); } catch (e) {} });
        traverse(-closed.length);
    }

    // ============================================================
    // Tabs (portrait phones): Home / Search / Library.
    // Home is the base entry. Another tab adds ONE 'tab' layer above it,
    // relabelled in place (replaceState) when switching between the other
    // two, so back from any tab goes Home and back on Home leaves the app
    // (like Spotify). Playlists, Now Playing, sheets and modals stack on
    // top; switching tabs closes them. The tab lives in html[data-m-tab]
    // (the head script sets it before first paint); the phone CSS does the
    // showing and hiding, and ignores it in landscape and the app.
    // ============================================================
    const tabBar = document.getElementById('mTabs');
    const roomCenter = document.getElementById('roomCenter');
    const searchPage = document.getElementById('mSearchPage');
    const playerView = document.getElementById('musicPlayerView');
    const backText = document.querySelector('#backToCrate .back-text');
    const TAB_NAMES = { home: 'Home', search: 'Search', library: 'Library' };
    const tabScroll = {};

    const tabScroller = (t) => (t === 'search' ? searchPage : roomCenter);

    function setBackLabel() {
        // A playlist opened over the You page goes back to it
        const name = hasLayer('you') ? 'You' : TAB_NAMES[currentTab];
        if (backText) backText.textContent = onPhone() ? name : 'Crate';
        const barBack = document.getElementById('mPlBack');
        if (barBack) barBack.setAttribute('aria-label', 'Back to ' + name);
    }

    function setTab(t) {
        if (!TABS.includes(t)) t = 'home';
        const prev = currentTab;
        if (prev !== t) {
            // Home and Library share the crate's scroller: keep each tab's place.
            const from = tabScroller(prev);
            if (from) tabScroll[prev] = from.scrollTop;
        }
        currentTab = t;
        htmlEl.dataset.mTab = t;
        if (tabBar) {
            tabBar.querySelectorAll('.m-tab').forEach((b) => {
                if (b.dataset.tab === t) b.setAttribute('aria-current', 'page');
                else b.removeAttribute('aria-current');
            });
        }
        setBackLabel();
        if (prev !== t) {
            const to = tabScroller(t);
            if (to) to.scrollTop = tabScroll[t] || 0;
        }
    }

    function closeTabLayer() {
        setTab('home');
    }

    const tabLayerIndex = () => layerStack.findIndex((l) => l.name === 'tab');

    // Depth of the current tab's root screen (above the welcome guard).
    function tabRootDepth() {
        const ti = tabLayerIndex();
        if (ti >= 0) return ti + 1;
        let d = 0;
        while (d < layerStack.length && layerStack[d].name === 'memberWelcome') d++;
        return d;
    }

    function scrollTabToTop(t) {
        const el = tabScroller(t);
        if (el) {
            try { el.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { el.scrollTop = 0; }
        }
        if (t === 'search' && searchInput) searchInput.focus();
    }

    // Converges rather than chaining: while a traversal is in flight it
    // re-runs once that lands, so rapid taps end on the last tab tapped.
    function switchTab(t) {
        if (!TABS.includes(t) || !onPhone()) return;
        if (pendingBack) {
            afterBack.push(() => switchTab(t));
            return;
        }
        if (hasLayer('memberWelcome')) return; // the PIN card goes first
        if (t !== currentTab) tabGen++;
        const root = tabRootDepth();
        if (t === currentTab) {
            // Re-tap: back to this tab's root, or to the top of it.
            if (layerStack.length > root) popToDepth(root);
            else scrollTabToTop(t);
            return;
        }
        if (layerStack.length > root) {
            // A playlist (or sheet) is open on this tab: close it first.
            afterBack.push(() => switchTab(t));
            popToDepth(root);
            return;
        }
        const ti = tabLayerIndex();
        if (t === 'home') {
            if (ti >= 0) popToDepth(ti); // its closeFn shows Home
            else setTab('home');
            return;
        }
        if (ti >= 0) {
            layerStack[ti].meta = { t };
            setTab(t);
            stamp();
            return;
        }
        setTab(t);
        openLayer('tab', closeTabLayer, { t });
    }

    if (tabBar) {
        tabBar.addEventListener('click', (e) => {
            const btn = e.target.closest('.m-tab');
            if (btn) switchTab(btn.dataset.tab);
        });
    }

    // The Search page hides while a playlist screen is open over it; the
    // player view's .active is toggled from several places, so mirror it.
    if (playerView) {
        const sidebar = document.getElementById('musicSidebar');
        const syncPlayerView = () => {
            const on = playerView.classList.contains('active');
            htmlEl.classList.toggle('m-pv', on);
            // Closing the playlist screen fades the sidebar out but can leave
            // its find field focused (hardware back): drop that focus, or the
            // "keyboard" flag keeps the tab bar and dock hidden.
            const a = document.activeElement;
            if (!on && a && sidebar && sidebar.contains(a)) a.blur();
        };
        new MutationObserver(syncPlayerView)
            .observe(playerView, { attributes: true, attributeFilter: ['class'] });
        syncPlayerView();
    }

    // ---- Playlist screen: a layer over whichever tab opened it
    const playerViewActive = () => !!playerView && playerView.classList.contains('active');

    // Closing the screen also ends any view: the list behind it is the
    // playing one again (a late answer for the view is then dropped).
    function closePlaylistLayer() {
        if (playerViewActive()) origShowPicker();
        collapseView();
    }

    // Every way into the playlist screen (crate card, Home tile, a search
    // hit) records one 'playlist' layer. While a back is still in flight
    // (a search hit closes the search sheet first) the push waits for it.
    // stillWanted is checked when the push actually runs: if the user moved
    // on meanwhile (another tab, or Now Playing / a sheet opened while it
    // loaded) the playlist screen closes instead of landing on top of that.
    function pushPlaylistLayer(stillWanted) {
        const push = () => {
            if (!playerViewActive() || hasLayer('playlist')) return;
            if (stillWanted && !stillWanted()) {
                origShowPicker();
                collapseView();
                return;
            }
            openLayer('playlist', closePlaylistLayer, { p: String(listId()) });
        };
        if (pendingBack) afterBack.push(push); else push();
    }

    // The playlist layer's entry records the list on screen (a reload brings
    // it back): it follows a view change under an existing layer. Not while
    // a back is in flight: the landing popstate stamps the updated stack.
    function syncPlaylistLayerMeta() {
        const l = layerStack.find((x) => x.name === 'playlist');
        if (!l) return;
        l.meta = { p: String(listId()) };
        if (!pendingBack) stamp();
    }

    // ---- Browsing (like Spotify): opening a playlist in the shell shows it
    // and leaves the player alone; it plays once the user starts it (Play, a
    // song). The screen and a loading row come up at once, the songs follow.
    // Resolves true once that playlist is on screen with its songs; false if
    // it didn't load or the user left it meanwhile.
    let viewOpening = null; // the open still loading: { id, gen, promise }
    function openPlaylistView(playlistId) {
        dvLeaveDeck(); // (desktop) the playlist page, not the turntable
        const id = String(playlistId);
        const wasRoot = !playerViewActive();
        const genAt = openGen;
        const tabGenAt = tabGen;
        const stillWanted = () => openGen === genAt && tabGen === tabGenAt;
        if (id === String(activePlaylistId)) {
            // The playing list: already loaded, nothing to wait for
            collapseView();
            origOpenPlayerView();
            if (wasRoot && inShell()) pushPlaylistLayer(stillWanted);
            return Promise.resolve(true);
        }
        // A second tap while it is still loading on screen: the same open
        if (viewOpening && viewOpening.id === id && viewOpening.gen === viewGen && viewedId === id
            && listLoading() && !viewFailed && playerViewActive()) {
            return viewOpening.promise;
        }
        // (desktop) It's already the page on screen, loaded: nothing to do
        // (no refetch, no flicker, the scroll stays)
        if (!inShell() && viewedId === id && Array.isArray(viewedSongs) && !viewFailed && playerViewActive()) {
            return Promise.resolve(true);
        }
        viewGen++;
        viewedId = id;
        viewedSongs = null;
        viewedResume = 0;
        viewDirty = false;
        viewFailed = false;
        // Its name, colour and count right away (from what the page knows)
        const meta = playlistsMeta[id];
        const title = document.getElementById('playlistTitle');
        if (title) title.textContent = meta ? meta.name : 'Playlist';
        const countEl = document.querySelector('.sidebar-track-count');
        const n = meta ? (meta.songCount || 0) : 0;
        if (countEl) countEl.textContent = n + (n === 1 ? ' song' : ' songs');
        rebuildSongList(); // the loading row
        const scroller = songListScroller();
        if (scroller) scroller.scrollTop = 0;
        if (typeof updateOfflineButton === 'function') updateOfflineButton();
        viewChanged();
        origOpenPlayerView();
        // The shell's back closes it; the desktop has no history layers
        // (the sidebar's Home goes back)
        if (wasRoot && inShell()) pushPlaylistLayer(stillWanted);
        const gen = viewGen;
        const promise = loadView(id, gen);
        viewOpening = { id, gen, promise };
        return promise;
    }

    // Fetch the viewed playlist (after any write to it has saved: an answer
    // read before that would miss it). An answer for a view the user has
    // left (another open, back, Show in playlist) is dropped unseen.
    async function loadView(id, gen) {
        const current = () => viewGen === gen && viewedId === id;
        let res = null;
        for (let again = 0; ; again++) {
            await writesSettled(id);
            if (!current()) return false;
            viewDirty = false;
            res = null;
            try {
                res = await saveMusicRequest({ action: 'getPlaylist', playlist: id });
            } catch (e) { /* below */ }
            if (!current()) return false;
            // A write landed while it loaded: once more, so it's included
            if (!res || !res.success || !res.playlist || !viewDirty || again >= 2) break;
        }
        if (res && !res.success && res.error === 'Invalid playlist') {
            // Deleted (elsewhere) or unknown: nothing to retry. The page
            // forgets it and the screen closes.
            forgetPlaylist(id);
            leaveViewedPlaylist(id);
            window.mToast('This playlist no longer exists.');
            return false;
        }
        if (!res || !res.success || !res.playlist) {
            // Stays put with a Retry (whatever is on top of it, or a back in flight)
            viewFailed = true;
            rebuildSongList();
            viewChanged();
            const top = layerStack[layerStack.length - 1];
            if (playerViewActive() && (!top || ['playlist', 'find', 'reorder'].includes(top.name))) {
                window.mToast('Couldn\'t load this playlist. Check your connection.');
            }
            return false;
        }
        const pl = res.playlist;
        viewedSongs = Array.isArray(pl.songs) ? pl.songs : [];
        viewedResume = Math.max(0, parseInt(pl.currentIndex, 10) || 0);
        viewDirty = false;
        // The page's copy of its name, colour and cover may be older
        const meta = playlistsMeta[id];
        if (meta) {
            if (pl.name) meta.name = pl.name;
            if (/^#[0-9a-fA-F]{6}$/.test(pl.color || '')) meta.color = pl.color;
            meta.coverSongIndex = pl.coverSongIndex !== undefined ? pl.coverSongIndex : null;
        }
        const title = document.getElementById('playlistTitle');
        if (title && pl.name) title.textContent = pl.name;
        rebuildSongList();
        updateTrackCount(id, viewedSongs);
        viewChanged();
        return playerViewActive();
    }

    // Close the playlist screen showing a viewed playlist that's gone, and
    // whatever is over it (its ⋯ sheet): the view collapses with it. A no-op
    // once another list is on screen (a back in flight may land elsewhere).
    function leaveViewedPlaylist(id) {
        if (viewedId === null || String(viewedId) !== id) return;
        if (pendingBack) {
            afterBack.push(() => leaveViewedPlaylist(id));
            return;
        }
        const pi = layerStack.findIndex((l) => l.name === 'playlist');
        if (pi >= 0) {
            popToDepth(pi); // its closeFn collapses the view
            return;
        }
        if (window.mHidePlaylistSheet) window.mHidePlaylistSheet();
        if (playerViewActive()) origShowPicker();
        collapseView();
    }

    // The failed view's Retry
    window.mRetryView = function () {
        if (!listLoading() || !viewFailed) return;
        viewGen++;
        viewFailed = false;
        viewDirty = false;
        rebuildSongList();
        viewChanged();
        const id = viewedId;
        const gen = viewGen;
        viewOpening = { id, gen, promise: loadView(id, gen) };
    };

    // The desktop redesign browses like the phone (desktop step 3). The app
    // (?app=1, the React Native bridge) never gets here: it keeps the
    // original, which switches to the playlist and cues its song.
    const dvBrowse = () => document.documentElement.classList.contains('dv2');
    const origSelectPlaylist = window.selectPlaylistFromCrate;
    window.selectPlaylistFromCrate = async function (playlistId) {
        // Decided now, before any wait: the shell and the desktop show the
        // playlist without playing it; elsewhere (a tablet-sized touch
        // window outside both, if html.dv2 is ever off there) opening a
        // playlist plays it, as it used to.
        if (inShell() || dvBrowse()) return openPlaylistView(playlistId);
        collapseView(); // (a view left over from the shell: the playing list first)
        const wasRoot = !playerViewActive();
        const genAt = openGen;
        const tabGenAt = tabGen;
        const out = await origSelectPlaylist.apply(this, arguments);
        if (inShell() && wasRoot) pushPlaylistLayer(() => openGen === genAt && tabGen === tabGenAt);
        return out;
    };

    // Reveals the screen without naming a playlist (Show in playlist, a
    // landscape Jump back in): it shows the playing list.
    const origOpenPlayerView = window.openPlayerView;
    window.openPlayerView = function () {
        dvLeaveDeck(); // the playing list's page (the bar's turntable adds the deck after)
        const wasRoot = !playerViewActive();
        if (!inShell() || wasRoot) collapseView();
        const out = origOpenPlayerView.apply(this, arguments);
        if (inShell() && wasRoot) pushPlaylistLayer();
        return out;
    };

    const origShowPicker = window.showPlaylistPicker;
    window.showPlaylistPicker = function () {
        const pi = layerStack.findIndex((l) => l.name === 'playlist');
        if (inShell() && pi >= 0) {
            popToDepth(pi);
            return;
        }
        const out = origShowPicker.apply(this, arguments);
        // Desktop Home: the playlist that was only shown is put away (adds
        // and the bar act on the playing list again)
        if (!inShell()) collapseView();
        return out;
    };

    // Jump back in plays in place on phones (the mini player shows it) and
    // on the desktop Home (the player bar does, desktop step 4): Home stays
    // put. Landscape phones still open the player.
    const origPlayRecentSong = window.playRecentSong;
    window.playRecentSong = function (i, opts) {
        if (onPhone() || dvBrowse()) return origPlayRecentSong.call(this, i, Object.assign({ stay: true }, opts));
        return origPlayRecentSong.apply(this, arguments);
    };

    // Modals: wrap every show/hide global pair. Create and edit share the
    // playlistEditModal element (and its hide), so they share a layer key.
    const modalOpen = {};
    const modalOrigHide = {};

    function wrapModalPair(showName, hideName, key) {
        const origShow = window[showName];
        if (typeof origShow !== 'function') return;
        window[showName] = function () {
            const out = origShow.apply(this, arguments);
            if (inShell() && !modalOpen[key]) {
                modalOpen[key] = true;
                const push = () => {
                    if (!modalOpen[key]) return; // closed before the back landed
                    openLayer('modal:' + key, () => {
                        if (modalOpen[key]) {
                            modalOpen[key] = false;
                            modalOrigHide[key]();
                        }
                    });
                };
                if (pendingBack) afterBack.push(push); else push();
            }
            return out;
        };
        if (!modalOrigHide[key]) {
            const origHide = window[hideName];
            if (typeof origHide !== 'function') return;
            modalOrigHide[key] = origHide;
            window[hideName] = function () {
                if (inShell() && modalOpen[key] && topLayerIs('modal:' + key)) {
                    backOneLayer();
                    return;
                }
                modalOpen[key] = false;
                return origHide.apply(this, arguments);
            };
        }
    }

    // The Library "+" (new playlist / import)
    const addSheet = document.getElementById('mAddSheet');
    window.mShowAddSheet = function () {
        if (!addSheet) return;
        addSheet.classList.add('active');
        const first = addSheet.querySelector('.m-sheet-row');
        if (first) first.focus({ preventScroll: true });
    };
    window.mHideAddSheet = function () {
        if (!addSheet) return;
        const hadFocus = addSheet.contains(document.activeElement);
        addSheet.classList.remove('active');
        if (hadFocus && !document.querySelector('.add-song-modal.active')) {
            const plus = document.getElementById('mLibraryNew');
            if (plus) plus.focus({ preventScroll: true });
        }
    };

    // ---- You page (the Home avatar): who you are, your listening, the
    // doors into Settings, log out. A layer over Home, so back (or the
    // chevron, or a Home re-tap) closes it; Settings and Stats open as
    // sheets on top of it and back returns to it.
    const youPage = document.getElementById('mYouPage');
    const youBack = document.getElementById('mYouBack');
    const youListen = document.getElementById('mYouListen');
    const youSeeAll = document.getElementById('mYouSeeAll');
    const youCounts = document.getElementById('mYouCounts');
    const avatarBtn = document.getElementById('mAvatarBtn');
    let youReturnFocus = null;   // the row that opened Settings or Stats
    let youStats = null;         // the last all-time stats, shown at once on reopen
    let youStatsSeq = 0;

    const youOpen = () => htmlEl.classList.contains('m-you');
    const countOf = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

    // Live from playlistsMeta (adds, moves and deletes keep it current).
    function renderYouCounts() {
        if (!youCounts) return;
        const ids = typeof playlistsMeta === 'object' && playlistsMeta ? Object.keys(playlistsMeta) : [];
        const songs = ids.reduce((n, id) => n + (Number(playlistsMeta[id].songCount) || 0), 0);
        youCounts.textContent = ids.length
            ? `${countOf(songs, 'song', 'songs')} in ${countOf(ids.length, 'playlist', 'playlists')}`
            : 'No playlists yet';
    }

    const statNum = (n) => {
        n = Number(n) || 0;
        if (n < 10000) return n.toLocaleString();
        try {
            // No decimal from 100K up: some locales' compact forms are wide
            return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: n < 100000 ? 1 : 0 }).format(n);
        } catch (e) { return n.toLocaleString(); }
    };

    function renderYouStats() {
        if (!youListen) return;
        const st = youStats;
        if (!st || (!st.totalPlays && !st.distinctSongs)) {
            youListen.innerHTML = '<p class="m-you-note">Play some songs and your listening will show up here.</p>';
            if (youSeeAll) youSeeAll.hidden = true;
            return;
        }
        const tile = (n, one, many) => {
            const v = Number(n) || 0;
            const txt = statNum(v);
            return `<div class="m-you-stat"><b${txt.length > 6 ? ' class="m-you-stat-long"' : ''}>${escapeHtml(txt)}</b> <span>${v === 1 ? one : many}</span></div>`;
        };
        let html = '<div class="m-you-stats">'
            + tile(st.totalPlays, 'play', 'plays')
            + tile(st.distinctArtists, 'artist', 'artists')
            + tile(st.distinctSongs, 'song played', 'songs played')
            + '</div>';
        const top = Array.isArray(st.topSongs) ? st.topSongs[0] : null;
        if (top && top.title) {
            const cover = safeUrl(top.cover);
            const plays = Number(top.plays) || 0;
            html += `<div class="m-you-top">
                ${cover ? `<img class="m-you-top-art" src="${escapeHtml(cover)}" alt="" loading="lazy">` : `<span class="m-you-top-art m-you-top-empty">${NOTE_ICON}</span>`}
                <span class="m-you-top-text"><small>Most played</small> <b>${escapeHtml(top.title)}</b>${top.artist ? ` <span>${escapeHtml(top.artist)}</span>` : ''}</span>
                <span class="m-you-top-plays">${escapeHtml(countOf(plays, 'play', 'plays'))}</span>
            </div>`;
        }
        youListen.innerHTML = html;
        if (youSeeAll) youSeeAll.hidden = false;
    }

    // All time, fetched on each open (cheap); the last answer shows at once.
    async function loadYouStats() {
        if (!youListen) return;
        const seq = ++youStatsSeq;
        // Try again had focus: it goes to what replaces it, not to <body>
        const hadFocus = youListen.contains(document.activeElement);
        if (hadFocus && youPage) youPage.focus({ preventScroll: true });
        if (youStats) renderYouStats();
        else youListen.innerHTML = '<p class="m-you-note">Loading…</p>';
        let data = null;
        try {
            data = await saveMusicRequest({ action: 'stats', range: 'all' });
        } catch (e) { /* below */ }
        if (seq !== youStatsSeq) return;
        if (data && data.success && data.stats) {
            youStats = data.stats;
            renderYouStats();
        } else if (!youStats) {
            youListen.innerHTML = '<p class="m-you-note">Couldn’t load your listening. <button type="button" class="m-you-link m-you-retry">Try again</button></p>';
            if (youSeeAll) youSeeAll.hidden = true;
        }
        if (hadFocus && document.activeElement === youPage) {
            const next = youListen.querySelector('.m-you-retry') || (youSeeAll && !youSeeAll.hidden ? youSeeAll : null);
            if (next) next.focus({ preventScroll: true });
        }
    }

    // The top bar gets a background once the page scrolls under it.
    function syncYouBar() {
        if (youPage) youPage.classList.toggle('m-you-raised', youPage.scrollTop > 8);
    }

    function closeYouPage() {
        const had = !!youPage && youPage.contains(document.activeElement);
        htmlEl.classList.remove('m-you');
        youReturnFocus = null;
        setBackLabel();
        if (had && avatarBtn && !document.querySelector('.add-song-modal.active')) avatarBtn.focus({ preventScroll: true });
    }

    function openYouPage() {
        if (!youPage || !onPhone()) return;
        if (pendingBack) {
            afterBack.push(openYouPage);
            return;
        }
        if (hasLayer('you') || hasLayer('memberWelcome') || currentTab !== 'home' || playerViewActive()) return;
        renderYouCounts();
        htmlEl.classList.add('m-you');
        youPage.scrollTop = 0; // once it has a box (a hidden page ignores it)
        syncYouBar();
        openLayer('you', closeYouPage);
        setBackLabel();
        if (youBack) youBack.focus({ preventScroll: true });
        loadYouStats();
    }

    if (avatarBtn) avatarBtn.addEventListener('click', openYouPage);
    if (youBack) youBack.addEventListener('click', () => { if (topLayerIs('you')) backOneLayer(); });
    if (youPage) {
        youPage.addEventListener('click', (e) => {
            const row = e.target.closest('[data-m-you]');
            if (row) {
                youReturnFocus = row;
                window.showSettingsModal();
                setSettingsTab(row.dataset.mYou); // it opens on Playback
                return;
            }
            // "Where's your music now?" over the page: back returns here
            if (e.target.closest('#mYouBring')) {
                window.showBringMusicModal();
                return;
            }
            if (e.target.closest('#mYouSeeAll')) {
                youReturnFocus = youSeeAll;
                window.showStatsModal('all'); // the card's numbers are all time
                return;
            }
            if (e.target.closest('.m-you-retry')) loadYouStats();
        });
        youPage.addEventListener('scroll', syncYouBar, { passive: true });
    }

    // Settings or Stats closed back onto the page: focus returns to the row
    // that opened it (their own controls are gone, so it would fall to body).
    ['settingsModal', 'statsModal'].forEach((id) => {
        const modal = document.getElementById(id);
        if (!modal) return;
        new MutationObserver(() => {
            if (modal.classList.contains('active') || !youOpen() || !youReturnFocus) return;
            if (document.querySelector('.add-song-modal.active')) return;
            const a = document.activeElement;
            if (a && a !== document.body && !modal.contains(a)) return;
            youReturnFocus.focus({ preventScroll: true });
        }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    });

    // ---- "This phone" on the You page, in a browser tab only: Full screen
    // (the Fullscreen API: Android's first back press leaves it, like a
    // video player, and a lock, app switch or dialog ends it) and Install
    // the app (the browser's own prompt when it offered one, else how-to).
    // An installed app is already free of the address bar: neither shows.
    // Two switches under Full screen, kept on this device: open in full
    // screen (browsers only allow it from a tap, so the first tap after
    // opening does it) and a full-screen button on Home.
    const youDevice = document.getElementById('mYouDevice');
    const fsRow = document.getElementById('mYouFullscreen');
    const fsAutoRow = document.getElementById('mYouFsAuto');
    const fsButtonRow = document.getElementById('mYouFsButton');
    const fsBtn = document.getElementById('mFsBtn');
    const FS_AUTO = 'mFullscreenAuto';
    const FS_BUTTON = 'mFullscreenButton';
    const fsPref = (key) => { try { return localStorage.getItem(key) === '1'; } catch (e) { return false; } };
    const setFsPref = (key, on) => { try { if (on) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch (e) {} };
    const installRow = document.getElementById('mYouInstall');
    const installSheet = document.getElementById('mInstallSheet');
    const canFullscreen = document.fullscreenEnabled === true && typeof htmlEl.requestFullscreen === 'function';
    const inBrowserTab = window.matchMedia('(display-mode: browser)');
    // iPadOS reports a Mac; a touch screen gives it away
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let appInstalled = false;

    // Not on iOS: no back gesture there to leave it, and iPhone can't
    const fsPossible = () => canFullscreen && !isIos && (inBrowserTab.matches || !!document.fullscreenElement);

    function syncDeviceRows() {
        const fsOn = !!document.fullscreenElement;
        const can = fsPossible();
        htmlEl.classList.toggle('m-fs', fsOn);
        if (fsRow) {
            fsRow.hidden = !can;
            fsRow.querySelector('b').textContent = fsOn ? 'Exit full screen' : 'Full screen';
            fsRow.querySelector('small').textContent = fsOn ? 'Bring back the browser bars' : 'Hide the browser bars · back exits';
        }
        [[fsAutoRow, FS_AUTO], [fsButtonRow, FS_BUTTON]].forEach(([row, key]) => {
            if (!row) return;
            row.hidden = !can;
            row.setAttribute('aria-checked', String(fsPref(key)));
        });
        if (fsBtn) {
            fsBtn.hidden = !can || !fsPref(FS_BUTTON);
            fsBtn.classList.toggle('is-on', fsOn);
            fsBtn.setAttribute('aria-label', fsOn ? 'Exit full screen' : 'Full screen');
        }
        if (installRow) installRow.hidden = !inBrowserTab.matches || appInstalled;
        if (youDevice) youDevice.hidden = (!fsRow || fsRow.hidden) && (!installRow || installRow.hidden);
    }
    syncDeviceRows();
    document.addEventListener('fullscreenchange', syncDeviceRows);
    if (inBrowserTab.addEventListener) inBrowserTab.addEventListener('change', syncDeviceRows);

    async function toggleFullscreen() {
        if (document.fullscreenElement) {
            try { await document.exitFullscreen(); } catch (e) { /* already out */ }
            return;
        }
        try {
            // The whole document: the tab bar, mini player and sheets live
            // outside #music-section.
            await htmlEl.requestFullscreen({ navigationUI: 'hide' });
        } catch (e) {
            window.mToast('Full screen isn’t available in this browser.');
            return;
        }
        // Land on Home: a back press there would only leave full screen.
        if (topLayerIs('you')) backOneLayer();
    }

    window.mShowInstallSheet = function () {
        if (!installSheet) return;
        const android = document.getElementById('mInstallSteps');
        const ios = document.getElementById('mInstallStepsIos');
        // Brave on iPhone can't add apps to the Home Screen: the steps are Safari's
        const brave = document.getElementById('mInstallBrave');
        if (android) android.hidden = isIos;
        if (ios) ios.hidden = !isIos;
        if (brave) brave.hidden = !(isIos && window.IS_BRAVE);
        installSheet.classList.add('active');
        const close = installSheet.querySelector('.add-song-modal-close');
        if (close) close.focus({ preventScroll: true });
    };
    window.mHideInstallSheet = function () {
        if (!installSheet) return;
        const hadFocus = installSheet.contains(document.activeElement);
        installSheet.classList.remove('active');
        if (hadFocus && installRow && !installRow.hidden && !document.querySelector('.add-song-modal.active')) installRow.focus({ preventScroll: true });
    };
    wrapModalPair('mShowInstallSheet', 'mHideInstallSheet', 'installHelp');
    if (installSheet) {
        installSheet.addEventListener('click', (e) => {
            if (e.target.closest('[data-m-install-close]')) window.mHideInstallSheet();
        });
    }

    async function installApp() {
        const prompt = window.__installPrompt;
        if (!prompt) {
            window.mShowInstallSheet();
            return;
        }
        window.__installPrompt = null; // a prompt can be shown once
        try {
            await prompt.prompt();
            const choice = await prompt.userChoice;
            if (choice && choice.outcome === 'accepted') window.mToast('Installing: open Music from its new icon.');
        } catch (e) {
            window.mShowInstallSheet();
        }
    }
    window.addEventListener('appinstalled', () => {
        window.__installPrompt = null;
        appInstalled = true;
        syncDeviceRows();
        window.mToast('Installed: open Music from its new icon.');
    });

    if (fsRow) fsRow.addEventListener('click', toggleFullscreen);
    if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);
    if (installRow) installRow.addEventListener('click', installApp);

    // Open in full screen: armed when the page opens or comes back into
    // view on a phone, spent by the first tap or by going full screen any
    // other way. Leaving full screen (back, or Exit) stays left until the
    // next time the app is opened or brought back.
    let fsArmed = false;
    let fsRequesting = false;
    const autoFsHere = () => fsPref(FS_AUTO) && fsPossible() && inShell();
    const armAutoFullscreen = () => { fsArmed = autoFsHere() && !document.fullscreenElement; };
    function enterFullscreenQuietly() {
        if (!fsArmed || fsRequesting || document.fullscreenElement) return;
        fsRequesting = true;
        htmlEl.requestFullscreen({ navigationUI: 'hide' })
            .catch(() => { /* no tap to go on: stay armed for the next one */ })
            .finally(() => { fsRequesting = false; });
    }
    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement) fsArmed = false;
    });
    // Capturing, so a control that stops the click still counts; the
    // request waits a beat so the tap does its own job first. Controls
    // that need the tap themselves after a wait (Share), and the
    // full-screen controls, carry data-keeps-gesture.
    window.addEventListener('click', (e) => {
        if (!fsArmed || !e.isTrusted) return;
        if (e.target && e.target.closest && e.target.closest('[data-keeps-gesture]')) return;
        if (!autoFsHere()) { fsArmed = false; return; }
        setTimeout(enterFullscreenQuietly, 0);
    }, true);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') armAutoFullscreen();
    });
    armAutoFullscreen();

    function flipFsSwitch(key) {
        const on = !fsPref(key);
        setFsPref(key, on);
        syncDeviceRows();
        if (key !== FS_AUTO) return;
        // Not on this tap: full screen over You would spend the next back
        // on bringing the bars back. The next tap (often You's back arrow)
        // goes in.
        armAutoFullscreen();
        if (on && fsArmed) window.mToast('Full screen starts with your next tap');
    }
    if (fsAutoRow) fsAutoRow.addEventListener('click', () => flipFsSwitch(FS_AUTO));
    if (fsButtonRow) fsButtonRow.addEventListener('click', () => flipFsSwitch(FS_BUTTON));

    // ---- One screen at a time for keyboards and screen readers (portrait
    // phones). Whatever the top surface covers is inert: out of the Tab and
    // swipe order, and untappable. A surface that opens gets focus; one that
    // closes hands it back to what opened it, if focus was lost with it.
    const crateViewEl = document.getElementById('vinylCrateView');
    const sidebarEl = document.getElementById('musicSidebar');
    const npMainEl = document.querySelector('#musicPlayerView .music-main');
    const musicSectionEl = document.getElementById('music-section');
    const SHEETS = '.add-song-modal.active, .send-menu-sheet, .vgm-modal.active';
    let inertNow = new Set();
    let lastFocus = null;
    let prevFocus = null;
    const surfaces = []; // { el, opener }, bottom to top
    document.addEventListener('focusin', (e) => {
        if (e.target === lastFocus) return;
        prevFocus = lastFocus;
        lastFocus = e.target;
    }, true);

    function openSurfaces() {
        const list = [];
        if (htmlEl.classList.contains('m-you')) list.push(youPage);
        if (htmlEl.classList.contains('m-pv')) list.push(sidebarEl);
        if (document.body.classList.contains('m-np-open')) list.push(npMainEl);
        document.querySelectorAll(SHEETS).forEach((s) => list.push(s));
        return list.filter(Boolean);
    }

    function wantedInert(top) {
        const set = new Set();
        if (!onPhone()) return set;
        const add = (el) => { if (el) set.add(el); };
        if (dock && dock.classList.contains('m-dock-hidden')) add(dock);
        if (!document.body.classList.contains('m-np-open')) add(npMainEl); // the closed Now Playing
        if (!htmlEl.classList.contains('m-pv')) add(sidebarEl);
        if (!youOpen()) add(youPage);
        if (currentTab !== 'search') add(searchPage);
        if (!top) return set;
        if (top.matches && top.matches(SHEETS)) {
            add(musicSectionEl);
            add(dock);
            add(tabBar);
            // (the offers at the top, outside the page: the sheet covers them too)
            document.querySelectorAll('.app-flash-offer').forEach(add);
            document.querySelectorAll(SHEETS).forEach((s) => { if (s !== top) add(s); });
        } else if (top === npMainEl) {
            [crateViewEl, searchPage, youPage, sidebarEl, dock, tabBar].forEach(add);
            set.delete(npMainEl);
        } else if (top === sidebarEl) {
            [crateViewEl, searchPage, youPage].forEach(add);
        } else if (top === youPage) {
            [crateViewEl, sidebarEl].forEach(add);
        }
        return set;
    }

    const focusLost = () => {
        const a = document.activeElement;
        return !a || a === document.body || !!(a.closest && a.closest('[inert]')) || a.getClientRects().length === 0;
    };
    const usable = (el) => !!el && el.isConnected && !(el.closest && el.closest('[inert]')) && el.getClientRects().length > 0;
    const FOCUSABLE = 'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function firstFocusable(surface) {
        const preferred = surface === npMainEl ? document.getElementById('mNpCollapse')
            : surface === sidebarEl ? document.getElementById('mPlBack')
                : surface === youPage ? document.getElementById('mYouBack') : null;
        if (usable(preferred)) return preferred;
        return [...surface.querySelectorAll(FOCUSABLE)].find(usable) || null;
    }

    function syncFocus() {
        const open = openSurfaces();
        const top = open[open.length - 1];
        // Closed surfaces leave the stack; focus goes back to their opener,
        // or into what's left on top when the opener went with them
        while (surfaces.length && !open.includes(surfaces[surfaces.length - 1].el)) {
            const gone = surfaces.pop();
            if (!focusLost()) continue;
            const back = usable(gone.opener) ? gone.opener : (top && surfaces.some((s) => s.el === top) ? firstFocusable(top) : null);
            if (back) back.focus({ preventScroll: true });
        }
        if (!top || (surfaces.length && surfaces[surfaces.length - 1].el === top)) return;
        // A new surface: remember what opened it, then move focus in
        const opener = lastFocus && top.contains(lastFocus) ? prevFocus : lastFocus;
        surfaces.push({ el: top, opener });
        if (top.contains(document.activeElement)) return;
        requestAnimationFrame(() => {
            if (openSurfaces().slice(-1)[0] !== top || top.contains(document.activeElement)) return;
            const target = firstFocusable(top);
            if (target) target.focus({ preventScroll: true });
        });
    }

    function syncInert() {
        const open = openSurfaces();
        const want = wantedInert(open[open.length - 1] || null);
        inertNow.forEach((el) => { if (!want.has(el)) el.inert = false; });
        want.forEach((el) => { if (!el.inert) el.inert = true; });
        inertNow = want;
        if (onPhone()) syncFocus();
        else surfaces.length = 0;
    }
    let inertQueued = false;
    const queueInert = () => {
        if (inertQueued) return;
        inertQueued = true;
        queueMicrotask(() => { inertQueued = false; syncInert(); });
    };
    const surfaceWatch = new MutationObserver(queueInert);
    surfaceWatch.observe(htmlEl, { attributes: true, attributeFilter: ['class', 'data-m-tab'] });
    surfaceWatch.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true });
    document.querySelectorAll('.add-song-modal, .vgm-modal').forEach((m) => surfaceWatch.observe(m, { attributes: true, attributeFilter: ['class'] }));
    if (dock) surfaceWatch.observe(dock, { attributes: true, attributeFilter: ['class'] });
    window.matchMedia('(max-width: 600px)').addEventListener('change', queueInert);
    queueInert();

    // An email attached in Settings reaches the page (and the initial, while
    // the name is still a placeholder: the server takes it from the email).
    window.mOnAccountEmail = function (email) {
        const clean = String(email || '').trim();
        if (!clean) return;
        const sub = document.getElementById('mYouSub');
        if (sub) {
            sub.textContent = clean;
            sub.hidden = false;
        }
        const name = document.getElementById('mAccountName');
        if (name && name.textContent === 'Your account') {
            const initial = Array.from(clean)[0].toUpperCase();
            document.querySelectorAll('.m-avatar').forEach((el) => { el.textContent = initial; });
        }
    };

    wrapModalPair('showSettingsModal', 'hideSettingsModal', 'settings');
    wrapModalPair('showAddSongModal', 'hideAddSongModal', 'addSong');
    wrapModalPair('showScanModal', 'hideScanModal', 'scan');
    wrapModalPair('showSpotifyImportModal', 'hideSpotifyImportModal', 'import');
    wrapModalPair('showPlaylistEditModal', 'hidePlaylistEditModal', 'playlistEdit');
    wrapModalPair('showPlaylistCreateModal', 'hidePlaylistEditModal', 'playlistEdit');
    wrapModalPair('showSearchModal', 'hideSearchModal', 'search');
    wrapModalPair('showStatsModal', 'hideStatsModal', 'stats');
    wrapModalPair('openQueueModal', 'hideQueueModal', 'queue');
    wrapModalPair('openVinylGifModal', 'closeVinylGifModal', 'vinylGif');
    wrapModalPair('mShowAddSheet', 'mHideAddSheet', 'libraryAdd');
    wrapModalPair('showBringMusicModal', 'hideBringMusicModal', 'bringMusic');
    wrapModalPair('showSetupWizard', 'hideSetupWizard', 'setup');

    // ---- The first-run setup's steps: each step forward is a back layer
    // over the setup's own (modal:setup), so back goes one step back and,
    // from the first step, closes it. Closing from any step (the ×, Esc,
    // Start listening, an import taking over) pops them all in one go.
    let setupClosing = false;
    const setupShowWrapped = window.showSetupWizard;
    window.showSetupWizard = function () {
        setupClosing = false;
        return setupShowWrapped.apply(this, arguments);
    };
    const setupHideWrapped = window.hideSetupWizard;
    window.hideSetupWizard = function () {
        const at = layerStack.findIndex((l) => l.name === 'modal:setup');
        if (at >= 0 && modalOpen.setup) {
            if (pendingBack) {
                afterBack.push(() => window.hideSetupWizard());
                return;
            }
            setupClosing = true;
            popToDepth(at);
            return;
        }
        return setupHideWrapped.apply(this, arguments);
    };
    const setupNextOrig = window.setupNext;
    window.setupNext = function () {
        const from = setupCurrentStep();
        const out = setupNextOrig.apply(this, arguments);
        const to = setupCurrentStep();
        if (from && to && to !== from && modalOpen.setup) {
            const push = () => {
                if (!setupIsOpen()) return;
                openLayer('setupStep', () => {
                    if (!setupClosing && setupIsOpen()) setupShowStep(from, 'back');
                });
            };
            if (pendingBack) afterBack.push(push); else push();
        }
        return out;
    };
    const setupPrevOrig = window.setupPrev;
    window.setupPrev = function () {
        if (setupBackWithinStep()) return;
        if (topLayerIs('setupStep')) {
            backOneLayer();
            return;
        }
        return setupPrevOrig.apply(this, arguments);
    };

    // Portrait phones search on the Search tab; the modal is for landscape
    // and desktop (the crate's Search button is hidden on the Home tab).
    const modalShowSearch = window.showSearchModal;
    window.showSearchModal = function () {
        if (onPhone()) {
            switchTab('search');
            return;
        }
        // The desktop redesign searches on its Search page (desktop step 7)
        if (htmlEl.classList.contains('dv2') && window.dvSearch) {
            window.dvSearch.open();
            return;
        }
        return modalShowSearch.apply(this, arguments);
    };

    const libraryNew = document.getElementById('mLibraryNew');
    if (libraryNew) libraryNew.addEventListener('click', () => window.mShowAddSheet());
    if (addSheet) {
        addSheet.addEventListener('click', (e) => {
            if (e.target.closest('[data-m-add-close]')) {
                window.mHideAddSheet();
                return;
            }
            const row = e.target.closest('[data-m-add]');
            if (!row) return;
            window.mHideAddSheet();
            if (row.dataset.mAdd === 'playlist') window.showPlaylistCreateModal();
            else if (row.dataset.mAdd === 'songs') window.showAddSongModal();
            else if (row.dataset.mAdd === 'import') window.showSpotifyImportModal();
            else if (row.dataset.mAdd === 'bring') window.showBringMusicModal();
        });
    }

    // A saved display name reaches the avatar and the You page.
    window.mOnAccountName = function (name) {
        const clean = String(name || '').trim();
        if (!clean || clean === 'New member' || clean === 'Spotify listener') return;
        const initial = Array.from(clean)[0].toUpperCase();
        document.querySelectorAll('.m-avatar').forEach((el) => { el.textContent = initial; });
        const label = document.getElementById('mAccountName');
        if (label) label.textContent = clean;
    };

    // ---- Home: greeting + recently opened playlists
    const greetingEl = document.getElementById('mGreeting');
    function greet() {
        if (!greetingEl) return;
        const h = new Date().getHours();
        greetingEl.textContent = h >= 5 && h < 12 ? 'Good morning'
            : (h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening');
    }
    greet();
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) greet();
    });

    const recentPlaylistsEl = document.getElementById('mRecentPlaylists');
    const NOTE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>';

    // The Library card's cover is the server's pick (it avoids repeating a
    // cover across playlists); the meta covers are the fallback.
    function playlistCover(id) {
        let img = null;
        try { img = document.querySelector('.record-card[data-playlist="' + CSS.escape(id) + '"] img.cover-main'); } catch (e) {}
        if (img && img.getAttribute('src')) return img.getAttribute('src');
        const meta = playlistsMeta[id] || {};
        const covers = Array.isArray(meta.covers) ? meta.covers : [];
        const pick = covers.find((c) => c.index === meta.coverSongIndex) || covers[0];
        return pick ? pick.url : '';
    }

    function renderRecentPlaylists() {
        if (!recentPlaylistsEl || typeof playlistsMeta !== 'object' || !playlistsMeta) return;
        const ids = [];
        const add = (id) => {
            id = String(id);
            if (Object.prototype.hasOwnProperty.call(playlistsMeta, id) && !ids.includes(id)) ids.push(id);
        };
        // Recently opened first (the server's list can fall back to every
        // playlist in order, hence the cap), then the rest of the library.
        (Array.isArray(recentlyPlayed) ? recentlyPlayed : []).forEach(add);
        Object.keys(playlistsMeta).forEach(add);
        const list = ids.slice(0, 6);
        recentPlaylistsEl.classList.toggle('is-empty', list.length === 0);
        recentPlaylistsEl.innerHTML = list.map((id) => {
            const meta = playlistsMeta[id];
            const cover = safeUrl(playlistCover(id));
            const color = /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '#d4a574';
            const art = cover
                ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy">`
                : `<span class="m-rp-art-empty">${NOTE_ICON}</span>`;
            const active = id === String(activePlaylistId) ? ' is-active' : '';
            return `<button type="button" class="m-rp-tile${active}" data-playlist="${escapeHtml(id)}" style="--pl-color:${color}">
                <span class="m-rp-art">${art}</span>
                <span class="m-rp-name">${escapeHtml(meta.name || id)}</span>
            </button>`;
        }).join('');
    }

    if (recentPlaylistsEl) {
        recentPlaylistsEl.addEventListener('click', (e) => {
            const tile = e.target.closest('.m-rp-tile');
            if (tile) window.selectPlaylistFromCrate(tile.dataset.playlist);
        });
    }
    // Playlist switches and edits (name, colour, cover) already refresh the
    // crate's recent records — follow them.
    const origUpdateCrateRecords = window.updateCrateRecords;
    if (typeof origUpdateCrateRecords === 'function') {
        window.updateCrateRecords = function () {
            const out = origUpdateCrateRecords.apply(this, arguments);
            renderRecentPlaylists();
            return out;
        };
    }
    renderRecentPlaylists();

    // ---- Library: long-press a playlist to edit it (the ⋯ in its caption
    // does the same; the pencil over the art is gone on phones).
    const conveyor = document.getElementById('recordsConveyor');
    if (conveyor) {
        let pressTimer = 0;
        let pressCard = null;
        let pressX = 0;
        let pressY = 0;
        let swallowClick = false;
        const cancelPress = () => {
            clearTimeout(pressTimer);
            pressCard = null;
        };
        const firePress = () => {
            clearTimeout(pressTimer);
            const id = pressCard && pressCard.dataset.playlist;
            pressCard = null;
            if (!id) return;
            // The finger is still down: its release must not also open the
            // playlist (or tap the sheet that just opened under it).
            swallowClick = true;
            try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) {}
            window.showPlaylistEditModal(id);
        };
        // Only the press that fired may lose its click: a release often
        // produces none (Android's own long-press eats it), and the flag must
        // not then swallow the next tap somewhere else.
        document.addEventListener('pointerdown', () => { swallowClick = false; }, true);
        conveyor.addEventListener('pointerdown', (e) => {
            if (!onPhone() || e.pointerType === 'mouse') return;
            const card = e.target.closest('.record-card');
            if (!card || e.target.closest('.card-more, .playlist-edit-btn')) return;
            pressCard = card;
            pressX = e.clientX;
            pressY = e.clientY;
            clearTimeout(pressTimer);
            pressTimer = setTimeout(firePress, 500);
        });
        conveyor.addEventListener('pointermove', (e) => {
            if (pressCard && Math.hypot(e.clientX - pressX, e.clientY - pressY) > 10) cancelPress();
        });
        conveyor.addEventListener('pointerup', cancelPress);
        conveyor.addEventListener('pointercancel', cancelPress);
        document.addEventListener('click', (e) => {
            if (!swallowClick) return;
            swallowClick = false;
            e.preventDefault();
            e.stopPropagation();
        }, true);
        // No image "Download / Share" menu on a long press — and when the
        // platform recognises the long press first, act on it right away.
        conveyor.addEventListener('contextmenu', (e) => {
            if (!onPhone() || !e.target.closest('.record-card')) return;
            e.preventDefault();
            if (pressCard) firePress();
        });
    }

    // Local / Spotify chips only mean something once a Spotify playlist
    // exists; without one, don't leave the grid filtered to nothing.
    const hasSpotifyPlaylists = !!document.querySelector('.record-card[data-source="spotify"]');
    htmlEl.classList.toggle('m-has-spotify', hasSpotifyPlaylists);
    const dropDeadFilter = () => {
        if (!hasSpotifyPlaylists && onPhone() && roomCenter
            && roomCenter.dataset.activeSource === 'spotify' && typeof setSourceFilter === 'function') {
            setSourceFilter('all');
        }
    };
    // The saved filter is restored on DOMContentLoaded (by a listener added
    // earlier, so it runs first).
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dropDeadFilter);
    else dropDeadFilter();
    // A filter picked in landscape (where the chips always show) mustn't
    // leave the portrait Library empty with no chips to undo it.
    mq.addEventListener('change', () => { if (mq.matches) dropDeadFilter(); });

    // ---- Search tab: your library first, then YouTube. While the field is
    // empty: recent searches and your playlists. A pasted link offers to
    // import the playlist or add the song. Library hits play in place.
    const searchInput = document.getElementById('mSearchInput');
    const searchResultsEl = document.getElementById('mSearchResults');
    const searchClear = document.getElementById('mSearchClear');
    const searchStatus = document.getElementById('mSearchStatus');
    const announce = (text) => { if (searchStatus) searchStatus.textContent = text; };
    const RECENT_SEARCHES = 'mRecentSearches';
    const CLOCK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
    let pageResults = [];        // library hits for the current query
    let ytResults = [];          // YouTube hits for the current query
    let ytState = 'idle';        // idle | loading | done | error | limited
    let libDone = false;
    let pageSearchTimer = 0;
    let ytTimer = 0;
    let pageSearchSeq = 0;
    const ytCache = new Map();
    // What the rows on screen hold: a tap acts on what it shows, even while
    // a newer query is still on its way.
    let shownLib = [];
    let shownYt = [];
    let shownQuery = null;       // the query whose YouTube part is on screen

    // A re-render keeps keyboard / TalkBack focus on the same row where it
    // can, and in the results otherwise (not on <body>).
    const FOCUS_KEYS = ['lib', 'open', 'libMore', 'yt', 'add', 'ytMore', 'link', 'playlist', 'cloud', 'cloudDl', 'cloudMore', 'cloudAll'];
    const cssString = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
    function keepingFocus(render) {
        const el = document.activeElement;
        const had = !!searchResultsEl && !!el && searchResultsEl.contains(el);
        const key = had && el.dataset ? FOCUS_KEYS.find((k) => el.dataset[k] !== undefined) : null;
        // dataset names are camelCase, attributes kebab-case (cloudDl: data-cloud-dl)
        const attr = key ? 'data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) : '';
        // A Cloudflare row by its song: its index changes when the list does
        const sel = !key ? null
            : (el.dataset.cloudKey !== undefined ? `[${attr}][data-cloud-key="${cssString(el.dataset.cloudKey)}"]`
                : `[${attr}="${el.dataset[key]}"]`);
        render();
        if (!had || searchResultsEl.contains(document.activeElement)) return;
        const next = (sel && searchResultsEl.querySelector(sel)) || searchResultsEl;
        next.focus({ preventScroll: true });
    }

    function setResultsHtml(html) {
        if (!searchResultsEl) return;
        keepingFocus(() => { searchResultsEl.innerHTML = html; });
        shownLib = [];
        shownYt = [];
        shownQuery = null;
    }

    function searchHint(text) {
        setResultsHtml('<div class="m-search-hint">' + escapeHtml(text) + '</div>');
    }

    function loadRecentSearches() {
        try {
            const list = JSON.parse(localStorage.getItem(RECENT_SEARCHES) || '[]');
            return Array.isArray(list) ? list.filter((q) => typeof q === 'string' && q.trim()).slice(0, 8) : [];
        } catch (e) { return []; }
    }
    function saveRecentSearches(list) {
        try { localStorage.setItem(RECENT_SEARCHES, JSON.stringify(list.slice(0, 8))); } catch (e) {}
    }
    // Remembered once it led somewhere (a play, an open, Enter).
    function rememberSearch() {
        const q = searchInput ? searchInput.value.trim() : '';
        if (q.length < 2 || linkKind(q)) return;
        const list = loadRecentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase());
        list.unshift(q);
        saveRecentSearches(list);
    }

    // What kind of link was pasted (null: not a link)
    function linkKind(q) {
        if (!/^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be|open\.spotify\.com)\//i.test(q)) {
            return /^https?:\/\//i.test(q) ? 'other' : null;
        }
        const spotify = q.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?([a-z]+)\//i);
        if (spotify) {
            const type = spotify[1].toLowerCase();
            return type === 'playlist' || type === 'track' || type === 'album' ? 'spotify-' + type : 'spotify-other';
        }
        if (/open\.spotify\.com\//i.test(q)) return 'spotify-other';
        const video = /[?&]v=|youtu\.be\/|youtube\.com\/(shorts|live)\//i.test(q);
        const list = q.match(/[?&]list=([\w-]+)/);
        // A Mix (list=RD…) is made up on the fly: there's no list to import.
        // RDCLAK… are YouTube Music's curated playlists, which import fine.
        if (list && /^RD(?!CLAK)/.test(list[1])) return video ? 'youtube-video' : 'youtube-mix';
        if (list) return video ? 'youtube-both' : 'youtube-playlist';
        return video ? 'youtube-video' : 'other';
    }

    function playlistTileHtml(id) {
        const meta = playlistsMeta[id];
        const cover = safeUrl(playlistCover(id));
        const color = /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '#d4a574';
        const art = cover
            ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy">`
            : `<span class="m-rp-art-empty">${NOTE_ICON}</span>`;
        const active = id === String(activePlaylistId) ? ' is-active' : '';
        return `<button type="button" class="m-rp-tile${active}" data-playlist="${escapeHtml(id)}" style="--pl-color:${color}">
            <span class="m-rp-art">${art}</span>
            <span class="m-rp-name">${escapeHtml(meta.name || id)}</span>
        </button>`;
    }

    // The empty field: recent searches, then your playlists.
    function renderSearchHome() {
        if (!searchResultsEl) return;
        // Source = Cloudflare: the empty field lists those songs instead. Here
        // and not only in runPageSearch: the desktop Search page and playlist
        // repaints draw the empty field without it (cloud-music.js).
        if (window.cloudMusic && cloudMusic.searchActive()) {
            keepingFocus(() => cloudMusic.renderSearch('', searchResultsEl));
            return;
        }
        const recent = loadRecentSearches();
        let html = '';
        if (recent.length) {
            html += `<div class="m-search-section"><h2 class="m-search-heading">Recent searches</h2>
                <button type="button" class="m-search-clear-all" data-clear-recent>Clear</button></div>
                <ul class="m-recent-list">${recent.map((q, i) => `<li class="m-recent-row">
                    <button type="button" class="m-recent-q" data-recent="${i}">${CLOCK_ICON}<span>${escapeHtml(q)}</span></button>
                    <button type="button" class="m-recent-x" data-recent-x="${i}" aria-label="Remove “${escapeHtml(q)}” from recent searches">&times;</button>
                </li>`).join('')}</ul>`;
        }
        const ids = typeof playlistsMeta === 'object' && playlistsMeta ? Object.keys(playlistsMeta) : [];
        if (ids.length) {
            html += `<div class="m-search-section"><h2 class="m-search-heading">Your playlists</h2></div>
                <div class="m-search-browse">${ids.slice(0, 12).map(playlistTileHtml).join('')}</div>`;
        }
        setResultsHtml(html || '<div class="m-search-hint">Find any song across your playlists, or search YouTube.</div>');
    }
    // Renames, recolors and playlist switches repaint the tiles.
    const searchPrevCrateRecords = window.updateCrateRecords;
    if (typeof searchPrevCrateRecords === 'function') {
        window.updateCrateRecords = function () {
            const out = searchPrevCrateRecords.apply(this, arguments);
            if (searchInput && !searchInput.value.trim()) renderSearchHome();
            return out;
        };
    }

    const songFromYoutube = (r) => {
        const parsed = parseYoutubeResultTitle(r.title, r.channel);
        return { title: parsed.title || r.title, artist: parsed.artist || '', album: '', cover: safeUrl(r.thumbnail), youtube_id: r.videoId, mp3_url: '', spotify_id: '' };
    };

    function linkRowsHtml(q, kind) {
        const row = (action, title, sub, icon) => `<button type="button" class="m-search-link" data-link="${action}">
            <span class="m-search-link-ic">${icon}</span>
            <span class="m-search-link-text"><b>${title}</b><small>${sub}</small></span>
        </button>`;
        const importIc = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>';
        const addIc = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
        let html = '<div class="m-search-section"><h2 class="m-search-heading">That’s a link</h2></div>';
        if (kind === 'youtube-playlist' || kind === 'youtube-both') html += row('import-yt', 'Import this YouTube playlist', 'All its songs, into a new playlist', importIc);
        if (kind === 'youtube-video' || kind === 'youtube-both' || kind === 'spotify-track') html += row('add-song', 'Add this song', 'Check its title, then save it', addIc);
        if (kind === 'spotify-playlist') {
            html += spotifyOn ? row('import-sp', 'Import this Spotify playlist', 'All its songs, into a new playlist', importIc)
                : '<div class="m-search-hint m-search-hint-sm">Spotify playlists can’t be imported here. Copy the songs as a list: Library → + → Import a playlist → Paste a list.</div>';
        }
        const hint = (text) => `<div class="m-search-hint m-search-hint-sm">${text}</div>`;
        if (kind === 'youtube-mix') html += hint('YouTube Mixes can’t be imported: paste a regular playlist link, or search a song from it.');
        if (kind === 'spotify-album') html += hint('Spotify albums can’t be imported yet: paste a playlist link, or search the album’s songs.');
        if (kind === 'spotify-other') html += hint('Paste a Spotify playlist or song link, or search the song’s name.');
        if (kind === 'other') html += hint('Paste a YouTube or Spotify playlist link, or a song link.');
        return html;
    }

    function libraryHtml(q) {
        if (!pageResults.length) {
            return libDone ? `<div class="m-search-hint m-search-hint-sm">Nothing in your library matches “${escapeHtml(q)}”.</div>` : '';
        }
        // (The count shows on the desktop page only; the status line says it)
        const n = pageResults.length;
        return `<div class="m-search-section"><h2 class="m-search-heading">In your library</h2><span class="m-search-count" aria-hidden="true">${n === 1 ? '1 song' : n + (n >= 40 ? '+' : '') + ' songs'}</span></div>`
            + pageResults.map((r, i) => {
                const cover = safeUrl(r.cover);
                const coverHtml = cover
                    ? `<img class="search-result-cover" src="${escapeHtml(cover)}" alt="" loading="lazy">`
                    : `<div class="search-result-cover search-result-cover-empty">${NOTE_ICON}</div>`;
                const artist = r.artist ? `<span class="search-result-artist">${escapeHtml(r.artist)}</span>` : '';
                const color = /^#[0-9a-fA-F]{6}$/.test(r.playlistColor || '') ? r.playlistColor : '#d4a574';
                return `<div class="m-sr-row">
                    <button type="button" class="search-result" data-lib="${i}" aria-label="Play ${escapeHtml(r.title)}${r.artist ? ' by ' + escapeHtml(r.artist) : ''}">
                        ${coverHtml}
                        <span class="search-result-info">
                            <span class="search-result-title">${escapeHtml(r.title)}</span>
                            ${artist}
                        </span>
                    </button>
                    <button type="button" class="m-sr-open" data-open="${i}" style="--pl-color:${color}" aria-label="Open in ${escapeHtml(r.playlistName)}"><span class="search-result-pl">${escapeHtml(r.playlistName)}</span></button>
                    <button type="button" class="m-sr-more" data-lib-more="${i}" aria-label="More options for ${escapeHtml(r.title)}"></button>
                </div>`;
            }).join('');
    }

    function youtubeHtml() {
        let html = '<div class="m-search-section"><h2 class="m-search-heading">From YouTube</h2></div>';
        const hint = (text) => `<div class="m-search-hint m-search-hint-sm">${text}</div>`;
        if (ytState === 'limited') return html + hint('Searching too fast: wait a few seconds.');
        if (ytState === 'error') return html + hint('YouTube search failed. Try again in a moment.');
        if (ytState !== 'done') return html + hint('Searching YouTube…');
        if (!ytResults.length) return html + hint('No YouTube matches.');
        return html + ytResults.map((r, i) => {
            const song = songFromYoutube(r);
            const thumb = safeUrl(r.thumbnail);
            return `<div class="m-sr-row">
                <button type="button" class="search-result" data-yt="${i}" aria-label="Preview ${escapeHtml(song.title)}${song.artist ? ' by ' + escapeHtml(song.artist) : ''}">
                    ${thumb ? `<img class="search-result-cover" src="${escapeHtml(thumb)}" alt="" loading="lazy">` : `<div class="search-result-cover search-result-cover-empty">${NOTE_ICON}</div>`}
                    <span class="search-result-info">
                        <span class="search-result-title">${escapeHtml(song.title)}</span>
                        <span class="search-result-artist">${escapeHtml(song.artist || r.channel || '')}</span>
                    </span>
                </button>
                <button type="button" class="m-sr-add" data-add="${i}" aria-label="Add ${escapeHtml(song.title)} to a playlist">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                </button>
                <button type="button" class="m-sr-more" data-yt-more="${i}" aria-label="More options for ${escapeHtml(song.title)}"></button>
            </div>`;
        }).join('');
    }

    // The library part renders once per query; YouTube's loading and
    // answer only redraw their own part, so the library rows (and focus on
    // them) stay put.
    function renderSearchResults(q, youtubeOnly) {
        if (!searchResultsEl) return;
        const kind = linkKind(q);
        if (kind) {
            setResultsHtml(linkRowsHtml(q, kind));
            return;
        }
        const ytBox = searchResultsEl.querySelector('.m-sr-yt');
        if (youtubeOnly && ytBox && shownQuery === q) {
            keepingFocus(() => { ytBox.innerHTML = youtubeHtml(); });
            shownYt = ytState === 'done' ? ytResults : [];
            return;
        }
        const lib = libraryHtml(q);
        if (!lib && q.length < 3) {
            setResultsHtml(`<div class="m-search-hint">No songs in your library match “${escapeHtml(q)}”.</div>`);
            return;
        }
        keepingFocus(() => {
            searchResultsEl.innerHTML = `<div class="m-sr-lib">${lib}</div>`
                + (q.length >= 3 ? `<div class="m-sr-yt">${youtubeHtml()}</div>` : '');
        });
        shownLib = pageResults;
        shownYt = ytState === 'done' ? ytResults : [];
        shownQuery = q.length >= 3 ? q : null;
    }

    const songCount = (n, where) => (n === 1 ? '1 song' : n + ' songs') + where;
    // For screen readers once both parts are in. withLibrary: YouTube got
    // there first, so the library count hasn't been said yet.
    function announceTotals(withLibrary) {
        const lib = pageResults.length;
        let yt = '';
        if (ytState === 'limited') yt = 'YouTube search is busy. Wait a few seconds.';
        else if (ytState === 'error') yt = 'YouTube search failed';
        else if (ytResults.length) yt = lib ? ytResults.length + ' more from YouTube' : songCount(ytResults.length, ' from YouTube');
        else if (!lib) yt = 'No songs found';
        // (library hits and nothing from YouTube: the library count stands)
        const text = [withLibrary && lib ? songCount(lib, ' in your library') : '', yt].filter(Boolean).join('. ');
        if (text) announce(text);
    }

    function runPageSearch() {
        if (!searchInput) return;
        const q = searchInput.value.trim();
        if (searchClear) searchClear.hidden = !searchInput.value;
        try { sessionStorage.setItem('mSearchQuery', searchInput.value); } catch (e) {}
        clearTimeout(pageSearchTimer);
        clearTimeout(ytTimer);
        const seq = ++pageSearchSeq;
        pageResults = [];
        ytResults = [];
        libDone = false;
        ytState = 'idle';
        // Source = Cloudflare: search your own files instead (cloud-music.js).
        // A pasted YouTube or Spotify link still adds or imports as usual.
        if (window.cloudMusic && cloudMusic.searchActive() && !linkKind(q)) {
            keepingFocus(() => cloudMusic.renderSearch(q, searchResultsEl, announce));
            return;
        }
        if (!q) {
            renderSearchHome();
            return;
        }
        if (linkKind(q)) {
            renderSearchResults(q);
            announce('Link found');
            return;
        }
        if (q.length < 2) {
            searchHint('Keep typing…');
            return;
        }
        const withYoutube = q.length >= 3;
        pageSearchTimer = setTimeout(async () => {
            try {
                const list = await fetchLibrarySearch(q);
                if (seq !== pageSearchSeq) return;
                pageResults = list;
                libDone = true;
                renderSearchResults(q);
                const ytIn = ytState === 'done' || ytState === 'limited' || ytState === 'error';
                if (withYoutube && ytIn) announceTotals(true);
                else if (list.length) announce(songCount(list.length, ' in your library'));
                else announce(withYoutube ? 'No songs in your library' : 'No songs found');
            } catch (e) {
                if (seq === pageSearchSeq) {
                    searchHint('Search failed. Check your connection and try again.');
                    announce('Search failed');
                }
            }
        }, 220);
        if (withYoutube) {
            // YouTube once the typing settles (and once per query)
            ytTimer = setTimeout(async () => {
                const cacheKey = q.toLowerCase();
                if (ytCache.has(cacheKey)) {
                    ytResults = ytCache.get(cacheKey);
                    ytState = 'done';
                } else {
                    ytState = 'loading';
                    if (libDone) renderSearchResults(q, true);
                    let data = null;
                    try {
                        data = await postJsonRetrying('/search-youtube', { query: q }, { retries: 0 });
                    } catch (e) { /* below */ }
                    if (seq !== pageSearchSeq) return;
                    if (data && data.rateLimited) ytState = 'limited';
                    else if (!data || !data.success) ytState = data && data.error && /no results|not found/i.test(data.error) ? 'done' : 'error';
                    else {
                        ytResults = Array.isArray(data.results) ? data.results.filter((r) => r && r.videoId).slice(0, 6) : [];
                        ytCache.set(cacheKey, ytResults);
                        ytState = 'done';
                    }
                }
                if (seq === pageSearchSeq && libDone) {
                    renderSearchResults(q, true);
                    announceTotals();
                }
            }, 650);
        }
    }

    // A hit plays where you are: from the list on screen when it's in it
    // (so it's never a preview whose + would save a second copy), otherwise
    // on its own (like Jump back in).
    function playInPlace(song) {
        noteUserSongAsk();
        const key = songPlayKey(song);
        const idx = songsData.findIndex((s) => songPlayKey(s) === key);
        if (idx < 0) playRadioSong(song);
        else if (idx === currentSongIndex && !currentRadioSong && !currentRowUnloaded) playSongSource(songsData[idx], false);
        else switchSong(idx);
    }

    // Import / add from a pasted link: the right sheet, filled in.
    function actOnLink(action, q) {
        if (action === 'import-yt' || action === 'import-sp') {
            window.showSpotifyImportModal();
            setImportTab(action === 'import-yt' ? 'youtube' : 'spotify');
            const field = document.getElementById(action === 'import-yt' ? 'youtubeImportUrl' : 'spotifyImportUrl');
            if (field) field.value = q;
            if (action === 'import-yt' && typeof fetchYoutubePlaylist === 'function') fetchYoutubePlaylist();
            if (action === 'import-sp' && typeof fetchSpotifyPlaylistUrl === 'function') fetchSpotifyPlaylistUrl();
        } else if (action === 'add-song') {
            window.showAddSongModal();
            const field = document.getElementById('addSongSearch');
            if (field) {
                field.value = q;
                const sheet = document.getElementById('addSongModal');
                if (sheet) sheet.classList.add('m-add-searching'); // the rows make way, as when typing
                if (typeof runAddSongSearch === 'function') runAddSongSearch();
            }
        }
    }

    if (searchInput) {
        searchInput.addEventListener('input', runPageSearch);
        searchInput.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            // A Cloudflare filter isn't a search to come back to (cloud-music.js)
            if (!(window.cloudMusic && cloudMusic.searchActive())) rememberSearch();
            // Done typing: drop the keyboard (the desktop page keeps focus
            // in the field; arrow down goes into the results)
            if (!htmlEl.classList.contains('dv2')) searchInput.blur();
        });
        let savedQuery = '';
        try { savedQuery = sessionStorage.getItem('mSearchQuery') || ''; } catch (e) {}
        searchInput.value = savedQuery;
        runPageSearch();
    }
    if (searchClear) {
        searchClear.addEventListener('click', () => {
            searchInput.value = '';
            runPageSearch();
            searchInput.focus();
        });
    }
    if (searchResultsEl) {
        searchResultsEl.addEventListener('click', (e) => {
            const q = searchInput ? searchInput.value.trim() : '';
            const t = e.target.closest('[data-lib], [data-open], [data-lib-more], [data-yt], [data-add], [data-yt-more], [data-recent], [data-recent-x], [data-clear-recent], [data-playlist], [data-link]');
            if (!t) return;
            const d = t.dataset;
            // A row's ⋯: queue it, like it (and a YouTube one: add it to a
            // playlist), from the rows as they are on screen. The phone
            // keyboard would cover the sheet.
            if (d.libMore !== undefined || d.ytMore !== undefined) {
                if (searchInput && document.activeElement === searchInput) searchInput.blur();
                if (d.libMore !== undefined) showLooseSongMenu(t, shownLib, parseInt(d.libMore, 10));
                else showLooseSongMenu(t, shownYt.map(songFromYoutube), parseInt(d.ytMore, 10));
                return;
            }
            if (d.lib !== undefined || d.open !== undefined) {
                const hit = shownLib[parseInt(d.lib !== undefined ? d.lib : d.open, 10)];
                if (!hit) return;
                rememberSearch();
                if (searchInput) searchInput.blur();
                if (d.lib !== undefined) playInPlace(hit);
                else playSearchHit(hit); // open its playlist at the song
            } else if (d.yt !== undefined || d.add !== undefined) {
                const r = shownYt[parseInt(d.yt !== undefined ? d.yt : d.add, 10)];
                if (!r) return;
                rememberSearch();
                if (searchInput) searchInput.blur();
                if (d.yt !== undefined) playInPlace(songFromYoutube(r)); // a preview
                else window.mShowAddToSheet(songFromYoutube(r), d.add);
            } else if (d.recent !== undefined) {
                const recent = loadRecentSearches()[parseInt(d.recent, 10)];
                if (!recent || !searchInput) return;
                searchInput.value = recent;
                runPageSearch();
            } else if (d.recentX !== undefined) {
                const i = parseInt(d.recentX, 10);
                const list = loadRecentSearches();
                list.splice(i, 1);
                saveRecentSearches(list);
                renderSearchHome();
                // The next × (not the field: that would pop the keyboard).
                const xs = searchResultsEl.querySelectorAll('.m-recent-x');
                (xs[Math.min(i, xs.length - 1)] || searchResultsEl).focus({ preventScroll: true });
            } else if (d.clearRecent !== undefined) {
                saveRecentSearches([]);
                renderSearchHome();
                searchResultsEl.focus({ preventScroll: true });
            } else if (d.playlist !== undefined) {
                window.selectPlaylistFromCrate(d.playlist);
            } else if (d.link !== undefined) {
                actOnLink(d.link, q);
            }
        });
    }

    // "Add to playlist" for a song found on YouTube (not in the library yet)
    const addToSheet = document.getElementById('mAddToSheet');
    let addToSong = null;
    let addToOpener = null;      // the + it came from (its data-add), for focus
    let addToPick = null;        // picker mode (Add songs' "To"): called with the id
    let addToReturn = null;      // where focus goes back to in picker mode
    // opts.pick turns it into a playlist picker: no song, opts.current marked.
    window.mShowAddToSheet = function (song, opener, opts) {
        const pick = opts && typeof opts.pick === 'function' ? opts.pick : null;
        if (!addToSheet || (!song && !pick)) return;
        addToSong = pick ? null : song;
        addToPick = pick;
        addToReturn = pick && opts.returnFocus ? opts.returnFocus : null;
        addToOpener = opener === undefined || opener === null ? null : String(opener);
        const heading = document.getElementById('mAddToTitle');
        if (heading) heading.textContent = pick ? (opts.title || 'Choose a playlist') : 'Add to playlist';
        const list = addToSheet.querySelector('.m-addto-list');
        const title = addToSheet.querySelector('.m-addto-song');
        if (title) {
            title.hidden = !!pick;
            if (!pick) title.textContent = song.artist ? `${song.title} · ${song.artist}` : song.title;
        }
        const current = pick && opts.current !== undefined ? String(opts.current) : null;
        if (list) {
            list.innerHTML = Object.keys(playlistsMeta).map((id) => {
                const meta = playlistsMeta[id];
                const thumb = safeUrl(playlistThumbUrl(id));
                const color = /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '#d4a574';
                const count = meta.songCount || 0;
                const here = id === current ? ' aria-current="true"' : '';
                return `<button type="button" class="m-sheet-row m-sheet-compact m-addto-row${here ? ' is-current' : ''}" data-addto="${escapeHtml(id)}"${here}>
                    <span class="send-menu-pick-art" aria-hidden="true" style="--pl-color:${color}">${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy">` : '&#9834;'}</span>
                    <span class="m-sheet-text"><b>${escapeHtml(meta.name)}</b><small>${count} ${count === 1 ? 'song' : 'songs'}</small></span>
                </button>`;
            }).join('') || '<p class="m-sleep-status">Make a playlist first (Library → +).</p>';
        }
        addToSheet.classList.add('active');
        const first = addToSheet.querySelector('.m-addto-row.is-current') || addToSheet.querySelector('.m-addto-row');
        if (first) first.focus({ preventScroll: true });
    };
    window.mHideAddToSheet = function () {
        if (!addToSheet) return;
        const hadFocus = addToSheet.contains(document.activeElement);
        addToSheet.classList.remove('active');
        if (addToReturn) {
            // Picker mode: back to its button (its sheet is still open below)
            if (hadFocus) addToReturn.focus({ preventScroll: true });
            addToReturn = null;
            addToPick = null;
            return;
        }
        if (hadFocus && searchResultsEl && !document.querySelector('.add-song-modal.active')) {
            const back = addToOpener !== null ? searchResultsEl.querySelector(`[data-add="${addToOpener}"]`) : null;
            (back || searchResultsEl).focus({ preventScroll: true });
        }
    };
    wrapModalPair('mShowAddToSheet', 'mHideAddToSheet', 'addTo');

    // Resolves to 'added', 'already' or false (failed; it said so).
    // opts.quiet: no "Added to" toast (the Add songs sheet ticks the row).
    async function addFoundSong(id, song, opts) {
        const meta = playlistsMeta[id];
        if (!meta || !song) return false;
        const genAt = viewGen;
        let res = null;
        writeBegin(id);
        try {
            res = await saveMusicRequest({ action: 'addBatch', playlist: id, songs: [song] });
        } catch (e) { /* below */ }
        writeEnd(id);
        if (!res || !res.success) {
            window.mToast(res && res.error ? `Couldn't add it: ${res.error}` : 'Couldn\'t add it. Check your connection and try again.');
            return false;
        }
        if (!res.added) {
            window.mToast(`Already in ${meta.name}`);
            return 'already';
        }
        meta.songCount = (meta.songCount || 0) + res.added;
        setCrateCardCount(id, meta.songCount);
        if (id === 'favorites') {
            favoriteKeys.add(songPlayKey(song));
            updateFavoriteHearts();
        }
        joinList(id, song, { genAt });
        if (!(opts && opts.quiet)) window.mToast(`Added to ${meta.name}`);
        return 'added';
    }

    if (addToSheet) {
        addToSheet.addEventListener('click', (e) => {
            if (e.target.closest('[data-m-addto-close]')) {
                window.mHideAddToSheet();
                return;
            }
            const row = e.target.closest('[data-addto]');
            if (!row) return;
            if (addToPick) {
                const pick = addToPick;
                addToPick = null;
                window.mHideAddToSheet();
                pick(row.dataset.addto);
                return;
            }
            if (!addToSong) return;
            const song = addToSong;
            addToSong = null; // one add per open
            window.mHideAddToSheet();
            addFoundSong(row.dataset.addto, song);
        });
    }

    // ---- Add songs (portrait phones): a "To" line naming the playlist the
    // songs go to (the open one to start with; a picker changes it without
    // opening another), results that add on a tap and keep the sheet open
    // for the next one, and rows for an import, files and a cover photo.
    // The setup wizard keeps its search-tap-play first song.
    const addSongModal = document.getElementById('addSongModal');
    const addSongSearch = document.getElementById('addSongSearch');
    const addToBtn = document.getElementById('mAddToBtn');
    const addToNameEl = document.getElementById('mAddToName');
    let addTarget = null;
    let addWizard = false;

    // The playlist on screen (or, off it, the playing one), else Favorites
    // (made on the first add if missing)
    function defaultAddTarget() {
        const id = String(listId());
        if (playlistsMeta[id]) return id;
        return playlistsMeta.favorites ? 'favorites' : (Object.keys(playlistsMeta)[0] || 'favorites');
    }
    const currentAddTarget = () => addTarget || defaultAddTarget();

    function renderAddTarget() {
        const meta = playlistsMeta[currentAddTarget()];
        if (addToNameEl) addToNameEl.textContent = meta ? meta.name : 'Favorites';
    }

    const shownAddSong = window.showAddSongModal;
    window.showAddSongModal = function (opts) {
        addWizard = !!(opts && opts.wizard);
        addTarget = defaultAddTarget();
        renderAddTarget();
        if (addSongModal) addSongModal.classList.remove('m-add-searching');
        return shownAddSong.apply(this, arguments);
    };

    // The rows make way for results while there's a search
    if (addSongSearch && addSongModal) {
        addSongSearch.addEventListener('input', () => {
            addSongModal.classList.toggle('m-add-searching', addSongSearch.value.trim() !== '');
        });
    }

    // Where the phone's file pick goes (handleAudioUpload asks); the wizard's
    // pick takes the same visible batch path, untargeted
    window.mAddSheetOnPhone = () => onPhone() && !!addSongModal && addSongModal.classList.contains('active');
    window.mCurrentAddTarget = () => (window.mAddSheetOnPhone() && !addWizard ? currentAddTarget() : undefined);

    // Favorites before it exists (a new account): 'add' creates it
    async function addSongTo(id, song) {
        if (playlistsMeta[id]) return addFoundSong(id, song, { quiet: true });
        const genAt = viewGen;
        let res = null;
        writeBegin(id);
        try {
            res = await saveMusicRequest({ action: 'add', song, playlist: id });
        } catch (e) { /* below */ }
        writeEnd(id);
        if (!res || !res.success) {
            window.mToast(res && res.error ? `Couldn't add it: ${res.error}` : 'Couldn\'t add it. Check your connection and try again.');
            return false;
        }
        if (id === 'favorites') {
            favoriteKeys.add(songPlayKey(song));
            updateFavoriteHearts();
        }
        joinList(id, song, { genAt });
        return 'added';
    }

    const origPickAdd = window.pickAddSearchResult;
    window.pickAddSearchResult = async function (index) {
        if (!onPhone() || addWizard || !addSongModal || !addSongModal.classList.contains('active')) {
            return origPickAdd.apply(this, arguments);
        }
        const r = addSearchResults[index];
        const row = document.querySelector(`#addSongSearchResults [data-add-i="${index}"]`);
        // aria-disabled, not disabled: the row keeps keyboard/TalkBack focus
        if (!r || !r.videoId || !row || row.getAttribute('aria-disabled') === 'true') return;
        row.setAttribute('aria-disabled', 'true');
        row.classList.add('adding');
        const parsed = parseYoutubeResultTitle(r.title, r.channel);
        const song = { title: parsed.title || r.title, artist: parsed.artist, album: '', cover: safeUrl(r.thumbnail), youtube_id: r.videoId, mp3_url: '', spotify_id: '' };
        const out = await addSongTo(currentAddTarget(), song);
        row.classList.remove('adding');
        if (out) {
            row.classList.add('is-added'); // stays aria-disabled: one add per result
            row.setAttribute('aria-label', `${song.title}: ${out === 'already' ? 'already there' : 'added'}`);
            const meta = playlistsMeta[currentAddTarget()];
            const said = document.getElementById('mAddStatus');
            if (said) said.textContent = `${out === 'already' ? 'Already in' : 'Added to'} ${meta ? meta.name : 'Favorites'}`;
        } else {
            row.removeAttribute('aria-disabled');
        }
    };

    // The manual form (a pasted song link lands there too) adds to the To
    // playlist as well, and the sheet stays for the next song
    const origSaveAndPlay = window.saveAndPlaySong;
    window.saveAndPlaySong = async function (song) {
        if (!onPhone() || addWizard || !addSongModal || !addSongModal.classList.contains('active')) {
            return origSaveAndPlay.apply(this, arguments);
        }
        const target = currentAddTarget();
        const out = await addSongTo(target, Object.assign({ spotify_id: '' }, song));
        if (!out) return false;
        const meta = playlistsMeta[target];
        // ("Already in …" was said on the way)
        if (out === 'added') window.mToast(`Added to ${meta ? meta.name : 'Favorites'}`);
        const form = document.getElementById('addSongForm');
        if (form) form.reset();
        lastFetchedYtId = ''; // the same link pasted again fills the form again
        const manual = document.getElementById('addSongManualDetails');
        if (manual) manual.open = false;
        if (addSongSearch) {
            addSongSearch.value = '';
            addSongModal.classList.remove('m-add-searching');
        }
        renderAddSearchResults(null);
        return true;
    };

    if (addToBtn) {
        addToBtn.addEventListener('click', () => {
            window.mShowAddToSheet(null, null, {
                title: 'Add songs to',
                current: currentAddTarget(),
                returnFocus: addToBtn,
                pick: (id) => {
                    addTarget = id;
                    renderAddTarget();
                },
            });
        });
    }

    if (addSongModal) {
        addSongModal.addEventListener('click', (e) => {
            const row = e.target.closest('[data-m-addsong]');
            if (!row) return;
            const what = row.dataset.mAddsong;
            if (what === 'import') {
                // Into whatever "To" names (a playlist that doesn't exist yet,
                // e.g. Favorites on a new account: a new one)
                const t = String(currentAddTarget());
                window.hideAddSongModal();
                window.showSpotifyImportModal(playlistsMeta[t] ? { into: 'current', playlist: t } : { into: 'new' });
            } else if (what === 'files') {
                // Inside the tap (a file picker needs it); the sheet stays
                // until the files are picked
                const input = document.getElementById('addSongFile');
                if (input) {
                    input.value = '';
                    input.click();
                }
            } else if (what === 'snap') {
                window.mScanTarget = currentAddTarget();
                window.showScanModal(); // over this sheet: back returns here
                const cam = document.getElementById('scanCameraInput');
                if (cam) {
                    cam.value = '';
                    cam.click();
                }
            }
        });
    }

    // ============================================================
    // Playlist screen (portrait): the whole sidebar scrolls under a compact
    // top bar (back, the title once the big one has scrolled away, find, ⋯),
    // the action row, find, the ⋯ menu and reorder mode. Find, the menu and
    // reorder are history layers, so back closes them first.
    // ============================================================
    const plSidebar = document.getElementById('musicSidebar');
    const plBar = document.getElementById('mPlBar');
    const plBarTitle = document.getElementById('mPlBarTitle');
    const plTitle = document.getElementById('playlistTitle');
    const plFind = document.getElementById('mPlFind');
    const plSheet = document.getElementById('mPlaylistSheet');
    const musicSection = document.getElementById('music-section');
    let reordering = false; // reorder mode (below); the bar then says so

    // The bar's title and the menu's heading follow the playlist's name
    // (switches and renames both rewrite #playlistTitle).
    function syncPlTitle() {
        const name = plTitle ? plTitle.textContent.trim() : '';
        if (plBarTitle && !reordering) plBarTitle.textContent = name;
        const sheetTitle = document.getElementById('mPlaylistSheetTitle');
        if (sheetTitle) sheetTitle.textContent = name || 'Playlist';
    }
    if (plTitle) {
        new MutationObserver(syncPlTitle).observe(plTitle, { childList: true, characterData: true, subtree: true });
    }

    // The screen takes on the playlist's colour at the top.
    function syncPlColor() {
        if (!musicSection) return;
        const meta = typeof playlistsMeta === 'object' && playlistsMeta ? playlistsMeta[listId()] : null;
        const color = meta && /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '';
        if (color) musicSection.style.setProperty('--pl-color', color);
        else musicSection.style.removeProperty('--pl-color');
    }

    // An empty playlist leads with its empty card: Play, shuffle and find step
    // aside. Also which list the screen shows: one that isn't playing
    // (m-pl-viewing: Play reads Play), still loading (m-pl-loading).
    function syncPlEmpty() {
        if (!plSidebar) return;
        const list = listSongs();
        plSidebar.classList.toggle('m-pl-empty', !listLoading() && (!Array.isArray(list) || list.length === 0));
        plSidebar.classList.toggle('m-pl-viewing', !listIsPlaying());
        plSidebar.classList.toggle('m-pl-loading', listLoading());
    }

    // A view change (see viewChanged at the top): the screen's colour and
    // classes, and the playlist its history entry records.
    viewChangedHook = function () {
        syncPlColor();
        syncPlEmpty();
        syncPlaylistLayerMeta();
    };

    // The bar gets a background once content slides under it, and the title
    // once the big one has scrolled past it.
    let plScrollFrame = 0;
    function syncPlScroll() {
        plScrollFrame = 0;
        if (!plSidebar || !plBar) return;
        plSidebar.classList.toggle('m-pl-raised', plSidebar.scrollTop > 2);
        const titled = !!plTitle && plTitle.getBoundingClientRect().bottom <= plBar.getBoundingClientRect().bottom;
        plSidebar.classList.toggle('m-pl-titled', titled);
    }
    if (plSidebar) {
        plSidebar.addEventListener('scroll', () => {
            if (!plScrollFrame) plScrollFrame = requestAnimationFrame(syncPlScroll);
        }, { passive: true });
    }

    function plScreenShown() {
        // Every visit starts at the top (the same playlist opens without a
        // reload, so nothing else resets it).
        if (plSidebar && onPhone()) plSidebar.scrollTop = 0;
        syncPlTitle();
        syncPlColor();
        syncPlEmpty();
        syncPlScroll();
    }
    if (playerView) {
        new MutationObserver(() => { if (playerViewActive()) plScreenShown(); })
            .observe(playerView, { attributes: true, attributeFilter: ['class'] });
    }
    // Song adds/removes and playlist switches rebuild the list; switches and
    // edits (name, colour) also refresh the crate records.
    const plPrevRebuild = window.rebuildSongList;
    window.rebuildSongList = function () {
        const out = plPrevRebuild.apply(this, arguments);
        syncPlEmpty();
        // Fewer than two songs left on screen: nothing to reorder.
        if (reordering && listSongs().length < 2) {
            if (topLayerIs('reorder')) backOneLayer(); else exitReorder();
        }
        return out;
    };
    const plPrevCrateRecords = window.updateCrateRecords;
    window.updateCrateRecords = function () {
        const out = plPrevCrateRecords.apply(this, arguments);
        syncPlColor();
        return out;
    };
    plScreenShown();

    const plBack = document.getElementById('mPlBack');
    if (plBack) plBack.addEventListener('click', () => window.showPlaylistPicker());
    const plAdd = document.getElementById('mPlAdd');
    if (plAdd) plAdd.addEventListener('click', () => window.showAddSongModal());

    // ---- Find: the field shows under the header; back closes it (and clears it).
    const findOpen = () => !!plSidebar && plSidebar.classList.contains('m-find-open');
    function closeFind() {
        if (!plSidebar) return;
        plSidebar.classList.remove('m-find-open');
        if (plFind) plFind.setAttribute('aria-expanded', 'false');
        if (filterInput) {
            if (filterInput.value) {
                filterInput.value = '';
                applyRowFilter();
            }
            if (document.activeElement === filterInput) filterInput.blur();
        }
    }
    function openFind() {
        if (!plSidebar || !filterInput) return;
        plSidebar.classList.add('m-find-open');
        if (plFind) plFind.setAttribute('aria-expanded', 'true');
        plSidebar.scrollTop = 0;
        filterInput.focus(); // synchronously, so iOS raises the keyboard
        openLayer('find', closeFind);
    }
    if (plFind) {
        plFind.addEventListener('click', () => {
            if (!findOpen()) openFind();
            else if (topLayerIs('find')) backOneLayer();
            else closeFind();
        });
    }

    // ---- Reorder mode: handles appear, the ⋯ and hearts go, taps don't play.
    function exitReorder() {
        const hadDoneFocus = document.activeElement && document.activeElement.id === 'mPlDone';
        reordering = false;
        if (plSidebar) plSidebar.classList.remove('m-reordering');
        syncPlTitle();
        // Done hides itself: keep keyboard focus in the bar.
        if (hadDoneFocus || document.activeElement === document.body) {
            const more = document.getElementById('mPlMore');
            if (more && hadDoneFocus) more.focus({ preventScroll: true });
        }
    }
    function enterReorder() {
        // Converges like switchTab: wait for a closing sheet, and close find first.
        if (pendingBack) {
            afterBack.push(enterReorder);
            return;
        }
        if (topLayerIs('find')) {
            afterBack.push(enterReorder);
            backOneLayer();
            return;
        }
        if (!plSidebar || reordering || listLoading() || listSongs().length < 2) return;
        reordering = true;
        const a = document.activeElement;
        const focusWasInBar = !a || a === document.body || (plBar && plBar.contains(a)) || (plSheet && plSheet.contains(a));
        plSidebar.classList.add('m-reordering');
        if (plBarTitle) plBarTitle.textContent = 'Reorder songs';
        // The ⋯ hides in reorder mode: hand keyboard focus to Done.
        const done = document.getElementById('mPlDone');
        if (done && focusWasInBar) done.focus({ preventScroll: true });
        openLayer('reorder', exitReorder);
    }
    const plDone = document.getElementById('mPlDone');
    if (plDone) {
        plDone.addEventListener('click', () => {
            if (topLayerIs('reorder')) backOneLayer();
            else exitReorder();
        });
    }
    const songListEl = document.getElementById('songList');
    if (songListEl) {
        songListEl.addEventListener('click', (e) => {
            if (!reordering || e.target.closest('.song-drag-handle, .song-list-empty')) return;
            e.preventDefault();
            e.stopPropagation();
        }, true);
    }

    // ---- The ⋯ playlist menu
    const plRow = (key) => (plSheet ? plSheet.querySelector(`[data-m-pl="${key}"]`) : null);
    let plDeleteTimer = 0;
    function disarmPlDelete() {
        clearTimeout(plDeleteTimer);
        const r = plRow('delete');
        if (!r) return;
        r.classList.remove('m-confirm-armed');
        r.disabled = false;
        r.querySelector('b').textContent = 'Delete playlist';
    }
    function syncPlSheet() {
        // The list on screen (none while it loads)
        const list = listSongs();
        const count = list.length;
        const reorderRow = plRow('reorder');
        if (reorderRow) reorderRow.hidden = count < 2;
        const queueSub = document.getElementById('mPlSheetQueueSub');
        const queued = typeof playQueue !== 'undefined' && Array.isArray(playQueue) ? playQueue.length : 0;
        if (queueSub) queueSub.textContent = queued ? (queued === 1 ? '1 song queued' : queued + ' songs queued') : 'Nothing queued';
        // Offline only works for uploaded and Cloudflare songs (YouTube and Spotify always stream).
        const offlineRow = plRow('offline');
        if (offlineRow) {
            const saved = getOfflinePlaylists().includes(listId());
            const offlinable = count > 0 && list.some(songCanBeOffline);
            const saving = typeof offlineSaving !== 'undefined' && offlineSaving;
            offlineRow.hidden = !('caches' in window) || !(saved || offlinable || saving);
            offlineRow.disabled = saving;
            offlineRow.querySelector('b').textContent = saving ? 'Saving for offline…' : (saved ? 'Remove download' : 'Save for offline');
            const sub = document.getElementById('mPlSheetOfflineSub');
            const cloud = offlineCloudKeys(list).length > 0;
            const uploads = list.some((s) => s.mp3_url && s.mp3_url.startsWith('/media/'));
            if (sub) sub.textContent = saved ? (offlineMissing(list) ? 'Some songs are no longer on this phone' : 'Saved on this phone')
                : (cloud ? (uploads ? 'Keep its uploads and Cloudflare songs' : 'Keep its Cloudflare songs here') : 'Keep the uploaded songs on this phone');
        }
        disarmPlDelete();
    }
    window.mShowPlaylistSheet = function () {
        if (!plSheet) return;
        syncPlSheet();
        plSheet.classList.add('active');
        const first = plSheet.querySelector('.m-sheet-row:not([hidden])');
        if (first) first.focus({ preventScroll: true });
    };
    window.mHidePlaylistSheet = function () {
        if (!plSheet) return;
        const hadFocus = plSheet.contains(document.activeElement);
        plSheet.classList.remove('active');
        disarmPlDelete();
        if (hadFocus && !document.querySelector('.add-song-modal.active')) {
            const more = document.getElementById('mPlMore');
            if (more) more.focus({ preventScroll: true });
        }
    };
    wrapModalPair('mShowPlaylistSheet', 'mHidePlaylistSheet', 'playlistMenu');
    const plMore = document.getElementById('mPlMore');
    if (plMore) plMore.addEventListener('click', () => window.mShowPlaylistSheet());

    // Share: the playlist's link (the server returns the existing one or
    // makes one — asking every time means a link stopped elsewhere is never
    // handed out); the phone's share sheet when there is one, else the clipboard.
    async function sharePlaylistLink(id) {
        const meta = playlistsMeta[id];
        if (!meta) return;
        let url = '';
        try {
            const res = await fetch('/save-music', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'share', playlist: id })
            });
            const d = await res.json();
            if (d && d.success && d.url) {
                url = d.url;
                if (typeof shareTokens === 'object' && shareTokens) shareTokens[id] = url;
            }
        } catch (e) { /* handled below */ }
        if (!url) {
            window.mToast('Couldn\'t make a share link. Try again.');
            return;
        }
        if (navigator.share) {
            try {
                await navigator.share({ title: meta.name, url });
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return; // the user closed the share sheet
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            window.mToast('Link copied');
        } catch (e) {
            window.mToast(url);
        }
    }

    async function offlineFromMenu() {
        const id = listId();
        const songs = listSongs(); // the playlist being saved, whatever is on screen when it ends
        const wasSaved = getOfflinePlaylists().includes(id);
        if (!wasSaved) window.mToast('Saving for offline…');
        await toggleOfflinePlaylist();
        const nowSaved = getOfflinePlaylists().includes(id);
        if (nowSaved !== wasSaved) {
            window.mToast(nowSaved ? 'Saved for offline'
                : (offlineCloudKeys(songs).some(k => cloudMusic.isKept(k)) ? 'Download removed. Its Cloudflare songs stay on this phone (Settings → Source).' : 'Download removed'));
        }
    }

    if (plSheet) {
        plSheet.addEventListener('click', (e) => {
            if (e.target.closest('[data-m-pl-close]')) {
                window.mHidePlaylistSheet();
                return;
            }
            const row = e.target.closest('[data-m-pl]');
            if (!row || row.disabled) return;
            const id = String(listId()); // the playlist on screen
            const action = row.dataset.mPl;
            if (action === 'delete') {
                // Two taps: the first arms the row for a few seconds.
                if (!row.classList.contains('m-confirm-armed')) {
                    row.classList.add('m-confirm-armed');
                    row.querySelector('b').textContent = 'Tap again to delete';
                    clearTimeout(plDeleteTimer);
                    plDeleteTimer = setTimeout(disarmPlDelete, 3500);
                    return;
                }
                clearTimeout(plDeleteTimer);
                row.disabled = true;
                row.querySelector('b').textContent = 'Deleting…';
                // The playing playlist reloads on success (the sheet's history
                // entry is dropped by adoptHistory); one that's only shown goes
                // in place, so what plays plays on. On failure it says why.
                const inPlace = () => {
                    if (id === String(activePlaylistId)) return false;
                    const meta = playlistsMeta[id];
                    const name = meta ? meta.name : 'the playlist';
                    forgetPlaylist(id);
                    leaveViewedPlaylist(id);
                    window.mToast(`Deleted “${name}”`);
                    return true;
                };
                Promise.resolve(deleteCurrentPlaylist(id, { confirmed: true, inPlace })).finally(() => {
                    if (row.isConnected) disarmPlDelete();
                });
                return;
            }
            window.mHidePlaylistSheet();
            if (action === 'add') window.showAddSongModal();
            else if (action === 'import') window.showSpotifyImportModal({ into: 'current', playlist: id });
            else if (action === 'reorder') enterReorder();
            else if (action === 'edit') window.showPlaylistEditModal(id);
            else if (action === 'share') sharePlaylistLink(id);
            else if (action === 'queue') window.openQueueModal();
            else if (action === 'offline') offlineFromMenu();
            else if (action === 'scan') window.showScanModal();
        });
    }

    // ---- Reload: history.state survives it (back stays in this document),
    // so rebuild what the page can still show — the tab, and the playlist
    // screen if it's still the active playlist (it's already rendered) —
    // WITHOUT pushing: entries pushed before the first tap are skipped by
    // Chromium's hardware back. Entries for surfaces that didn't survive
    // (Now Playing, sheets, modals, an old welcome guard) are consumed with
    // one history.go(), so no back press goes dead.
    (function adoptHistory() {
        const st = history.state;
        const depth = st && typeof st.mDepth === 'number' ? st.mDepth : 0;
        const saved = st && Array.isArray(st.mStack) ? st.mStack : [];
        let i = 0;
        // A playlist that's still there (deleting the last one leaves
        // 'favorites' active with no such playlist); the playing one, or one
        // that was only being shown (it loads again)
        const playlistAt = (k) => inShell() && !!saved[k] && saved[k].n === 'playlist'
            && typeof playlistsMeta === 'object' && !!playlistsMeta
            && Object.prototype.hasOwnProperty.call(playlistsMeta, saved[k].p);
        if (saved[i] && saved[i].n === 'tab' && (saved[i].t === 'search' || saved[i].t === 'library')
            && (onPhone() || playlistAt(i + 1))) {
            // Landscape keeps [tab, playlist] too (a rotation does); a bare
            // tab there folds on the next back.
            layerStack.push({ name: 'tab', closeFn: closeTabLayer, meta: { t: saved[i].t } });
            i++;
        }
        // The You page (over Home only) comes back on a phone; anywhere else
        // its entry is consumed, and the head script's early class dropped.
        const youAdopted = i === 0 && !!saved[0] && saved[0].n === 'you' && !!youPage
            && (onPhone() || playlistAt(1)); // landscape keeps [you, playlist]; a bare one folds
        if (youAdopted) {
            layerStack.push({ name: 'you', closeFn: closeYouPage });
            i++;
        }
        htmlEl.classList.toggle('m-you', youAdopted);
        if (playlistAt(i)) {
            const p = saved[i].p;
            origOpenPlayerView();
            layerStack.push({ name: 'playlist', closeFn: closePlaylistLayer, meta: { p } });
            if (p !== String(activePlaylistId)) {
                // Shown but not playing: the loading row under its name now
                // (the page rendered the playing list), its songs when they come
                viewGen++;
                viewedId = p;
                viewedSongs = null;
                viewedResume = 0;
                viewDirty = false;
                viewFailed = false;
                const meta = playlistsMeta[p];
                if (plTitle) plTitle.textContent = meta.name;
                const countEl = document.querySelector('.sidebar-track-count');
                const n = meta.songCount || 0;
                if (countEl) countEl.textContent = n + (n === 1 ? ' song' : ' songs');
                rebuildSongList();
                if (typeof updateOfflineButton === 'function') updateOfflineButton();
                syncPlColor();
                syncPlEmpty();
                const gen = viewGen;
                viewOpening = { id: p, gen, promise: loadView(p, gen) };
            }
            i++;
        }
        setTab(tabLayerIndex() >= 0 ? layerStack[tabLayerIndex()].meta.t : 'home');
        if (youAdopted) {
            // Filled now even in landscape (under a playlist there), so it's
            // ready when a rotation and a back show it.
            setBackLabel();
            renderYouCounts();
            syncYouBar();
            loadYouStats();
        }
        const extra = depth - layerStack.length;
        if (extra > 0) traverse(-extra); // the landing popstate stamps it
        else stamp();
    })();

    // The member welcome card shows the PIN exactly once and must not be
    // dismissible — a hardware back would otherwise leave the page and
    // lose the PIN forever. While the card is up, back is a no-op: the
    // popped guard layer re-pushes itself (after the pop, see popstate).
    const welcomeCardUp = () => {
        const card = document.getElementById('memberWelcomeModal');
        return !!card && getComputedStyle(card).display !== 'none';
    };
    if (document.getElementById('memberWelcomeModal')) {
        const reGuardWelcome = () => {
            if (welcomeCardUp()) openLayer('memberWelcome', reGuardWelcome);
        };
        openLayer('memberWelcome', reGuardWelcome);

        // Once the card is dismissed its guard goes too — else the next back
        // press would be a dead one (and tabs stay locked behind it).
        const dropWelcomeGuard = () => {
            if (topLayerIs('memberWelcome') && !welcomeCardUp()) backOneLayer();
        };
        const origSetup = window.showSetupWizard;
        if (typeof origSetup === 'function') {
            window.showSetupWizard = function () {
                dropWelcomeGuard(); // the setup's modal layer then waits for it
                return origSetup.apply(this, arguments);
            };
        }
        // The chooser on its own, where the setup wizard isn't on the page
        const origBring = window.showBringMusicModal;
        if (typeof origBring === 'function') {
            window.showBringMusicModal = function () {
                dropWelcomeGuard(); // its modal layer then waits for it
                return origBring.apply(this, arguments);
            };
        }
        const origFinishWelcome = window.finishMemberWelcome;
        if (typeof origFinishWelcome === 'function') {
            window.finishMemberWelcome = async function () {
                const out = await origFinishWelcome.apply(this, arguments);
                dropWelcomeGuard();
                return out;
            };
        }
    }

    // ============================================================
    // Now Playing sheet
    // ============================================================
    // "Playing from": the queue, the Cloudflare list or the playing playlist
    // (the screen behind may show another one)
    function npFromText() {
        const title = document.getElementById('playlistTitle');
        return playingFromName() || (listIsPlaying() && title ? title.textContent : '');
    }
    // Kept current while Now Playing is open (followSongChanges calls it on
    // every song change)
    window.mSyncNpFrom = function () {
        const fromName = document.getElementById('mNpFromName');
        if (!fromName || !document.body.classList.contains('m-np-open')) return;
        const text = npFromText();
        if (fromName.textContent !== text) fromName.textContent = text;
    };

    function openNp() {
        if (!onPhone() || document.body.classList.contains('m-np-open')) return;
        setVolumeOpen(false);
        // A song sheet still up (keyboard users can reach the mini player
        // behind it): close it first, then open.
        if (songSheetOpen) {
            afterBack.push(openNp);
            window.closeSendMenu();
            return;
        }
        const fromName = document.getElementById('mNpFromName');
        if (fromName) fromName.textContent = npFromText();
        document.body.classList.add('m-np-open');
        const npSheet = document.querySelector('.music-main');
        if (npSheet) {
            npSheet.setAttribute('role', 'dialog');
            npSheet.setAttribute('aria-modal', 'true');
            npSheet.setAttribute('aria-label', 'Now playing');
        }
        openLayer('np', () => {
            document.body.classList.remove('m-np-open');
            if (npSheet) ['role', 'aria-modal', 'aria-label'].forEach((a) => npSheet.removeAttribute(a));
            setVolumeOpen(false);
        });
    }

    function closeNp() {
        if (topLayerIs('np')) backOneLayer();
    }

    const npCollapse = document.getElementById('mNpCollapse');
    if (npCollapse) npCollapse.addEventListener('click', closeNp);

    // Drag down on the header to dismiss
    const npHeader = document.getElementById('mNpHeader');
    const musicMain = document.querySelector('.music-main');
    if (npHeader && musicMain) {
        let dragY = 0, dragStart = 0, dragT = 0, dragging = false;

        npHeader.addEventListener('pointerdown', (e) => {
            if (!onPhone() || !document.body.classList.contains('m-np-open')) return;
            if (e.target.closest && e.target.closest('#mNpCollapse, #mNpKebab')) return;
            dragging = true;
            dragStart = e.clientY;
            dragT = performance.now();
            dragY = 0;
            npHeader.setPointerCapture(e.pointerId);
            musicMain.style.transition = 'none';
        });

        npHeader.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            dragY = Math.max(0, e.clientY - dragStart);
            musicMain.style.transform = 'translateY(' + dragY + 'px)';
        });

        const npSettle = () => {
            if (!dragging) return;
            dragging = false;
            musicMain.style.transition = '';
            musicMain.style.transform = '';
            const dt = Math.max(1, performance.now() - dragT);
            const velocity = dragY / dt;
            if (dragY > window.innerHeight / 3 || velocity > 0.5) closeNp();
        };
        npHeader.addEventListener('pointerup', npSettle);
        npHeader.addEventListener('pointercancel', npSettle);
    }

    // ---- NP transport ----
    const bind = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
    };
    bind('mPlayBtn', () => toggleMusic());
    bind('mPrevBtn', () => prevSong());
    bind('mNextBtn', () => nextSong());
    bind('mShuffleBtn', () => { toggleShuffle(); mSyncModes(); });
    bind('mLoopBtn', () => { toggleLoopMode(); mSyncModes(); });

    // ---- Touch scrubbing on the seek bar (all three engines via the
    // facade). The 100ms tick yields via the __mScrubbing guard; the
    // legacy click handler is suppressed right after a scrub. ----
    const progressBar = document.getElementById('sleeveProgressBar');
    if (progressBar) {
        let scrubbing = false;
        let lastScrubEnd = 0;

        const scrubRatio = (e) => {
            const rect = progressBar.getBoundingClientRect();
            return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        };

        const previewScrub = (ratio) => {
            const fill = document.getElementById('sleeveProgressFill');
            const knob = document.getElementById('sleeveProgressKnob');
            const elapsed = document.getElementById('sleeveTimeElapsed');
            if (fill) fill.style.width = (ratio * 100) + '%';
            if (knob) knob.style.left = (ratio * 100) + '%';
            if (elapsed && ytPlayer && ytPlayer.getDuration) {
                try { elapsed.textContent = formatTime(ratio * ytPlayer.getDuration()); } catch (e) {}
            }
        };

        progressBar.addEventListener('pointerdown', (e) => {
            // Both phone shells: portrait's Now Playing and landscape's player
            if (!inShell()) return;
            scrubbing = true;
            window.__mScrubbing = true;
            document.body.classList.add('m-scrubbing');
            progressBar.setPointerCapture(e.pointerId);
            previewScrub(scrubRatio(e));
        });

        progressBar.addEventListener('pointermove', (e) => {
            if (!scrubbing) return;
            previewScrub(scrubRatio(e));
        });

        const endScrub = (e) => {
            if (!scrubbing) return;
            scrubbing = false;
            document.body.classList.remove('m-scrubbing');
            const ratio = scrubRatio(e);
            window.__mScrubbing = false;
            try {
                // No length yet, or none to seek in (a live stream): nowhere to go
                const duration = ytPlayer && ytPlayer.seekTo && ytPlayer.getDuration ? ytPlayer.getDuration() : 0;
                if (duration && isFinite(duration)) {
                    ytPlayer.seekTo(ratio * duration, true);
                    // Shown everywhere at once (the dock, the lit line, the
                    // lock screen), as a click on the bar is: the tap's own
                    // click is swallowed below
                    updateSleeveProgress(ratio * duration);
                }
            } catch (err) {}
            lastScrubEnd = performance.now();
        };
        progressBar.addEventListener('pointerup', endScrub);
        progressBar.addEventListener('pointercancel', (e) => {
            scrubbing = false;
            document.body.classList.remove('m-scrubbing');
            window.__mScrubbing = false;
        });

        // The legacy click-to-seek fires right after pointerup — swallow it
        // once so the scrub position isn't re-seeked from the click point.
        progressBar.addEventListener('click', (e) => {
            if (performance.now() - lastScrubEnd < 350) {
                e.stopImmediatePropagation();
                e.preventDefault();
            }
        }, true);
    }

    // ---- Volume slider (hidden on iOS: programmatic volume is hardware-
    // locked there; never render an inert control) ----
    const mVolume = document.getElementById('mVolume');
    const mVolumeRange = document.getElementById('mVolumeRange');
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (mVolume && isIOS) {
        mVolume.style.display = 'none';
    } else if (mVolumeRange) {
        mVolumeRange.addEventListener('input', () => setVolume(parseInt(mVolumeRange.value, 10)));
    }

    // ============================================================
    // Now Playing tools row: like · sleep timer · up next · volume (the
    // slider shows on demand, so it doesn't take a row of its own).
    // ============================================================
    const npLike = document.getElementById('mNpLike');
    const npSleep = document.getElementById('mNpSleep');
    const npQueue = document.getElementById('mNpQueue');
    const npVolume = document.getElementById('mNpVolume');

    // The song on screen. A track change shows the new song before the
    // playlist position catches up (switchSong saves first), so follow what
    // is displayed rather than songsData[currentSongIndex].
    let npShown = null;
    const npSong = () => npShown || (typeof currentRadioSong !== 'undefined' && currentRadioSong)
        || (Array.isArray(songsData) ? songsData[currentSongIndex] : null) || null;
    const inLoadedList = (song) => !!song && Array.isArray(songsData)
        && songsData.some((x) => x === song || songPlayKey(x) === songPlayKey(song));

    // In Favorites a song of the list can't be unliked from here (the list
    // and the server's positions would drift apart); the song menu's Remove
    // does it properly.
    const lockedInFavorites = (song) => activePlaylistId === 'favorites' && inLoadedList(song);

    // The same ♥ sits in the desktop player bar: one song, one state.
    const likeBtns = [npLike, document.getElementById('dvBarLike')].filter(Boolean);
    let npLikeBusy = false;
    function syncNpLike() {
        if (!likeBtns.length) return;
        const song = npSong();
        const locked = lockedInFavorites(song);
        const liked = !!song && (locked || favoriteKeys.has(songPlayKey(song)));
        likeBtns.forEach((btn) => {
            btn.classList.toggle('is-on', liked);
            btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
            btn.setAttribute('aria-label', 'Favorite');
            if (locked) btn.setAttribute('aria-disabled', 'true'); else btn.removeAttribute('aria-disabled');
            btn.disabled = !song;
        });
    }

    likeBtns.forEach((likeBtn) => {
        likeBtn.addEventListener('click', async () => {
            const song = npSong();
            if (!song || npLikeBusy) return;
            if (lockedInFavorites(song)) {
                window.mToast('In your Favorites — remove it from the song menu (⋯)');
                return;
            }
            const key = songPlayKey(song);
            const wasFav = favoriteKeys.has(key);
            npLikeBusy = true;
            likeBtns.forEach((btn) => btn.classList.toggle('is-on', !wasFav)); // answer the tap at once
            try {
                await toggleFavoriteSong(song);
            } finally {
                npLikeBusy = false;
            }
            // (A loaded Favorites list took the like in toggleFavoriteSong.)
            const nowFav = favoriteKeys.has(key);
            syncNpLike();
            window.mToast(nowFav === wasFav ? 'Couldn\'t update Favorites. Try again.'
                : (nowFav ? 'Added to Favorites' : 'Removed from Favorites'));
        });
    });

    // Track changes rewrite the now-playing text (the song object comes
    // through animateRecordChange / updateSongDisplay just before); favorites
    // changes redraw the hearts. Both keep the ♥ right.
    const npPrevRecordChange = window.animateRecordChange;
    if (typeof npPrevRecordChange === 'function') {
        window.animateRecordChange = function (newSong) {
            npShown = newSong || null;
            return npPrevRecordChange.apply(this, arguments);
        };
    }
    const npPrevSongDisplay = window.updateSongDisplay;
    if (typeof npPrevSongDisplay === 'function') {
        window.updateSongDisplay = function (song) {
            // Only real songs (the empty-playlist placeholder isn't one).
            const real = song && (inLoadedList(song) || song === currentRadioSong);
            npShown = real ? song : null;
            return npPrevSongDisplay.apply(this, arguments);
        };
    }
    const npPrevNowPlayingText = window.setNowPlayingText;
    if (typeof npPrevNowPlayingText === 'function') {
        window.setNowPlayingText = function (title, artist) {
            const out = npPrevNowPlayingText.apply(this, arguments);
            const same = (x) => x && (x.title || '') === (title || '') && (x.artist || '') === (artist || '');
            const radio = typeof currentRadioSong !== 'undefined' ? currentRadioSong : null;
            const listed = Array.isArray(songsData) ? songsData[currentSongIndex] : null;
            npShown = [npShown, radio, listed].find(same) || null;
            syncNpLike();
            return out;
        };
    }
    const npPrevHearts = window.updateFavoriteHearts;
    if (typeof npPrevHearts === 'function') {
        window.updateFavoriteHearts = function () {
            const out = npPrevHearts.apply(this, arguments);
            syncNpLike();
            return out;
        };
    }
    syncNpLike();
    if (typeof updateQueueBadge === 'function') updateQueueBadge();
    if (typeof updateSleepLabel === 'function') updateSleepLabel();

    if (npQueue) npQueue.addEventListener('click', () => window.openQueueModal());

    // Volume on demand: the slider slides in under the row, and tucks away a
    // few seconds after the last touch (or when Now Playing closes).
    let volumeTimer = 0;
    let volumeHeld = false;
    function armVolumeHide() {
        clearTimeout(volumeTimer);
        volumeTimer = setTimeout(function hide() {
            // Not from under a finger, and not while it has keyboard focus.
            const a = document.activeElement;
            if (volumeHeld || (mVolume && mVolume.contains(a))) {
                volumeTimer = setTimeout(hide, 5000);
                return;
            }
            setVolumeOpen(false);
        }, 5000);
    }
    function setVolumeOpen(open) {
        document.body.classList.toggle('m-vol-open', open);
        if (npVolume) npVolume.setAttribute('aria-expanded', open ? 'true' : 'false');
        clearTimeout(volumeTimer);
        if (open) {
            if (mVolumeRange && typeof currentVolume !== 'undefined') mVolumeRange.value = currentVolume;
            armVolumeHide();
        }
    }
    if (npVolume) {
        if (isIOS) npVolume.hidden = true; // hardware-locked there
        npVolume.addEventListener('click', () => setVolumeOpen(!document.body.classList.contains('m-vol-open')));
    }
    if (mVolumeRange) {
        const keepOpen = () => { if (document.body.classList.contains('m-vol-open')) armVolumeHide(); };
        mVolumeRange.addEventListener('input', keepOpen);
        mVolumeRange.addEventListener('focus', keepOpen);
        mVolumeRange.addEventListener('pointerdown', () => { volumeHeld = true; keepOpen(); });
        ['pointerup', 'pointercancel'].forEach((t) => mVolumeRange.addEventListener(t, () => { volumeHeld = false; keepOpen(); }));
    }

    // Sleep timer sheet
    const sleepSheet = document.getElementById('mSleepSheet');
    function syncSleepSheet() {
        if (!sleepSheet) return;
        const endOfTrack = typeof sleepEndOfTrack !== 'undefined' && sleepEndOfTrack;
        const deadline = typeof sleepDeadline !== 'undefined' ? sleepDeadline : 0;
        const status = document.getElementById('mSleepStatus');
        if (status) {
            const mins = deadline ? Math.max(1, Math.ceil((deadline - Date.now()) / 60000)) : 0;
            status.textContent = endOfTrack ? 'Pausing when this song ends.'
                : (mins ? `Pausing in ${mins} min.` : (IS_IOS ? 'Pauses the music.' : 'Fades the music out and pauses.'));
        }
        const off = document.getElementById('mSleepOff');
        if (off) off.hidden = !(endOfTrack || deadline);
        sleepSheet.querySelectorAll('[data-m-sleep]').forEach((b) => {
            b.classList.toggle('is-current', b.dataset.mSleep === 'end' && endOfTrack);
        });
    }
    window.mSyncSleepSheet = function () {
        if (sleepSheet && sleepSheet.classList.contains('active')) syncSleepSheet();
    };
    window.mShowSleepSheet = function () {
        if (!sleepSheet) return;
        syncSleepSheet();
        sleepSheet.classList.add('active');
        const first = sleepSheet.querySelector('.m-sleep-opt');
        if (first) first.focus({ preventScroll: true });
    };
    window.mHideSleepSheet = function () {
        if (!sleepSheet) return;
        const hadFocus = sleepSheet.contains(document.activeElement);
        sleepSheet.classList.remove('active');
        if (hadFocus && npSleep && !document.querySelector('.add-song-modal.active')) npSleep.focus({ preventScroll: true });
    };
    wrapModalPair('mShowSleepSheet', 'mHideSleepSheet', 'sleep');
    if (npSleep) npSleep.addEventListener('click', () => window.mShowSleepSheet());
    if (sleepSheet) {
        sleepSheet.addEventListener('click', (e) => {
            if (e.target.closest('[data-m-sleep-close]')) {
                window.mHideSleepSheet();
                return;
            }
            const opt = e.target.closest('[data-m-sleep]');
            if (!opt) return;
            const v = opt.dataset.mSleep;
            setSleepTimer(v === 'end' ? 'end' : parseInt(v, 10));
            window.mHideSleepSheet();
            window.mToast(v === '0' ? 'Sleep timer off'
                : (v === 'end' ? 'Pausing when this song ends' : `Pausing in ${v === '60' ? '1 hour' : v + ' minutes'}`));
        });
    }

    // ---- Dock tap opens the NP sheet over whatever is showing (any tab or
    // the playlist screen); closing it reveals that same screen.
    window.mOpenNowPlaying = function () {
        openNp();
    };

    // ============================================================
    // Song sheet (phase 6): layer registration (mToast/mArmDelete are
    // defined above the app-shell gate — the sheet serves the app too)
    // ============================================================
    // The open sheet is a history layer: hardware back closes it first.
    // backOneLayer's latch stops the backdrop onclick + document outside-
    // click pair (same tick) from traversing history twice.
    let songSheetOpen = false;
    const origCloseSendMenu = window.closeSendMenu;
    window.closeSendMenu = function () {
        // The sheet (and its playlist-picker page, a layer of its own) closes
        // through history: pop back to below the sheet in one traversal.
        const sheetAt = layerStack.findIndex((l) => l.name === 'songSheet');
        if (onPhone() && songSheetOpen && sheetAt >= 0
            && layerStack.slice(sheetAt).every((l) => l.name === 'songSheet' || l.name === 'songPicker')) {
            popToDepth(sheetAt);
            return;
        }
        songSheetOpen = false;
        return origCloseSendMenu.apply(this, arguments);
    };

    // The sheet's "Add to playlist…" page is a step: back returns to the
    // sheet's first page.
    const origShowSongPicker = window.showSongPicker;
    const origHideSongPicker = window.hideSongPicker;
    window.showSongPicker = function () {
        const out = origShowSongPicker.apply(this, arguments);
        if (onPhone() && songSheetOpen && topLayerIs('songSheet')) {
            openLayer('songPicker', () => origHideSongPicker());
        }
        return out;
    };
    window.hideSongPicker = function () {
        if (topLayerIs('songPicker')) {
            backOneLayer();
            return;
        }
        return origHideSongPicker.apply(this, arguments);
    };

    // The row "Show in playlist" points at, while it's lit.
    let rowFlash = null;
    function markFlashRow() {
        if (!rowFlash || performance.now() > rowFlash.until) {
            rowFlash = null;
            return;
        }
        const row = document.querySelector(`#songList .song-list-item[data-index="${rowFlash.index}"]:not(.discover-item)`);
        if (!row || row.classList.contains('m-row-flash')) return;
        if (document.activeElement === document.body) {
            const more = row.querySelector('.song-send-btn');
            if (more) more.focus({ preventScroll: true });
        }
        const left = rowFlash.until - performance.now();
        row.style.animationDelay = `-${Math.round(1600 - left)}ms`;
        row.classList.add('m-row-flash');
        // A timer, not animationend: reduced motion has no animation.
        setTimeout(() => {
            row.classList.remove('m-row-flash');
            row.style.animationDelay = '';
        }, left);
    }
    const flashPrevRebuild = window.rebuildSongList;
    window.rebuildSongList = function () {
        const out = flashPrevRebuild.apply(this, arguments);
        markFlashRow();
        return out;
    };

    // Point at row `index` of the list on screen (scrolled to, lit). Also the
    // Search chip's answer when the player moved on while its playlist loaded.
    function flashRow(index) {
        const row = document.querySelector(`#songList .song-list-item[data-index="${index}"]:not(.discover-item)`);
        if (!row) return null;
        row.scrollIntoView({ block: 'center' });
        // The list is often rebuilt right after (Discover starting):
        // the rebuild wrapper re-marks the row until the flash is over.
        rowFlash = { index, until: performance.now() + 1600 };
        markFlashRow();
        return row;
    }
    window.mFlashRow = flashRow;

    // Now Playing's song menu → "Show in playlist": close Now Playing, open
    // the playlist screen if it isn't, and point at the song.
    window.mGoToSong = function (index) {
        const show = () => {
            if (!playerViewActive()) window.openPlayerView();
            const reveal = () => {
                const row = flashRow(index);
                if (!row) return;
                // Keyboard and screen-reader users land on the song too.
                const more = row.querySelector('.song-send-btn');
                if (more) more.focus({ preventScroll: true });
            };
            requestAnimationFrame(() => requestAnimationFrame(reveal));
        };
        const npAt = layerStack.findIndex((l) => l.name === 'np');
        if (viewedId !== null) {
            // Another playlist is on screen: the playing one takes its place
            // first. Find and reorder belonged to the other list, so they
            // close too (back to just above the playlist screen).
            collapseView();
            const plAt = layerStack.findIndex((l) => l.name === 'playlist');
            if (npAt >= 0) {
                afterBack.push(show);
                popToDepth(plAt >= 0 && plAt < npAt ? plAt + 1 : npAt);
            } else {
                window.closeSendMenu();
                show();
            }
            return;
        }
        // A find query hiding the song would leave nothing to point at: close
        // find too (that clears it).
        const findAt = layerStack.findIndex((l) => l.name === 'find');
        const target = document.querySelector(`#songList .song-list-item[data-index="${index}"]:not(.discover-item)`);
        const hidden = !!target && target.classList.contains('m-filtered-out');
        if (npAt >= 0) {
            afterBack.push(show);
            popToDepth(hidden && findAt >= 0 && findAt < npAt ? findAt : npAt);
        } else {
            window.closeSendMenu();
            show();
        }
    };
    const origShowSendMenu = window.showSendMenu;
    window.showSendMenu = function () {
        // Re-entrant open (e.g. NP kebab while a row sheet is up): close the
        // old sheet's DOM synchronously and REUSE its history entry — the
        // deferred history.back() path would orphan the old menu node.
        const hadSheet = songSheetOpen;
        if (hadSheet) {
            songSheetOpen = false;
            origCloseSendMenu();
        }
        const out = origShowSendMenu.apply(this, arguments);
        if (onPhone() && document.querySelector('.send-menu-sheet')) {
            songSheetOpen = true;
            if (!hadSheet) {
                openLayer('songSheet', () => {
                    if (songSheetOpen) {
                        songSheetOpen = false;
                        origCloseSendMenu();
                    }
                });
            }
        }
        return out;
    };

    // NP header kebab: song options for the current track. A song that
    // isn't a row of the playing playlist (a Cloudflare song, one from the
    // queue or the radio, a Search one-off) gets its own sheet: queue it,
    // like it, but nothing that goes by position (currentSongIndex points
    // at an unrelated song then — never open the row's sheet on it).
    const npKebab = document.getElementById('mNpKebab');
    if (npKebab) {
        npKebab.addEventListener('click', () => {
            if (typeof currentRadioSong !== 'undefined' && currentRadioSong) {
                showLooseSongMenu(npKebab, [currentRadioSong], 0);
                return;
            }
            if (!songsData[currentSongIndex]) return; // the playlist emptied
            // The current row hasn't started: what plays is from elsewhere
            if (!currentRowStarted()) {
                if (window.mToast) mToast('This song isn\'t in the playlist');
                return;
            }
            window.showSendMenu(npKebab, currentSongIndex);
        });
    }

    // ============================================================
    // Full-screen lyrics (phase 7)
    // ============================================================
    function syncLyricsToggle() {
        const btn = document.getElementById('mLyricsExpand');
        if (!btn) return;
        const open = document.body.classList.contains('m-lyrics-open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? 'Collapse lyrics' : 'Expand lyrics');
    }

    function openLyrics() {
        if (!onPhone() || document.body.classList.contains('m-lyrics-open')) return;
        document.body.classList.add('m-lyrics-open');
        syncLyricsToggle();
        openLayer('lyrics', () => {
            document.body.classList.remove('m-lyrics-open');
            syncLyricsToggle();
        });
    }

    function toggleLyricsExpand() {
        if (topLayerIs('lyrics')) backOneLayer();
        else openLyrics();
    }

    const lyricsExpand = document.getElementById('mLyricsExpand');
    if (lyricsExpand) lyricsExpand.addEventListener('click', toggleLyricsExpand);

    // Tapping the collapsed preview card expands too — but taps on lyric
    // lines keep their seek behavior, and the control row keeps its own.
    const lyricsZone = document.querySelector('.sleeve-lyrics-zone');
    if (lyricsZone) {
        lyricsZone.addEventListener('click', (e) => {
            if (!onPhone() || document.body.classList.contains('m-lyrics-open')) return;
            if (e.target.closest && e.target.closest('.lyrics-line, .lyrics-controls')) return;
            openLyrics();
        });
    }

    // The NP chevron closes the topmost NP-owned layer: lyrics first
    if (npCollapse) {
        npCollapse.addEventListener('click', () => {
            if (topLayerIs('lyrics')) backOneLayer();
        }, true);
    }

    // ---- Transport
    if (dockPlay) dockPlay.addEventListener('click', () => toggleMusic());
    if (dockNext) dockNext.addEventListener('click', () => nextSong());

    // ---- Info area: tap opens the player; horizontal swipe = prev/next.
    if (dockInfo) {
        let startX = 0, startY = 0, startT = 0, dx = 0, dy = 0, tracking = false, horizontal = false;
        // Whether the last pointer gesture on the info area was a tap.
        let lastWasTap = false;

        dockInfo.addEventListener('pointerdown', (e) => {
            if (!onPhone()) return;
            tracking = true;
            horizontal = false;
            startX = e.clientX;
            startY = e.clientY;
            startT = performance.now();
            dx = 0;
            dy = 0;
        });

        dockInfo.addEventListener('pointermove', (e) => {
            if (!tracking) return;
            dx = e.clientX - startX;
            dy = e.clientY - startY;
            if (!horizontal && Math.abs(dx) > 10 && Math.abs(dx) > 2 * Math.abs(dy)) {
                horizontal = true;
                dockInfo.setPointerCapture(e.pointerId);
            }
            if (horizontal) {
                const drag = Math.max(-72, Math.min(72, dx * 0.6));
                dock.style.transform = 'translateX(' + drag + 'px)';
            }
        });

        const settle = (e) => {
            if (!tracking) return;
            tracking = false;
            const dt = Math.max(1, performance.now() - startT);
            dock.style.transform = '';
            if (horizontal) {
                const velocity = Math.abs(dx) / dt;
                if (Math.abs(dx) >= 48 || velocity > 0.4) {
                    if (dx < 0) nextSong(); else prevSong();
                }
            }
            // Cancelled pointers and vertical flicks (touch-action:pan-y
            // hands them to the scroller) must never count as taps.
            lastWasTap = !horizontal && e.type !== 'pointercancel'
                && Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 500;
            dx = 0;
            dy = 0;
            horizontal = false;
        };
        dockInfo.addEventListener('pointerup', settle);
        dockInfo.addEventListener('pointercancel', settle);

        // Tap: open the Now Playing sheet over the current screen — on the
        // click, not on pointerup. The dock hides as the sheet opens, and a
        // tap's click comes after pointerup: it would land on whatever was
        // under the dock (a song row, a search hit) and play that instead.
        // A keyboard click (detail 0) has no pointer gesture to check.
        dockInfo.addEventListener('click', (e) => {
            if (!onPhone()) return;
            if (e.detail !== 0 && !lastWasTap) return;
            lastWasTap = false;
            if (window.mOpenNowPlaying) window.mOpenNowPlaying();
        });
    }

    // ============================================================
    // DESKTOP LAYOUT — in desktop.js. It runs here, with what it uses of the
    // phone shell above.
    // ============================================================
    desktopLayout({
        htmlEl, playerView, playerViewActive, shellMq, isIOS, vinyl, sleeveArt,
        mSyncModes, syncNpLike, dvLeaveDeck, flashRow, playlistCover, NOTE_ICON,
        searchPage, searchInput, searchResultsEl, renderSearchHome, addToSheet,
        filterInput, applyRowFilter, leaveViewedPlaylist, sharePlaylistLink, offlineFromMenu,
    });

    // ---- Leaving a short landscape phone for the desktop layout without
    // crossing 600px (a resize past 500px tall, a mouse plugged in): its
    // windows close as on leaving portrait (the queue window would stay open
    // and empty: on the desktop its list lives in the side panel).
    shellMq.addEventListener('change', (e) => {
        if (e.matches || mq.matches) return;
        teardownPhoneLayers();
        const queueModal = document.getElementById('queueModal');
        if (queueModal && queueModal.classList.contains('active')) window.hideQueueModal();
    });

    // ---- Leaving phone widths: strip mobile-only state so desktop is clean.
    mq.addEventListener('change', (e) => {
        if (!e.matches) {
            teardownPhoneLayers();
            dock.style.transform = '';
            dock.classList.remove('m-dock-hidden');
            document.body.classList.remove('m-np-open', 'm-lyrics-open', 'm-scrubbing');
            window.__mScrubbing = false;
            // Leaving portrait closes find (a layer), which clears its query.
        } else if (modalOpen.search) {
            // Back to portrait with the landscape search open: carry on in
            // the Search tab (the switch waits for the modal's back).
            window.hideSearchModal();
            switchTab('search');
        }
        // A find query typed in landscape (where the field always shows) must
        // not leave the portrait list filtered behind a closed find.
        if (e.matches && filterInput && filterInput.value && !findOpen()) {
            filterInput.value = '';
            applyRowFilter();
        }
        setBackLabel();
        updateDockVisibility();
    });
})();
