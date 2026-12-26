// Spotify playback (resources/js/spotify-playback.js, its own file since it
// came out of script.js) still works end to end, with a stand-in for
// Spotify's Web Playback SDK served at the SDK's own address, so the real
// <script> order is what runs (queue-check calls initSpotifyPlayer itself):
//  A it is in the app's script (/js/script.js) after the scanner and before
//    script.js, not loaded on its own, and the app's script comes before
//    the SDK's <script>; its functions are global; when the SDK runs, its
//    ready callback is there
//  B the SDK's player starts once, at the page's volume, and its device is
//    ready; it asks the server for its token; a Spotify-only song plays on
//    that device and is counted as played; the SDK's state shows on the
//    page; pause and play go to the SDK; a track that ends moves on;
//    Connect reports a sign-in error; Disconnect signs out and lets the
//    SDK's player go.
//    With Spotify set up on the server (SPOTIFY_CLIENT_ID), it goes through
//    Settings → Spotify: coming back from Spotify's sign-in shows the
//    Premium account and starts the player, and after Disconnect the card
//    offers Connect again. Without it there is no card and the page starts
//    no player, so the test marks the account connected and calls the
//    SDK's own entry point, onSpotifyWebPlaybackSDKReady.
//  C (Spotify set up) an account with Spotify linked: the page says so as it
//    loads and starts the SDK's player itself, with no Settings visit; the
//    SDK decides Premium (ready, or account_error). A Spotify track streams,
//    even one with a YouTube match stored earlier (the repair, no data
//    changed); one played before the device waits for it, a cue doesn't;
//    without a device in time, with no Premium, with the SDK blocked or
//    failing, or when Spotify refuses a track, it plays its YouTube match,
//    looked up once and never stored, counted once; one player however
//    many ask; Disconnect beats a status answer from before it; YouTube
//    never gets a Spotify id; an unlinked page keeps storing matches.
//    Spotify's answers and events as they come: a refusal of the whole
//    page (401, or a 403 not about the track) or no Premium after all
//    lets the player go and every Spotify row plays from YouTube, with no
//    more play requests (a refusal says to connect again); a cue or a
//    YouTube song stops what Spotify plays; playback_error once a track
//    plays changes nothing; another device taking over, or the device
//    going offline, shows paused, and Play asks for the track again where
//    it was; a track that ends (or that Spotify follows with another of its
//    own) moves on once; a 404 retry is dropped once another song is asked
//    for; the player going away mid-song or while paused hands the song to
//    YouTube, counted once; YouTube's player getting ready doesn't cue over
//    a streaming track; the SDK saying no stops a wait at once; the phone
//    app's page starts no player; an account Spotify turned away is told.
//    And as the SDK (v1.10) behaves: it keeps its last state (a catch-up
//    may read the track before, or the end of the same track's last play),
//    a takeover leaves it nothing to resume, and a track starts loading.
//    Play after a takeover while paused asks for the track again; a load
//    error, or a track that never starts, plays from YouTube; a pause while
//    a track starts holds; repeat one starts the track again; the account's
//    repeat is turned off; a copy Spotify swaps in under the track's title
//    counts as it; too many requests or a used-up quota play from YouTube
//    without barring the track; a token turned down is said at the next
//    Spotify song; a connection that isn't a link doesn't stream; Pause
//    while a tapped row is saved pauses that row; Play while the device is
//    away goes on where it was once it is back; the media controls stay on
//    the page while Spotify streams. A song Spotify gives up on goes on
//    from YouTube where it was; a pause held meanwhile holds, even when it
//    has no match (Play then asks for it again), and with no match
//    Spotify's player lets the song go, so nothing starts it later. A
//    resume the browser refuses is one v1.10 says nothing of: it ends as a
//    track that never starts. Import everything names a source it couldn't
//    read with the server's reason, and says so again after the reload.
//  S (Spotify not set up) the page says Spotify isn't linked, Settings asks
//    nothing about it, and a Spotify track's match is stored as before.
// Both ways, every run: once on the shared server, however it is set up
// (CI: not), then on an app server of this suite's own (port 8127, the
// shared server's environment and logins) set up the other way round.
// Writes to /save-music are faked and recorded (reads go through).
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const L = require('../lib');

const HOST = new URL(L.APP).hostname;
const OWN_PORT = 8127;
const OWN = `http://${HOST}:${OWN_PORT}/`;
const REPO = path.resolve(L.ROOT, '..', '..');
const READS = ['getPlaylist', 'searchLibrary', 'stats', 'getAll'];
const results = [];
let tag = '';
const check = (name, ok, info) => results.push({ name: tag + name, ok: !!ok, info });

// What the SDK script does: define window.Spotify, then call the page's
// window.onSpotifyWebPlaybackSDKReady. Its player reports to window.__sdk,
// and asks for a token as it connects, as the real one does. As it
// connects it says what window.__sdkMode says: ready with a device (the
// default, a Premium account), account_error (no Premium),
// initialization_error (init_error: no EME), or nothing at all (silent).
// With window.__sdkHold it waits, as if still loading, until the test calls
// window.__sdkRelease() (holding the script itself back would hold back the
// page's load event too: it is async, but the page has to wait for it).
// As v1.10 does, getCurrentState gives the last state it reported (a seek
// moves its position), and after a null one (another device took the
// playback) it holds nothing: a pause, a resume or a seek then fails with
// playback_error.
const STAND_IN_SDK = `
(function () {
function start() {
window.__sdk = { created: 0, listeners: {}, calls: [], readyType: typeof window.onSpotifyWebPlaybackSDKReady, last: null, orphan: false };
window.Spotify = { Player: function (opts) {
    window.__sdk.created++;
    window.__sdk.opts = { name: opts.name, volume: opts.volume, hasToken: typeof opts.getOAuthToken === 'function' };
    this.addListener = function (type, fn) {
        window.__sdk.listeners[type] = type !== 'player_state_changed' ? fn : function (state) {
            window.__sdk.last = state ? JSON.parse(JSON.stringify(state)) : null;
            window.__sdk.orphan = !state;
            return fn(state);
        };
    };
    this.connect = function () {
        opts.getOAuthToken(function (token) { window.__sdk.token = token; });
        var mode = window.__sdkMode || 'ready';
        var event = { ready: 'ready', account_error: 'account_error', init_error: 'initialization_error' }[mode];
        setTimeout(function () {
            var fn = event && window.__sdk.listeners[event];
            if (fn) fn(mode === 'ready' ? { device_id: 'fake-device' } : { message: 'stand-in: ' + mode });
        }, 50);
        return Promise.resolve(true);
    };
    this.getCurrentState = function () { return Promise.resolve(window.__sdk.last ? JSON.parse(JSON.stringify(window.__sdk.last)) : null); };
    this.activateElement = function () { window.__sdk.calls.push('activate'); return Promise.resolve(); };
    ['resume', 'pause', 'seek', 'setVolume'].forEach(function (f) {
        this[f] = function (arg) {
            window.__sdk.calls.push(f);
            var error = window.__sdk.listeners.playback_error;
            if (f !== 'setVolume' && window.__sdk.orphan && error) {
                setTimeout(function () { error({ message: 'Cannot perform operation; no list was loaded.' }); }, 0);
            }
            if (f === 'seek' && !window.__sdk.orphan && window.__sdk.last) window.__sdk.last.position = arg;
            return Promise.resolve();
        };
    }, this);
    this.disconnect = function () { window.__sdk.calls.push('disconnect'); };
} };
if (typeof window.onSpotifyWebPlaybackSDKReady === 'function') window.onSpotifyWebPlaybackSDKReady();
}
if (window.__sdkHold) window.__sdkRelease = start; else start();
})();
`;

// ---- This suite's own app server, stopped however the suite ends (as in
// queue-check: PHP's forked workers keep the port, so the group is stopped)
const children = [];
function serve(args, cwd, env) {
    const log = fs.openSync(L.shot('logs', 'spotify-playback-check.app.txt'), 'w');
    const child = spawn('php', args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', log, log], detached: true });
    child.on('error', () => {}); // no php: the wait below says so
    children.push(child);
    return child;
}
const running = (c) => !!c.pid && c.exitCode === null && c.signalCode === null;
function stopServers() {
    for (const c of children.splice(0)) {
        try { process.kill(-c.pid, 'SIGTERM'); } catch (e) { /* gone */ }
    }
}
process.on('exit', stopServers);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((sig) => process.on(sig, () => { stopServers(); process.exit(1); }));
function listening(host, port) {
    return new Promise((resolve) => {
        const socket = net.connect({ host, port });
        const done = (yes) => { socket.destroy(); resolve(yes); };
        socket.setTimeout(1000, () => done(false));
        socket.once('connect', () => done(true));
        socket.once('error', () => done(false));
    });
}
async function up(url, ms = 30000) {
    const stop = Date.now() + ms;
    while (Date.now() < stop) {
        try { if ((await fetch(url)).ok) return true; } catch (e) { /* not yet */ }
        await new Promise((r) => setTimeout(r, 300));
    }
    return false;
}

// The whole flow against one app server; says whether it had Spotify set up
async function run(b, APP) {
    // The app's service worker would make these requests itself, past p.route
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid'), serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const errs = [], dialogs = [], plays = [], logouts = [], writes = [];
    // What /spotify?action=status says: a connected Premium account, until
    // Disconnect. (Without Spotify set up on the server the page doesn't
    // ask: S1.)
    let status = { success: true, configured: true, connected: true, linked: true, user: { name: 'Test Listener', premium: true, image: '' } };
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
    await p.route(/youtube\.com|spotify\.com|scdn\.co|lrclib\.net/, r => r.abort());
    await p.route('https://sdk.scdn.co/spotify-player.js', r => r.fulfill({ contentType: 'text/javascript', body: STAND_IN_SDK }));
    await p.route(/api\.spotify\.com\/v1\/me\/player\/play/, r => {
        plays.push({ method: r.request().method(), url: r.request().url(), auth: r.request().headers().authorization || '', body: r.request().postData() || '' });
        return r.fulfill({ status: 204, body: '' });
    });
    await p.route('**/spotify?action=status', r => r.fulfill({ contentType: 'application/json',
        body: JSON.stringify(status) }));
    await p.route('**/spotify?action=token', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ access_token: 'test-token' }) }));
    await p.route('**/spotify?action=login', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ error: 'Spotify sign-in is off in this test' }) }));
    await p.route('**/spotify', r => {
        logouts.push(r.request().postData() || '');
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    // The shared test account keeps nothing from this suite (a played song
    // would lead its Jump back in for the suites after)
    await p.route('**/save-music', (r) => {
        const body = JSON.parse(r.request().postData() || '{}');
        if (READS.includes(body.action)) return r.continue();
        writes.push(body);
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });

    // Back from Spotify's sign-in: the page checks the connection on load
    await p.goto(APP + '?spotify=connected');
    await p.waitForLoadState('load');
    // (A track that never starts is tried for long enough: C42)
    await p.evaluate(() => { spotifyStartWaitMs = 600000; });

    // ---- A
    const app = await p.evaluate(async () => {
        const srcs = Array.from(document.scripts).map(s => s.src).filter(Boolean);
        const tagAt = srcs.findIndex(s => /\/js\/script\.js\?/.test(s));
        const text = tagAt > -1 ? await (await fetch(srcs[tagAt])).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: srcs.some(s => /\/js\/spotify-playback\.js/.test(s)),
            appBeforeSdk: tagAt > -1 && tagAt < srcs.findIndex(s => s.includes('sdk.scdn.co')),
        };
    });
    const at = f => app.parts.indexOf(f);
    check('A1 spotify-playback.js is in the app\'s script after the scanner and before script.js, not loaded on its own, and the app\'s script comes before the SDK',
        at('resources/js/song-scanner.js') > -1 && at('resources/js/song-scanner.js') < at('resources/js/spotify-playback.js') && at('resources/js/spotify-playback.js') < at('resources/js/script.js')
        && !app.alone && app.appBeforeSdk, JSON.stringify(app));
    check('A2 its functions are global', await p.evaluate(() => ['initSpotifyPlayer', 'getSpotifyToken', 'checkSpotifyStatus', 'connectSpotify', 'disconnectSpotify']
        .every(n => typeof window[n] === 'function')));
    check('A3 when the SDK ran, its ready callback was there', await p.evaluate(() => window.__sdk && window.__sdk.readyType === 'function'),
        await p.evaluate(() => window.__sdk && window.__sdk.readyType));

    // ---- B
    const configured = await p.evaluate(() => typeof spotifyOn !== 'undefined' && !!spotifyOn);
    if (configured) {
        await p.waitForFunction(() => spotifyDeviceId === 'fake-device', null, { timeout: 10000 }).catch(() => {});
    } else {
        await p.waitForTimeout(1500);
        const idle = await p.evaluate(() => ({ card: !!document.getElementById('spotifyConnected'), created: window.__sdk ? window.__sdk.created : null, connected: spotifyConnected }));
        check('B0 Spotify not set up on the server: no Settings card, and the SDK\'s player isn\'t started', !idle.card && idle.created === 0 && !idle.connected, JSON.stringify(idle));
        // A connected Premium account at a volume of its own, then what the
        // SDK does once it loads
        await p.evaluate(() => { currentVolume = 40; spotifyConnected = spotifyPremium = true; window.onSpotifyWebPlaybackSDKReady(); });
        await p.waitForFunction(() => spotifyDeviceId === 'fake-device', null, { timeout: 10000 }).catch(() => {});
    }
    console.log(tag + 'Spotify set up on the server: ' + (configured ? 'yes (the Settings card is tested)' : 'no (the SDK\'s entry point is called)'));

    // ---- B: connected, the SDK's player started
    if (configured) {
        const card = await p.evaluate(() => ({
            connected: document.getElementById('spotifyConnected').style.display === '',
            notConnected: document.getElementById('spotifyNotConnected').style.display,
            info: document.getElementById('spotifyUserInfo').textContent.trim(),
        }));
        check('B1 Settings shows the Premium account', card.connected && card.notConnected === 'none' && /Test Listener/.test(card.info) && /PREMIUM/.test(card.info), JSON.stringify(card));
    }
    await p.waitForFunction(() => window.__sdk && window.__sdk.token !== undefined, null, { timeout: 5000 }).catch(() => {});
    const sdk = await p.evaluate(() => ({ created: window.__sdk.created, opts: window.__sdk.opts, token: window.__sdk.token, volume: currentVolume,
        device: spotifyDeviceId, proxy: !!spotifyPlayerProxy }));
    check('B2 the SDK\'s player starts once, at the page\'s volume, and its device is ready', sdk.created === 1 && sdk.opts.name === 'Music Player'
        && sdk.opts.volume === sdk.volume / 100 && sdk.device === 'fake-device' && sdk.proxy, JSON.stringify(sdk));
    check('B3 when the SDK asks for a token, it gets the server\'s', sdk.opts.hasToken && sdk.token === 'test-token', JSON.stringify(sdk));

    // A Spotify-only song
    const ID = '4uLU6hMCjMI75M1A2tKUQC';
    await p.evaluate(id => playRadioSong({ title: 'Spotify Song', artist: 'Tester', album: '', cover: '', youtube_id: '', mp3_url: '', spotify_id: id }), ID);
    await p.waitForTimeout(800);
    check('B4 a Spotify-only song plays through the SDK\'s player', await p.evaluate(() => ytPlayer === spotifyPlayerProxy));
    const play = plays[plays.length - 1] || {};
    check('B5 ...on its device, with the token', plays.length === 1 && play.method === 'PUT' && /device_id=fake-device/.test(play.url)
        && play.auth === 'Bearer test-token' && JSON.parse(play.body || '{}').uris?.[0] === 'spotify:track:' + ID, JSON.stringify(plays));
    const counted = writes.filter(w => w.action === 'recordPlay');
    check('B6 ...and is counted as played', counted.length === 1 && JSON.stringify(counted[0]).includes(ID), JSON.stringify(writes.map(w => w.action)));

    await p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), st(ID, { loading: true }));
    await p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), st(ID, { at: 42 }));
    await p.waitForTimeout(300);
    const playing = await p.evaluate(() => ({ btn: document.getElementById('playBtn').classList.contains('playing'), at: ytPlayer.getCurrentTime(), dur: ytPlayer.getDuration() }));
    check('B7 the SDK saying "playing" shows on the page, with its time', playing.btn && playing.at === 42 && playing.dur === 200, JSON.stringify(playing));

    await p.evaluate(() => toggleMusic()); await p.waitForTimeout(200);
    await p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), st(ID, { paused: true, at: 43 }));
    await p.waitForTimeout(300);
    const paused = await p.evaluate(() => ({ calls: window.__sdk.calls.slice(), btn: document.getElementById('playBtn').classList.contains('playing') }));
    check('B8 pause goes to the SDK, and its "paused" shows', paused.calls.includes('pause') && !paused.btn, JSON.stringify(paused));
    await p.evaluate(() => toggleMusic()); await p.waitForTimeout(200);
    const resumed = await p.evaluate(() => window.__sdk.calls.slice());
    check('B9 play again goes to the SDK as a resume', resumed.filter(c => c === 'resume').length === 1, JSON.stringify(resumed));
    await p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), st(ID, { at: 44 }));

    // The track ends: stopped at 0, listed among the tracks played, as the SDK reports it
    await p.evaluate(() => { window.__nexts = 0; window.playNextByLoop = function () { window.__nexts++; }; });
    await p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), st(ID, { paused: true, at: 0, prev: [ID] }));
    await p.waitForTimeout(300);
    const ended = await p.evaluate(() => ({ nexts: window.__nexts, btn: document.getElementById('playBtn').classList.contains('playing') }));
    check('B10 a track that ends moves on to the next song', ended.nexts === 1 && !ended.btn, JSON.stringify(ended));

    // Connect: the server's error is shown
    await p.evaluate(() => connectSpotify()); await p.waitForTimeout(500);
    check('B11 Connect shows the server\'s sign-in error', dialogs.includes('Spotify sign-in is off in this test'), JSON.stringify(dialogs));

    // Disconnect
    status = { success: true, configured: true, connected: false };
    await p.evaluate(() => disconnectSpotify());
    await p.waitForFunction(() => spotifyPlayerProxy === null, null, { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(300);
    const after = await p.evaluate(() => {
        const el = id => document.getElementById(id);
        return { proxy: spotifyPlayerProxy, device: spotifyDeviceId, connected: spotifyConnected, premium: spotifyPremium, calls: window.__sdk.calls.slice(),
            notConnected: el('spotifyNotConnected') && el('spotifyNotConnected').style.display, card: el('spotifyConnected') && el('spotifyConnected').style.display };
    });
    check('B12 Disconnect signs out on the server', logouts.length === 1 && JSON.parse(logouts[0] || '{}').action === 'logout', JSON.stringify(logouts));
    check('B13 ...lets the SDK\'s player go and forgets the device', after.proxy === null && after.device === null && !after.connected && !after.premium && after.calls.includes('disconnect'), JSON.stringify(after));
    if (configured) check('B14 ...and Settings offers Connect again', after.notConnected === '' && after.card === 'none', JSON.stringify(after));
    check('B15 no errors', errs.length === 0, errs.join(' | '));

    await ctx.close();
    return configured;
}

// ---- C and S: a page of its own per case, on a plain load (no
// ?spotify=), with the account's Spotify link as the page says it
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000) {
    const stop = Date.now() + ms;
    while (Date.now() < stop) {
        if (await fn()) return true;
        await sleep(100);
    }
    return false;
}
const pageUntil = (p, fn, arg, ms = 5000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
// A promise the test lets go of when it says
function gate() {
    let open;
    const g = new Promise(r => { open = r; });
    g.open = open;
    return g;
}
// A Spotify track with nothing else stored (extra: what else it has)
const sp = (n, extra) => ({ title: 'Spotify ' + n, artist: 'Tester', album: '', cover: '', youtube_id: '', mp3_url: '',
    spotify_id: ('S' + n).padEnd(22, 'x'), ...extra });
const uriOf = (put) => (put && put.body.uris && put.body.uris[0]) || '';
const counted = (rec, row) => rec.writes.filter(w => w.action === 'recordPlay' && JSON.stringify(w).includes(row.spotify_id)).length;
// What Settings' status says for a linked account of an app on Spotify's
// Personal tier: connected, and never Premium (/v1/me has no subscription)
const LINKED_STATUS = { success: true, configured: true, connected: true, linked: true, user: { name: 'Test Listener', premium: false, image: '' } };

// One page. o: linked (default true: the page's flag says so; the seeded
// accounts have no Spotify token), mode (the stand-in SDK's), sdk:
// 'blocked', sdkHold (the SDK waits for release(p)), tokenGate (held
// until opened), stub: false (no
// YouTube stand-in yet: the test makes YouTube's player ready itself),
// query (added to the page's address), startWait (how long a track Spotify
// took may take to start; default long: C42 tests it).
// rec.repeats: the repeat requests to Spotify; with rec.switchGate set, the
// page's saves of a song change (switchSong's) wait for it.
// The page's errors and error reports go to sink. A play request is
// answered with rec.putStatuses' next, else rec.putStatus: a status, or
// { status, reason, headers } for Spotify's error body with that reason
// (and those headers); with rec.putGate set, its answer waits for it. With
// rec.tokenGate set, the page's token requests from then on wait for it
// (o.tokenGate holds every one, the player's first included). With
// rec.resolveGate set, YouTube match lookups wait for it; with
// rec.resolveNone, they find nothing; with rec.resolveAbort, they fail (no
// answer: the connection dropped); with rec.resolveUnsaved, the server
// doesn't store what they find. The page's media
// session handlers (the lock screen's, a headset's) are window.__ms[action].
async function openPage(b, APP, sink, o = {}) {
    const ORIGIN = new URL(APP).origin;
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid'), serviceWorkers: 'block' });
    if (o.mode) await ctx.addInitScript((m) => { window.__sdkMode = m; }, o.mode);
    if (o.sdkHold) await ctx.addInitScript(() => { window.__sdkHold = true; });
    await ctx.addInitScript(() => {
        window.__ms = {};
        const ms = navigator.mediaSession;
        if (ms && ms.setActionHandler) {
            const set = ms.setActionHandler.bind(ms);
            ms.setActionHandler = function (name, fn) { window.__ms[name] = fn; return set(name, fn); };
        }
    });
    const p = await ctx.newPage();
    const rec = { puts: [], resolves: [], status: 0, statusDone: 0, tokens: 0, writes: [], logouts: 0, putStatus: 204, putStatuses: [], statusGate: null,
        repeats: [], switchGate: null, switchHeld: 0, putGate: null, tokenGate: null, resolveGate: null, resolveNone: false, resolveAbort: false, resolveUnsaved: false,
        statusAnswer: LINKED_STATUS, playlists: { success: true, playlists: [{ id: 'pl1', name: 'Road Trip', image: '', tracks: 3, owner: 'Me' }] } };
    p.on('pageerror', e => sink.errs.push(tag + e.message));
    await p.route(/youtube\.com|ytimg\.com|spotify\.com|scdn\.co|lrclib\.net/, r => r.abort());
    await p.route('https://sdk.scdn.co/spotify-player.js', async r => {
        if (o.sdk === 'blocked') return r.abort();
        return r.fulfill({ contentType: 'text/javascript', body: STAND_IN_SDK });
    });
    await p.route(/api\.spotify\.com\/v1\/me\/player\/play/, async r => {
        rec.puts.push({ url: r.request().url(), auth: r.request().headers().authorization || '', body: JSON.parse(r.request().postData() || '{}') });
        // Each play request takes the next of putStatuses, then putStatus
        const next = rec.putStatuses.length ? rec.putStatuses.shift() : rec.putStatus;
        const held = rec.putGate;
        if (held) await held;
        const { status, reason, headers } = typeof next === 'object' ? next : { status: next };
        const extra = headers ? { headers } : {};
        if (!reason) return r.fulfill({ status, body: '', ...extra });
        return r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { status, message: 'stand-in', reason } }), ...extra });
    });
    await p.route(/api\.spotify\.com\/v1\/me\/player\/repeat/, r => {
        rec.repeats.push(r.request().method() + ' ' + r.request().url());
        return r.fulfill({ status: 204, body: '' });
    });
    // The player page, saying the account has Spotify linked (or not)
    await p.route(u => u.origin === ORIGIN && u.pathname === '/', async r => {
        if (!r.request().isNavigationRequest()) return r.fallback();
        const res = await r.fetch();
        const body = (await res.text()).replace('const spotifyLinked = false;', 'const spotifyLinked = ' + (o.linked !== false) + ';');
        // The body's length changes: the headers mustn't still give the old one
        const headers = { ...res.headers() };
        delete headers['content-length'];
        delete headers['content-encoding'];
        return r.fulfill({ status: res.status(), headers, body });
    });
    await p.route('**/spotify?action=status', async r => {
        rec.status++;
        const answer = rec.statusAnswer; // what it was when asked
        if (rec.statusGate) await rec.statusGate;
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
        rec.statusDone++;
    });
    await p.route('**/spotify?action=token', async r => {
        rec.tokens++;
        // The server dropped the connection: Spotify won't refresh its token
        if (o.tokenEnded) return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Not authenticated', ended: true }) });
        if (o.tokenGate) await o.tokenGate;
        const held = rec.tokenGate;
        if (held) await held;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ access_token: 'test-token' }) });
    });
    await p.route('**/spotify?action=playlists', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(rec.playlists) }));
    await p.route('**/spotify', r => {
        rec.logouts++;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    // A match for every track; stored when the page names the song (as the
    // server does for an account without Spotify linked)
    await p.route('**/spotify-resolve', async r => {
        const body = JSON.parse(r.request().postData() || '{}');
        rec.resolves.push(body);
        const held = rec.resolveGate;
        if (held) await held;
        if (rec.resolveAbort) return r.abort();
        if (rec.resolveNone) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: false, error: 'No YouTube result found' }) });
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, youtube_id: 'ytMatch0001', cached: true,
            saved: !rec.resolveUnsaved && body.playlist_key !== '' && Number(body.song_index) >= 0 }) });
    });
    await p.route('**/client-error', r => {
        sink.reports.push(tag + (r.request().postData() || ''));
        return r.fulfill({ status: 204, body: '' });
    });
    await p.route('**/save-music', async r => {
        const body = JSON.parse(r.request().postData() || '{}');
        if (READS.includes(body.action)) return r.continue();
        rec.writes.push(body);
        if (body.action === 'switch' && rec.switchGate) {
            rec.switchHeld++;
            await rec.switchGate;
        }
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    await p.goto(APP + (o.query || ''));
    await p.waitForLoadState('load');
    await p.evaluate((ms) => { spotifyStartWaitMs = ms; }, o.startWait || 600000);
    // YouTube's player as a stand-in (window.__yt: what it loaded, and
    // 'cue:' + what it cued; __ytAt: the time each was given to start at, 0
    // for none; __ytResumes: its Play on what it holds); no radio or lyrics
    // lookups; the page's toasts in window.__toasts
    await p.evaluate((install) => {
        window.__yt = [];
        window.__ytAt = [];
        window.__ytResumes = 0;
        window.__ytStub = { _s: 5, _v: '', loadVideoById(id, at) { window.__yt.push(id); window.__ytAt.push(at || 0); this._v = id; this._s = 1; },
            cueVideoById(id, at) { window.__yt.push('cue:' + id); window.__ytAt.push(at || 0); this._v = id; this._s = 5; },
            playVideo() { window.__ytResumes++; this._s = 1; }, pauseVideo() { this._s = 2; }, stopVideo() {}, seekTo() {}, setVolume() {}, getVolume() { return 100; },
            mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
            getVideoUrl() { return this._v ? 'https://www.youtube.com/watch?v=' + this._v : ''; },
            getPlayerState() { return this._s; }, getCurrentTime() { return 0; }, getDuration() { return 200; }, getVideoData() { return {}; }, destroy() {} };
        if (install) { ytPlayer = ytPlayerReal = window.__ytStub; ytPlayerReady = true; }
        window.fetchRadioRecommendations = function () {};
        window.loadLyricsForSong = async function () {};
        window.__toasts = [];
        // The media-session keeper's silent sound (a blob: URL) starting
        window.__keeper = 0;
        const start = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (String(this.src).startsWith('blob:')) window.__keeper++;
            return start.apply(this, arguments);
        };
        const toast = window.showBulkToast;
        window.showBulkToast = function (m) { window.__toasts.push(String(m)); return toast.apply(this, arguments); };
    }, o.stub !== false);
    return { ctx, p, rec };
}

// YouTube's player gets ready now: the page's own onYouTubeIframeAPIReady
// and onReady run, with the stand-in as the player
const youtubeReady = (p) => p.evaluate(() => {
    window.YT.Player = function (id, cfg) { window.__ytCfg = cfg; return window.__ytStub; };
    onYouTubeIframeAPIReady();
    window.__ytCfg.events.onReady({ target: window.__ytStub });
});
// Puts a row in the playing list as its current song (without playing it)
const makeCurrent = (p, row) => p.evaluate((row) => { songsData.push(row); currentSongIndex = songsData.length - 1; return currentSongIndex; }, row);
// ...then asks for it to play (or to be cued), as a tap does; resolves
// with its index and how long the page took to start it
const play = (p, row, cue = false) => p.evaluate(async ({ row, cue }) => {
    songsData.push(row);
    currentSongIndex = songsData.length - 1;
    const t = performance.now();
    await playSongSource(songsData[currentSongIndex], cue);
    return { i: currentSongIndex, ms: Math.round(performance.now() - t) };
}, { row, cue });
// The same row again
const replay = (p, i) => p.evaluate(async (i) => {
    const t = performance.now();
    await playSongSource(songsData[i], false);
    return { i, ms: Math.round(performance.now() - t) };
}, i);
const pageState = (p, i) => p.evaluate((i) => ({ yt: window.__yt.slice(), stored: i == null ? null : songsData[i].youtube_id,
    onSpotify: ytPlayer === spotifyPlayerProxy, onYoutube: ytPlayer === ytPlayerReal, device: spotifyDeviceId, premium: spotifyPremium,
    connected: spotifyConnected, gaveUp: spotifySdkGaveUp, proxy: !!spotifyPlayerProxy,
    created: window.__sdk ? window.__sdk.created : null, calls: window.__sdk ? window.__sdk.calls.slice() : null }), i);
// The held SDK (sdkHold) loads now
const release = (p) => p.evaluate(() => window.__sdkRelease());
const deviceReady = (p, ms = 10000) => pageUntil(p, () => spotifyDeviceId === 'fake-device', null, ms);
// A YouTube song (no Spotify track)
const yt = (n) => ({ title: 'YouTube ' + n, artist: 'Tester', album: '', cover: '', youtube_id: 'plainVideo' + n, mp3_url: '', spotify_id: '' });
// What the SDK's player_state_changed says: the track playing (by id; null
// for none; o.name its title, else its row's for a track of sp()), paused
// or not, still loading (o.loading), at a position (o.at, in seconds), the
// account's repeat (o.repeat: 0 off, 1 the list, 2 the track), and the
// tracks played before it (o.prev)
const titleOf = (id) => { const m = /^S(\d+)x*$/.exec(id || ''); return m ? 'Spotify ' + Number(m[1]) : ''; };
const st = (id, o = {}) => ({ paused: !!o.paused, loading: !!o.loading, position: (o.at || 0) * 1000, duration: 200000, repeat_mode: o.repeat || 0,
    track_window: { current_track: id ? { id, uri: 'spotify:track:' + id, name: o.name !== undefined ? o.name : titleOf(id), linked_from: { id: null, uri: null } } : null,
        previous_tracks: (o.prev || []).map(x => ({ id: x, uri: 'spotify:track:' + x })), next_tracks: [] } });
const emit = (p, state) => p.evaluate((s) => window.__sdk.listeners.player_state_changed(s), state);
// One of the SDK's other events
const fire = (p, type, arg) => p.evaluate(({ type, arg }) => { const f = window.__sdk.listeners[type]; if (f) f(arg); }, { type, arg });
const proxyState = (p) => p.evaluate(() => { const x = spotifyPlayerProxy;
    return x && { state: x._state, track: x._track, lost: x._lost, starting: x._starting, loading: x._loading, time: x._currentTime }; });
const btnPlaying = (p) => p.evaluate(() => document.getElementById('playBtn').classList.contains('playing'));
// Moving on to the next song is counted, not done
const countNexts = (p) => p.evaluate(() => { window.__nexts = 0; window.playNextByLoop = function () { window.__nexts++; }; });
const nexts = (p) => p.evaluate(() => window.__nexts);
// A row plays through Spotify's player, and the SDK says it is playing (at
// s): loading first, as Spotify starts a track
async function stream(p, rec, row, at = 10) {
    const n = rec.puts.length;
    const a = await play(p, row);
    await until(() => rec.puts.length > n);
    await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
    await emit(p, st(row.spotify_id, { loading: true }));
    await emit(p, st(row.spotify_id, { at }));
    await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 1);
    return a;
}

async function runLinked(b, APP) {
    const sink = { errs: [], reports: [] };
    const open = (o) => openPage(b, APP, sink, o);

    // ---- C1-C3, C9-C11, C14: a Premium account, the SDK as it comes
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const s = await pageState(p);
        const linked = await p.evaluate(() => typeof spotifyLinked !== 'undefined' && spotifyLinked === true);
        check('C1 a linked page starts Spotify\'s player as it loads, once, with no Settings visit or status request; its ready says Premium',
            linked && s.created === 1 && s.device === 'fake-device' && s.premium === true && s.connected && rec.status === 0, { linked, ...s, status: rec.status });

        const r1 = sp(1);
        const a1 = await play(p, r1);
        await until(() => rec.puts.length >= 1 && counted(rec, r1) >= 1);
        await sleep(300);
        const s1 = await pageState(p, a1.i);
        check('C2 a Spotify-only row streams on a plain load: one play request for its track, on the device, with the token; nothing looked up or stored; counted once',
            rec.puts.length === 1 && uriOf(rec.puts[0]) === 'spotify:track:' + r1.spotify_id && /device_id=fake-device/.test(rec.puts[0].url)
            && rec.puts[0].auth === 'Bearer test-token' && rec.resolves.length === 0 && s1.stored === '' && s1.yt.length === 0 && s1.onSpotify
            && counted(rec, r1) === 1, { puts: rec.puts, resolves: rec.resolves, s1, counted: counted(rec, r1) });

        const r2 = sp(2, { youtube_id: 'storedMatch1' });
        const a2 = await play(p, r2);
        await until(() => rec.puts.length >= 2);
        await sleep(300);
        const s2 = await pageState(p, a2.i);
        check('C3 a row whose YouTube match was stored earlier streams from Spotify (the repair: no data changed)',
            rec.puts.length === 2 && uriOf(rec.puts[1]) === 'spotify:track:' + r2.spotify_id && s2.yt.length === 0 && s2.onSpotify
            && s2.stored === 'storedMatch1' && rec.resolves.length === 0, { puts: rec.puts.map(uriOf), s2 });

        // A refusal of this track (its error's reason isn't about the page)
        rec.putStatus = { status: 403, reason: 'UNKNOWN' };
        const r10 = sp(10);
        const a10 = await play(p, r10);
        await pageUntil(p, () => window.__yt.length >= 1);
        await sleep(400);
        const s10 = await pageState(p, a10.i);
        check('C9 Spotify refuses the track (403, a reason about the track): the row plays its YouTube match instead, looked up for this page only, counted once',
            rec.puts.length === 3 && uriOf(rec.puts[2]) === 'spotify:track:' + r10.spotify_id && s10.yt.join() === 'ytMatch0001' && s10.onYoutube
            && rec.resolves.length === 1 && rec.resolves[0].playlist_key === '' && Number(rec.resolves[0].song_index) === -1
            && s10.stored === '' && counted(rec, r10) === 1, { puts: rec.puts.map(uriOf), resolves: rec.resolves, s10, counted: counted(rec, r10) });
        rec.putStatus = 204;

        const r11 = sp(11);
        const a11 = await play(p, r11);
        await until(() => rec.puts.length >= 4);
        await sleep(200);
        await p.evaluate(() => { const f = window.__sdk && window.__sdk.listeners.playback_error; if (f) f({ message: 'stand-in: playback_error' }); });
        await pageUntil(p, () => window.__yt.length >= 2);
        await sleep(400);
        const s11 = await pageState(p, a11.i);
        const once = counted(rec, r11);
        await replay(p, a11.i);
        await sleep(400);
        const again = await pageState(p, a11.i);
        check('C10 playback_error: the row moves to YouTube, counted once; played again, it isn\'t sent to Spotify again, nor looked up again',
            uriOf(rec.puts[3]) === 'spotify:track:' + r11.spotify_id && s11.yt.join() === 'ytMatch0001,ytMatch0001' && s11.onYoutube && once === 1
            && rec.puts.length === 4 && again.yt.length === 3 && rec.resolves.length === 2 && again.stored === '',
            { puts: rec.puts.map(uriOf), s11, once, again, resolves: rec.resolves.length });

        // Right after ready, Spotify may not know the device yet (404)
        rec.putStatuses = [404];
        const r16 = sp(16);
        const a16 = await play(p, r16);
        await until(() => rec.puts.length >= 6, 6000);
        await until(() => counted(rec, r16) >= 1);
        await sleep(400);
        const s16 = await pageState(p, a16.i);
        check('C9b the play request answered 404 (Spotify doesn\'t know the device yet): one more try a moment later, and it streams',
            rec.puts.length === 6 && uriOf(rec.puts[4]) === 'spotify:track:' + r16.spotify_id && uriOf(rec.puts[5]) === 'spotify:track:' + r16.spotify_id
            && s16.onSpotify && s16.yt.length === 3 && rec.resolves.length === 2 && counted(rec, r16) === 1, { puts: rec.puts.map(uriOf), s16, resolves: rec.resolves.length });

        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /Road Trip/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const list = await p.evaluate(() => ({ shown: document.getElementById('spotifyUserPlaylists').style.display !== 'none',
            text: document.getElementById('spotifyPlaylistsList').textContent.trim() }));
        await p.evaluate(() => hideSpotifyImportModal());
        rec.playlists = { success: false, error: 'Could not read your Spotify playlists.', refused: true };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /Could not read/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const failed = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        rec.playlists = { success: false, error: 'Could not read your Spotify playlists.', refused: false };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /just now/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const busy = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        const keysSaid = 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.';
        rec.playlists = { success: false, error: keysSaid, refused: false, keys: true };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /credentials|just now/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const keys = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        rec.playlists = { success: true, playlists: [{ id: 'pl1', name: 'Road Trip', image: '', tracks: 3, owner: 'Me' }] };
        check('C11 the import window lists "Your playlists" on a linked page with no Settings visit first; when Spotify turns the link down it says to connect again, and when Spotify only failed, to try again in a moment',
            list.shown && /Road Trip/.test(list.text) && /Could not read your Spotify playlists/.test(failed) && /connect Spotify again/.test(failed)
            && /couldn’t list your playlists just now/.test(busy) && !/connect/.test(busy) && rec.status === 0, { list, failed, busy, status: rec.status });
        check('C11b ...and when the server\'s own Spotify keys are missing or refused, it says so in the server\'s words, as Import everything above it does',
            keys === keysSaid, { keys });

        // Disconnect while Settings' status answer (from before it) is on its way
        rec.statusGate = gate();
        await p.evaluate(() => showSettingsModal());
        await until(() => rec.status >= 1);
        rec.statusAnswer = { success: true, configured: true, connected: false };
        await p.evaluate(() => disconnectSpotify());
        await until(() => rec.status >= 2);
        rec.statusGate.open();
        await until(() => rec.statusDone >= 2);
        await pageUntil(p, () => document.getElementById('spotifyNotConnected').style.display === '');
        await sleep(200);
        const s14 = await p.evaluate(() => ({ connected: spotifyConnected, proxy: spotifyPlayerProxy, created: window.__sdk.created,
            notConnected: document.getElementById('spotifyNotConnected').style.display, card: document.getElementById('spotifyConnected').style.display }));
        check('C14 Disconnect while a status answer from before it is on its way: it stays disconnected, with no new player',
            rec.logouts === 1 && rec.status === 2 && !s14.connected && s14.proxy === null && s14.created === 1 && s14.notConnected === '' && s14.card === 'none', { ...s14, logouts: rec.logouts, status: rec.status });
        await ctx.close();
    }

    // ---- C19-C25, C28: a Premium account, the SDK's events as Spotify sends them
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const pauses = async () => (await pageState(p)).calls.filter(c => c === 'pause').length;

        // A cue, of another Spotify row or of a YouTube song, stops the track Spotify plays
        await stream(p, rec, sp(40));
        const pa0 = await pauses();
        await play(p, sp(41), true);
        const cuedSp = { pauses: await pauses(), proxy: await proxyState(p), onSpotify: (await pageState(p)).onSpotify };
        await stream(p, rec, sp(42));
        const pb0 = await pauses();
        await play(p, yt(1));
        const toYt = { pauses: await pauses(), proxy: await proxyState(p), s: await pageState(p) };
        check('C19 a cue, or a YouTube song, stops what Spotify plays: the cue on Spotify\'s player, the song on YouTube\'s',
            cuedSp.pauses === pa0 + 1 && cuedSp.proxy.track === '' && cuedSp.proxy.state === 5 && cuedSp.onSpotify
            && toYt.pauses === pb0 + 1 && toYt.proxy.track === '' && toYt.s.onYoutube && toYt.s.yt[toYt.s.yt.length - 1] === 'plainVideo1',
            { pa0, cuedSp, pb0, toYt });

        // playback_error once the track plays: a pause, a resume or a seek that failed
        const rD = sp(43);
        await stream(p, rec, rD);
        const d0 = await pageState(p);
        await fire(p, 'playback_error', { message: 'stand-in: a pause failed' });
        await sleep(400);
        const d1 = await pageState(p);
        const failed = await p.evaluate((id) => spotifyTracksFailed.has(id), rD.spotify_id);
        check('C20 playback_error after the track started (a pause, a resume or a seek that failed) changes nothing: it keeps streaming',
            d1.onSpotify && d1.yt.length === d0.yt.length && !failed && rec.resolves.length === 0, { d0, d1, failed, resolves: rec.resolves.length });

        // Another device takes the account's playback (Spotify plays on one at a time)
        const rE = sp(44);
        await stream(p, rec, rE, 30);
        await emit(p, null);
        await sleep(200);
        const e1 = { proxy: await proxyState(p), playing: await btnPlaying(p) };
        const n1 = rec.puts.length;
        await p.evaluate(() => toggleMusic());
        await until(() => rec.puts.length > n1);
        const put1 = rec.puts[rec.puts.length - 1] || { body: {} };
        check('C21 another device takes over (the SDK\'s state goes null): the page shows paused; Play asks Spotify for the track again, where it was',
            e1.proxy.state === 2 && e1.proxy.lost && !e1.playing && rec.puts.length === n1 + 1 && uriOf(put1) === 'spotify:track:' + rE.spotify_id
            && put1.body.position_ms === 30000, { e1, put1 });

        // The device goes offline, and comes back
        await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
        await emit(p, st(rE.spotify_id, { at: 31 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 1);
        await fire(p, 'not_ready', { device_id: 'fake-device' });
        await sleep(200);
        const f1 = { proxy: await proxyState(p), playing: await btnPlaying(p), device: (await pageState(p)).device };
        await fire(p, 'ready', { device_id: 'fake-device' });
        const n2 = rec.puts.length;
        await p.evaluate(() => toggleMusic());
        await until(() => rec.puts.length > n2);
        const put2 = rec.puts[rec.puts.length - 1] || { body: {} };
        check('C22 the device goes offline (not_ready): the page shows paused; once it is back, Play asks for the track again, where it was',
            f1.device === null && f1.proxy.state === 2 && f1.proxy.lost && !f1.playing && rec.puts.length === n2 + 1
            && uriOf(put2) === 'spotify:track:' + rE.spotify_id && put2.body.position_ms === 31000, { f1, put2 });

        // A track that ends: Spotify stops at 0, with it among the tracks played
        await countNexts(p);
        const rF = sp(45);
        await stream(p, rec, rF);
        await emit(p, st(rF.spotify_id, { paused: true, at: 0, prev: [rF.spotify_id] }));
        await sleep(200);
        await emit(p, st(rF.spotify_id, { paused: true, at: 0, prev: [rF.spotify_id] }));
        await sleep(200);
        const g1 = { nexts: await nexts(p), proxy: await proxyState(p) };
        check('C23 a track that ends (paused at 0, listed among the tracks played) moves on once, however often Spotify says so',
            g1.nexts === 1 && g1.proxy.state === 0, g1);

        // Spotify goes on by itself after the track (its autoplay)
        await p.evaluate(() => { window.__nexts = 0; });
        await stream(p, rec, sp(46));
        const other = 'Autoplayed'.padEnd(22, 'z');
        const p0 = await pauses();
        const t0 = Date.now();
        await emit(p, st(other, { at: 0 }));
        await until(async () => (await pauses()) > p0, 6000);
        const waitedMs = Date.now() - t0;
        await emit(p, st(other, { at: 1 }));
        await sleep(200);
        const h1 = { nexts: await nexts(p), proxy: await proxyState(p), waitedMs };
        check('C24 Spotify plays a track of its own after this one (its autoplay): the song ended, once; the other track is paused a moment later',
            h1.nexts === 1 && h1.proxy.state === 0 && waitedMs >= 2500 && waitedMs < 5000, h1);

        // A 404, then another song asked for before the retry
        rec.putStatuses = [404];
        const n3 = rec.puts.length;
        await play(p, sp(47));
        await until(() => rec.puts.length > n3);
        await play(p, yt(2));
        await sleep(1600);
        const k1 = await pageState(p);
        check('C28 the play request answered 404, then another song is asked for: the retry isn\'t sent, and the other song plays',
            rec.puts.length === n3 + 1 && k1.onYoutube && k1.yt[k1.yt.length - 1] === 'plainVideo2', { puts: rec.puts.length - n3, k1 });

        // Spotify's player goes away mid-song
        const rH = sp(48);
        await stream(p, rec, rH);
        const r0 = rec.resolves.length;
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await pageUntil(p, () => window.__yt[window.__yt.length - 1] === 'ytMatch0001');
        await sleep(300);
        const m1 = await pageState(p);
        const at1 = await p.evaluate(() => window.__ytAt[window.__ytAt.length - 1]);
        const lastResolve = rec.resolves[rec.resolves.length - 1] || {};
        check('C25 Spotify\'s player goes away mid-song (authentication_error): the song goes on from its YouTube match, from where it was (0:10), looked up for this page only, counted once',
            !m1.proxy && m1.gaveUp && m1.calls.includes('disconnect') && m1.onYoutube && m1.yt[m1.yt.length - 1] === 'ytMatch0001' && at1 === 10
            && rec.resolves.length === r0 + 1 && lastResolve.playlist_key === '' && counted(rec, rH) === 1, { m1, at1, lastResolve, counted: counted(rec, rH) });
        await ctx.close();
    }

    // ---- C26: Spotify's player goes away while its song is paused
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const rI = sp(49);
        await stream(p, rec, rI, 40);
        await emit(p, st(rI.spotify_id, { paused: true, at: 40 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await pageUntil(p, () => window.__yt.includes('cue:ytMatch0001'));
        const cued = await pageState(p);
        await p.evaluate(() => toggleMusic());
        await pageUntil(p, () => window.__yt.includes('ytMatch0001'));
        await sleep(300);
        const s = await pageState(p);
        const ats = await p.evaluate(() => window.__ytAt.slice());
        check('C26 Spotify\'s player goes away while its song is paused at 0:40: the song waits cued on YouTube at 0:40; Play plays it from there, still counted once',
            cued.yt.join() === 'cue:ytMatch0001' && !cued.proxy && s.yt.join() === 'cue:ytMatch0001,ytMatch0001' && ats.join() === '40,40' && s.onYoutube && counted(rec, rI) === 1
            && rec.resolves.length === 1, { cued, s, ats, counted: counted(rec, rI), resolves: rec.resolves.length });
        await ctx.close();
    }

    // ---- C27: YouTube's player gets ready while a Spotify track streams
    {
        const { ctx, p, rec } = await open({ stub: false });
        await deviceReady(p);
        const rJ = sp(50);
        await stream(p, rec, rJ);
        await youtubeReady(p);
        await sleep(300);
        const s = await pageState(p);
        const px = await proxyState(p);
        check('C27 YouTube\'s player gets ready while a Spotify track streams: it keeps streaming, nothing is cued over it, counted once',
            s.yt.length === 0 && s.onSpotify && px.state === 1 && px.track === rJ.spotify_id && !s.calls.includes('pause') && counted(rec, rJ) === 1,
            { s, px, counted: counted(rec, rJ) });
        await ctx.close();
    }

    // ---- C29: Spotify refuses this page's play requests, or says no Premium
    for (const [name, answer, refused] of [
        ['C29 403 with no reason (a link from before the app asked for user-modify-playback-state, or an account its owner hasn\'t added)', { status: 403 }, true],
        ['C29b 401', { status: 401 }, true],
        ['C29c 403 PREMIUM_REQUIRED', { status: 403, reason: 'PREMIUM_REQUIRED' }, false],
    ]) {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        rec.putStatus = answer;
        const r1 = sp(51), r2 = sp(52);
        await play(p, r1);
        await pageUntil(p, () => window.__yt.includes('ytMatch0001'));
        const a2 = await play(p, r2);
        await sleep(300);
        const s = await pageState(p);
        const t = await p.evaluate(() => ({ toasts: window.__toasts.slice(), refused: typeof spotifyRefused === 'undefined' ? null : spotifyRefused }));
        check(name + ': the song plays its YouTube match, counted once, and so does the next Spotify row, at once, with no play request; the player is let go'
            + (refused ? '; the page says to connect again' : ''),
            rec.puts.length === 1 && !s.proxy && s.calls.includes('disconnect') && s.onYoutube && s.yt.join() === 'ytMatch0001,ytMatch0001'
            && a2.ms < 2500 && counted(rec, r1) === 1 && rec.resolves.length === 2 && rec.resolves.every(r => r.playlist_key === '')
            && t.refused === refused && s.premium === refused
            && (refused ? t.toasts.length === 1 && /connect it again/.test(t.toasts[0]) : t.toasts.length === 0),
            { puts: rec.puts.length, s, a2, counted: counted(rec, r1), resolves: rec.resolves, t });
        await ctx.close();
    }

    // ---- C30: the SDK says no while a Spotify row waits for its device
    for (const mode of ['account_error', 'init_error']) {
        const { ctx, p, rec } = await open({ sdkHold: true, mode });
        const pending = play(p, sp(53));
        await sleep(300);
        await release(p);
        const a = await pending;
        await sleep(300);
        const s = await pageState(p, a.i);
        check(`C30 ${mode} while a Spotify row waits for the device: it stops waiting at once and plays the YouTube match`,
            a.ms < 2000 && s.yt.join() === 'ytMatch0001' && rec.puts.length === 0 && !s.proxy, { a, s });
        await ctx.close();
    }

    // ---- C31: the phone app's page (?app=1), whose own player plays every song
    {
        const { ctx, p, rec } = await open({ query: '?app=1' });
        await sleep(1500);
        const s = await p.evaluate(() => ({ created: window.__sdk ? window.__sdk.created : 0, may: spotifyMayStream(), proxy: !!spotifyPlayerProxy }));
        check('C31 the phone app\'s page (?app=1): Spotify\'s player isn\'t started there, and no token is asked for',
            s.created === 0 && !s.may && !s.proxy && rec.tokens === 0, { ...s, tokens: rec.tokens });
        await ctx.close();
    }

    // ---- C32: back from Spotify's sign-in, with an account Spotify turned away
    {
        const { ctx, p } = await open({ linked: false, query: '?spotify=not-allowed' });
        const text = await p.evaluate(() => { const t = document.querySelector('.m-toast') || document.getElementById('bulkToast'); return t ? t.textContent : ''; });
        check('C32 back from Spotify\'s sign-in with an account Spotify turned away: the page says why',
            /turned this account away/.test(text) && /owner has added/.test(text), text);
        await ctx.close();
    }

    // ---- C5 then C4: the SDK still loading
    {
        const { ctx, p, rec } = await open({ sdkHold: true });
        const a5 = await play(p, sp(5), true);
        await sleep(200);
        const s5 = await pageState(p, a5.i);
        check('C5 a cue before Spotify\'s player is ready doesn\'t wait: cued from a match for now (not stored), and the page still waits on a play',
            a5.ms < 2500 && rec.resolves.length === 1 && rec.resolves[0].playlist_key === '' && Number(rec.resolves[0].song_index) === -1
            && s5.yt.join() === 'cue:ytMatch0001' && s5.stored === '' && s5.gaveUp === false, { a5, resolves: rec.resolves, s5 });

        const r3 = sp(3);
        await p.evaluate((row) => { songsData.push(row); currentSongIndex = songsData.length - 1; playSongSource(songsData[currentSongIndex], false); }, r3);
        await sleep(1500);
        await release(p);
        await until(() => rec.puts.length >= 1, 8000);
        await sleep(300);
        const s4 = await pageState(p);
        check('C4 a row played while the SDK is still loading waits for its device, then streams; no lookup, YouTube untouched',
            rec.puts.length === 1 && uriOf(rec.puts[0]) === 'spotify:track:' + r3.spotify_id && rec.resolves.length === 1 && s4.yt.join() === 'cue:ytMatch0001' && s4.onSpotify,
            { puts: rec.puts.map(uriOf), resolves: rec.resolves.length, s4 });
        await ctx.close();
    }

    // ---- C4b: Play on the restored row, cued on YouTube as the page loaded
    {
        const { ctx, p, rec } = await open({ sdkHold: true, stub: false });
        const r4 = sp(4, { youtube_id: 'storedMatch4' });
        await makeCurrent(p, r4);
        await youtubeReady(p);
        const cued = await p.evaluate(() => window.__yt.slice());
        await p.evaluate(() => { toggleMusic(); });
        await sleep(1000);
        await release(p);
        await until(() => rec.puts.length >= 1, 8000);
        await until(() => counted(rec, r4) >= 1);
        await sleep(300);
        const s = await pageState(p);
        check('C4b Play on the restored row (its match stored earlier, cued on YouTube as the page loaded) while the SDK loads: it streams from Spotify, counted once',
            cued.join() === 'cue:storedMatch4' && rec.puts.length === 1 && uriOf(rec.puts[0]) === 'spotify:track:' + r4.spotify_id && s.yt.join() === 'cue:storedMatch4'
            && s.onSpotify && counted(rec, r4) === 1, { cued, puts: rec.puts.map(uriOf), s, counted: counted(rec, r4) });
        await ctx.close();
    }

    // ---- C17: started on YouTube before the device came; then it comes
    {
        const { ctx, p, rec } = await open({ sdkHold: true });
        const r15 = sp(15, { youtube_id: 'storedMatch15' });
        const a = await play(p, r15);
        const before = await pageState(p, a.i);
        await release(p);
        await deviceReady(p);
        await p.evaluate(() => toggleMusic());
        await sleep(300);
        const paused = await p.evaluate(() => ({ state: window.__ytStub._s, onYoutube: ytPlayer === ytPlayerReal }));
        const putsWhilePaused = rec.puts.length;
        await replay(p, a.i);
        await until(() => rec.puts.length >= 1);
        await sleep(300);
        check('C17 a track that started on YouTube (no device in time) stays there through Pause once the device comes; asked for again, it streams',
            a.ms >= 3500 && before.yt.join() === 'storedMatch15' && before.gaveUp === true && paused.state === 2 && paused.onYoutube && putsWhilePaused === 0
            && rec.puts.length === 1 && uriOf(rec.puts[0]) === 'spotify:track:' + r15.spotify_id && rec.resolves.length === 0,
            { a, before, paused, putsWhilePaused, puts: rec.puts.map(uriOf) });
        await ctx.close();
    }

    // ---- C6: no Premium
    {
        const { ctx, p, rec } = await open({ mode: 'account_error' });
        await pageUntil(p, () => spotifyPremium === false, null, 10000);
        const s0 = await pageState(p);
        const r6 = sp(6);
        const a1 = await play(p, r6);
        const a2 = await replay(p, a1.i);
        await sleep(300);
        const s = await pageState(p, a1.i);
        check('C6 no Premium (account_error): the player is let go; a Spotify row plays its YouTube match at once, looked up once for two plays, never stored',
            !s0.proxy && s0.calls.includes('disconnect') && a1.ms < 2500 && a2.ms < 2500 && s.yt.join() === 'ytMatch0001,ytMatch0001' && rec.resolves.length === 1
            && rec.resolves[0].playlist_key === '' && s.stored === '' && rec.puts.length === 0, { s0, a1, a2, s, resolves: rec.resolves });
        // Even where Settings' status says Premium, the SDK said otherwise
        rec.statusAnswer = { ...LINKED_STATUS, user: { ...LINKED_STATUS.user, premium: true } };
        await p.evaluate(() => showSettingsModal());
        await pageUntil(p, () => /Test Listener/.test(document.getElementById('spotifyUserInfo').textContent));
        await sleep(300);
        const info = await p.evaluate(() => document.getElementById('spotifyUserInfo').textContent);
        const later = await pageState(p);
        check('C6 ...and Settings shows the account without a PREMIUM badge, even with a status saying Premium; no new player',
            /Test Listener/.test(info) && !/PREMIUM/.test(info) && later.premium === false && later.created === 1 && !later.proxy, { info, later });
        await ctx.close();
    }

    // ---- C7: the SDK never reports a device
    {
        const { ctx, p, rec } = await open({ mode: 'silent' });
        await pageUntil(p, () => window.__sdk && window.__sdk.created === 1);
        const a7 = await play(p, sp(7));
        const a8 = await play(p, sp(8));
        await sleep(300);
        const s7 = await pageState(p, a7.i);
        const s8 = await pageState(p, a8.i);
        check('C7 the SDK never reports a device: the first Spotify row waits about 4 s, then plays YouTube; the next doesn\'t wait; nothing stored',
            a7.ms >= 3500 && a7.ms < 9000 && a8.ms < 2500 && s8.yt.join() === 'ytMatch0001,ytMatch0001' && rec.resolves.length === 2
            && rec.resolves.every(r => r.playlist_key === '') && s7.stored === '' && s8.stored === '' && s8.gaveUp === true,
            { a7, a8, s8, resolves: rec.resolves });
        await ctx.close();
    }

    // ---- C8: the SDK can't load, or can't start
    for (const [name, o] of [['C8 the SDK script can\'t load', { sdk: 'blocked' }], ['C8b the SDK says initialization_error (no EME here)', { mode: 'init_error' }]]) {
        const { ctx, p, rec } = await open(o);
        await pageUntil(p, () => spotifySdkGaveUp === true && !spotifyPlayerProxy);
        const s0 = await pageState(p);
        const a = await play(p, sp(9));
        await sleep(300);
        const s = await pageState(p, a.i);
        check(name + ': no wait; a Spotify row plays YouTube for this page, nothing stored' + (o.mode ? '; its player is let go' : ''),
            s0.gaveUp && a.ms < 2500 && s.yt.join() === 'ytMatch0001' && rec.resolves.length === 1 && rec.resolves[0].playlist_key === '' && s.stored === ''
            && (!o.mode || (s0.created === 1 && s0.calls.includes('disconnect'))), { s0, a, s, resolves: rec.resolves });
        await ctx.close();
    }

    // ---- C12: one player, however many ask while the first one starts
    {
        const tokenGate = gate();
        const { ctx, p, rec } = await open({ tokenGate });
        await until(() => rec.tokens >= 1);
        await pageUntil(p, () => !!window.Spotify);
        await p.evaluate(() => { initSpotifyPlayer(); initSpotifyPlayer(); showSettingsModal(); });
        await until(() => rec.status >= 1);
        await sleep(500);
        tokenGate.open();
        await deviceReady(p);
        await sleep(300);
        const s = await pageState(p);
        check('C12 one player when the SDK, Settings and two more starts ask while the first start waits for its token',
            s.created === 1 && s.device === 'fake-device' && rec.tokens === 1, { ...s, tokens: rec.tokens });
        await ctx.close();
    }

    // ---- C13: YouTube's player gets ready after Spotify's device
    {
        const { ctx, p } = await open({ stub: false });
        await deviceReady(p);
        await makeCurrent(p, sp(12));
        await youtubeReady(p);
        await sleep(300);
        const s = await p.evaluate(() => ({ yt: window.__yt.slice(), onSpotify: ytPlayer === spotifyPlayerProxy, state: spotifyPlayerProxy && spotifyPlayerProxy._state }));
        check('C13 YouTube\'s player gets ready after Spotify\'s device: the Spotify-only current row is cued on Spotify, and YouTube never gets its id',
            s.yt.length === 0 && s.onSpotify && s.state === 5, s);
        await ctx.close();
    }

    // ---- C16 then C15: an account without Spotify linked
    {
        const { ctx, p, rec } = await open({ linked: false, stub: false });
        await makeCurrent(p, sp(14));
        await p.evaluate(() => { pendingPlay = true; });
        await youtubeReady(p);
        await pageUntil(p, () => window.__yt.length >= 1);
        await sleep(300);
        const s16 = await pageState(p);
        check('C16 Play pressed before YouTube\'s player was ready, on a Spotify-only row: it plays once YouTube is (it used to be dropped)',
            s16.yt.join() === 'ytMatch0001', s16);

        const s0 = await pageState(p);
        const r13 = sp(13);
        const a = await play(p, r13);
        await sleep(300);
        const s = await pageState(p, a.i);
        const last = rec.resolves[rec.resolves.length - 1] || {};
        const active = await p.evaluate(() => String(activePlaylistId));
        check('C15 an unlinked page on a server with Spotify: no player, no token asked; a Spotify row\'s match is stored as before',
            !s0.connected && s0.created === 0 && rec.tokens === 0 && String(last.playlist_key) === active && Number(last.song_index) === a.i && s.stored === 'ytMatch0001',
            { s0, tokens: rec.tokens, last, active, a, stored: s.stored });
        await ctx.close();
    }

    // ---- C33-C41, C48: a Premium account, the SDK as v1.10 behaves
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        // What reached the SDK's playback (not activateElement, which a tap also calls)
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate');
        const failed = (id) => p.evaluate((id) => spotifyTracksFailed.has(id), id);
        const afterPut = async (n) => { await until(() => rec.puts.length > n); await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading); };

        // Paused, then another device takes the playback: the SDK holds
        // nothing to resume (a resume would fail), so Play asks again
        const rA = sp(60);
        await stream(p, rec, rA, 20);
        const keeper = await p.evaluate(() => window.__keeper);
        check('C48 while Spotify streams, the media controls stay on this page (the keeper\'s silent sound runs, as Android needs)', keeper >= 1, { keeper });
        await p.evaluate(() => toggleMusic());
        await emit(p, st(rA.spotify_id, { paused: true, at: 20 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        await emit(p, null);
        await sleep(200);
        const a0 = { proxy: await proxyState(p), playing: await btnPlaying(p) };
        const c0 = (await calls()).length;
        const n0 = rec.puts.length;
        await p.evaluate(() => toggleMusic());
        await until(() => rec.puts.length > n0);
        await sleep(300);
        const putA = rec.puts[rec.puts.length - 1] || { body: {} };
        const a1 = { calls: (await calls()).slice(c0), s: await pageState(p) };
        check('C33 paused, then another device takes the playback: Play asks Spotify for the track again, where it was (not a resume the SDK can\'t do)',
            a0.proxy.lost && a0.proxy.state === 2 && !a0.playing && rec.puts.length === n0 + 1 && uriOf(putA) === 'spotify:track:' + rA.spotify_id
            && putA.body.position_ms === 20000 && !a1.calls.includes('resume') && a1.s.onSpotify && a1.s.yt.length === 0, { a0, putA, a1 });

        // The track starts loading, then Spotify can't play it
        const rB = sp(61);
        const r0 = rec.resolves.length;
        const n1 = rec.puts.length;
        const aB = await play(p, rB);
        await afterPut(n1);
        await emit(p, st(rB.spotify_id, { loading: true }));
        await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        await sleep(300);
        const sB = await pageState(p, aB.i);
        check('C34 the track starts loading, then playback_error: it plays its YouTube match instead, counted once, and isn\'t asked of Spotify again',
            sB.onYoutube && sB.yt[sB.yt.length - 1] === 'ytMatch0001' && rec.resolves.length === r0 + 1 && counted(rec, rB) === 1 && await failed(rB.spotify_id),
            { sB, counted: counted(rec, rB) });

        // The next track's catch-up reads the one before (Spotify hasn't switched yet)
        const rC = sp(62), rD = sp(63);
        await stream(p, rec, rC, 150);
        const n2 = rec.puts.length;
        await play(p, rD);
        await afterPut(n2);
        await sleep(200);
        const c1 = await proxyState(p);
        await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
        const movedD = await pageUntil(p, () => ytPlayer === ytPlayerReal);
        await sleep(300);
        const sD = await pageState(p);
        check('C35 the next track\'s catch-up reads the track before (Spotify hasn\'t switched yet): none of its time counts, and a playback_error still moves the new one to YouTube',
            c1.track === rD.spotify_id && c1.state === 3 && c1.starting && c1.time === 0 && await failed(rD.spotify_id)
            && movedD && sD.onYoutube && sD.yt[sD.yt.length - 1] === 'ytMatch0001', { c1, movedD, sD });

        // Paused (the media key) while the next track starts
        const rE = sp(64), rF = sp(65);
        await stream(p, rec, rE);
        const n3 = rec.puts.length;
        await play(p, rF);
        await afterPut(n3);
        const c2 = (await calls()).length;
        const st3 = await p.evaluate(() => ytPlayer.getPlayerState());
        const t3 = rec.tokens;
        await p.evaluate(() => toggleMusic());
        const afterBtn = { calls: (await calls()).slice(c2) };
        await p.evaluate(() => ytPlayer.pauseVideo());
        const held = { calls: (await calls()).slice(c2), shown: await p.evaluate(() => ytPlayer.getPlayerState()), playing: await btnPlaying(p) };
        await emit(p, st(rF.spotify_id, { loading: true }));
        await emit(p, st(rF.spotify_id, { at: 0 }));
        await sleep(300);
        // (a play request from the button would come after a token fetch:
        // counted once the track has started)
        const e1 = { calls: (await calls()).slice(c2), proxy: await proxyState(p), playing: await btnPlaying(p), puts: rec.puts.length - n3, tokens: rec.tokens - t3 };
        check('C36 the media key pauses a track still starting: nothing reaches the SDK until it starts, then it is paused (the page\'s own button meanwhile does nothing)',
            st3 === 3 && afterBtn.calls.length === 0 && held.calls.length === 0 && held.shown === 2 && !held.playing
            && e1.calls.join() === 'pause' && e1.proxy.state === 2 && !e1.playing && e1.puts === 1 && e1.tokens === 0, { st3, afterBtn, held, e1 });

        // The account repeats the track (repeat_mode): turned off, once for the track
        const rG = sp(66);
        const q0 = rec.repeats.length;
        const n4 = rec.puts.length;
        await play(p, rG);
        await afterPut(n4);
        await emit(p, st(rG.spotify_id, { loading: true, repeat: 2 }));
        await emit(p, st(rG.spotify_id, { at: 1, repeat: 2 }));
        await emit(p, st(rG.spotify_id, { at: 2, repeat: 2 }));
        await until(() => rec.repeats.length > q0);
        await sleep(300);
        check('C37 the account has repeat on: the page turns it off on its device, once for the track, so the track\'s end is seen',
            rec.repeats.length === q0 + 1 && /^PUT /.test(rec.repeats[q0]) && /state=off/.test(rec.repeats[q0]) && /device_id=fake-device/.test(rec.repeats[q0]),
            rec.repeats.slice(q0));

        // Repeat one, and Spotify follows the track with one of its own
        await p.evaluate(() => { loopMode = 'single'; });
        const rH = sp(67);
        await stream(p, rec, rH);
        const n5 = rec.puts.length;
        await emit(p, st('Autoplayed'.padEnd(22, 'z'), { at: 0 }));
        await until(() => rec.puts.length > n5);
        await sleep(300);
        const putH = rec.puts[rec.puts.length - 1] || { body: {} };
        check('C38 repeat one, and Spotify follows the track with one of its own (its autoplay): the page asks for its track again, from the start',
            rec.puts.length === n5 + 1 && uriOf(putH) === 'spotify:track:' + rH.spotify_id && !putH.body.position_ms, { puts: rec.puts.slice(n5).map(uriOf), putH });

        // Repeat one, the track ends: what the SDK still holds is the end of
        // its last play, not the new start
        const rI = sp(68);
        await stream(p, rec, rI);
        const n6 = rec.puts.length;
        await emit(p, st(rI.spotify_id, { paused: true, at: 0, prev: [rI.spotify_id] }));
        await afterPut(n6);
        await sleep(300);
        const i1 = { proxy: await proxyState(p) };
        const c3 = (await calls()).length;
        await p.evaluate(() => ytPlayer.pauseVideo());
        await emit(p, st(rI.spotify_id, { loading: true }));
        await emit(p, st(rI.spotify_id, { at: 0 }));
        await sleep(300);
        const i2 = { proxy: await proxyState(p), calls: (await calls()).slice(c3), playing: await btnPlaying(p) };
        check('C39 repeat one, the track ends: it is asked for again; the end of its last play (what the SDK still holds) isn\'t taken for the new start, and a pause meanwhile holds',
            rec.puts.length === n6 + 1 && uriOf(rec.puts[n6]) === 'spotify:track:' + rI.spotify_id && i1.proxy.state === 3 && i1.proxy.starting
            && i2.calls.join() === 'pause' && i2.proxy.state === 2 && !i2.playing, { i1, i2 });
        await p.evaluate(() => { loopMode = 'playlist'; });

        // Too many requests (429): from YouTube until Spotify's wait is over
        rec.putStatuses = [{ status: 429 }];
        const rJ = sp(69), rK = sp(70), rL = sp(71);
        const n7 = rec.puts.length;
        const r1 = rec.resolves.length;
        await play(p, rJ);
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        const aK = await play(p, rK);
        await sleep(300);
        const j1 = { puts: rec.puts.length - n7, failed: [await failed(rJ.spotify_id), await failed(rK.spotify_id)], s: await pageState(p),
            wait: await p.evaluate(() => Math.round((spotifyBackoffUntil - Date.now()) / 1000)) };
        await p.evaluate(() => { spotifyBackoffUntil = 0; });
        await play(p, rL);
        await until(() => rec.puts.length > n7 + 1);
        await sleep(200);
        check('C40 Spotify says too many requests (429): the song plays from YouTube (the track isn\'t barred), and so does the next one, at once, with no play request; once the wait is over, Spotify tracks stream again',
            j1.puts === 1 && !j1.failed[0] && !j1.failed[1] && aK.ms < 2500 && j1.s.onYoutube && rec.resolves.length === r1 + 2
            && j1.wait >= 28 && j1.wait <= 30
            && rec.puts.length === n7 + 2 && uriOf(rec.puts[n7 + 1]) === 'spotify:track:' + rL.spotify_id, { j1, aK, puts: rec.puts.slice(n7).map(uriOf) });

        // A 429 whose Retry-After the browser may read (Spotify's answer has
        // to expose it, Access-Control-Expose-Headers): that is the wait
        rec.putStatuses = [{ status: 429, headers: { 'Retry-After': '120', 'Access-Control-Expose-Headers': 'Retry-After' } }];
        await play(p, sp(79));
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        const wait120 = await p.evaluate(() => Math.round((spotifyBackoffUntil - Date.now()) / 1000));
        await p.evaluate(() => { spotifyBackoffUntil = 0; });
        check('C40b a 429 whose Retry-After the browser may read (120): Spotify isn\'t asked again for that long', wait120 >= 118 && wait120 <= 120, { wait120 });

        // (Last on this page: it holds for the page) The app's quota is used up
        rec.putStatuses = [{ status: 429, reason: 'QUOTA_EXCEEDED' }];
        const rM = sp(72), rN = sp(73);
        const n8 = rec.puts.length;
        const t0 = await p.evaluate(() => window.__toasts.length);
        await play(p, rM);
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        await play(p, rN);
        await sleep(300);
        const m1 = { puts: rec.puts.length - n8, toasts: await p.evaluate((t0) => window.__toasts.slice(t0), t0), failed: await failed(rM.spotify_id), s: await pageState(p) };
        // Not a 429's wait: with that over, still none
        await p.evaluate(() => { spotifyBackoffUntil = 0; });
        await play(p, sp(59));
        await sleep(300);
        const m2 = { puts: rec.puts.length - n8, toasts: await p.evaluate((t0) => window.__toasts.length - t0, t0), s: await pageState(p) };
        check('C41 Spotify says the app\'s quota is used up (429 QUOTA_EXCEEDED): Spotify songs play from YouTube from now on, with no more play requests; the page says so once',
            m1.puts === 1 && m1.toasts.length === 1 && /limit/.test(m1.toasts[0]) && !m1.failed && m1.s.onYoutube
            && m2.puts === 1 && m2.toasts === 1 && m2.s.onYoutube, { m1, m2 });
        await ctx.close();
    }

    // ---- C42: a track Spotify took but never starts
    {
        const { ctx, p, rec } = await open({ startWait: 1000 });
        await deviceReady(p);
        const rO = sp(74);
        const a = await play(p, rO);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => ytPlayer === ytPlayerReal, null, 5000);
        await sleep(300);
        const s = await pageState(p, a.i);
        const barred = await p.evaluate((id) => spotifyTracksFailed.has(id), rO.spotify_id);
        check('C42 Spotify takes a track but never starts it: after a while it plays its YouTube match instead (and Spotify is told to stop), counted once',
            s.onYoutube && s.yt.join() === 'ytMatch0001' && barred && counted(rec, rO) === 1 && s.calls.includes('pause'), { s, barred, counted: counted(rec, rO) });
        await ctx.close();
    }

    // ---- C43: Spotify turns the token down before anything plays
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        await pageUntil(p, () => window.__sdk.token !== undefined);
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await sleep(300);
        const before = await p.evaluate(() => window.__toasts.slice());
        await play(p, sp(75));
        await pageUntil(p, () => window.__yt.includes('ytMatch0001'));
        await sleep(300);
        const after = await p.evaluate(() => window.__toasts.slice());
        const s = await pageState(p);
        await play(p, sp(58));
        await pageUntil(p, () => window.__yt.length >= 2);
        await sleep(300);
        const later = await p.evaluate(() => window.__toasts.slice());
        check('C43 Spotify turns its token down before anything plays (authentication_error): nothing said then; the next Spotify song plays from YouTube, and the page says to connect again, once',
            before.length === 0 && after.length === 1 && /connect it again/.test(after[0]) && !s.proxy && rec.puts.length === 0 && s.onYoutube
            && later.length === 1, { before, after, later, s, puts: rec.puts.length });
        await ctx.close();
    }

    // ---- C44: Spotify plays another copy of the track (relinked) without saying so
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        await countNexts(p);
        const rQ = sp(76);
        await play(p, rQ);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const copy = 'Relinked'.padEnd(22, 'r');
        await emit(p, st(copy, { loading: true, name: rQ.title }));
        await emit(p, st(copy, { at: 5, name: rQ.title }));
        await sleep(300);
        const q1 = { proxy: await proxyState(p), playing: await btnPlaying(p) };
        await emit(p, st(copy, { paused: true, at: 0, prev: [copy], name: rQ.title }));
        await emit(p, st(copy, { paused: true, at: 0, prev: [copy], name: rQ.title }));
        await sleep(300);
        const q2 = { proxy: await proxyState(p), nexts: await nexts(p) };
        check('C44 Spotify plays another copy of the track (relinked), under its title, without saying it swapped it: it counts as the track; it plays, then ends once',
            q1.proxy.state === 1 && q1.playing && q1.proxy.time === 5 && q2.nexts === 1 && q2.proxy.state === 0, { q1, q2 });
        await ctx.close();
    }

    // ---- C45: Settings: connected, but not a link (its Spotify account is another account's here)
    {
        const { ctx, p, rec } = await open({ linked: false });
        rec.statusAnswer = { ...LINKED_STATUS, linked: false };
        await p.evaluate(() => showSettingsModal());
        await until(() => rec.statusDone >= 1);
        await sleep(800);
        const s = await pageState(p);
        const card = await p.evaluate(() => document.getElementById('spotifyConnected').style.display);
        check('C45 Settings with a connection that isn\'t a link (its Spotify account is another account\'s here): the card shows it connected, but no player starts',
            card === '' && !s.connected && !s.proxy && !s.created && rec.tokens === 0, { s, card, tokens: rec.tokens });
        await ctx.close();
    }

    // ---- C46: Pause while a tapped Spotify row is still being saved as the current one
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const rows = [yt(3), sp(77)];
        const i0 = await p.evaluate((rows) => { songsData.push(...rows); return songsData.length - 2; }, rows);
        await p.evaluate((i) => switchSong(i), i0);
        await pageUntil(p, () => !isChangingSong && window.__yt.includes('plainVideo3'));
        rec.switchGate = gate();
        const n0 = rec.puts.length;
        await p.evaluate((i) => { window.__switching = switchSong(i); }, i0 + 1);
        await until(() => rec.puts.length > n0, 8000);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await emit(p, st(rows[1].spotify_id, { loading: true }));
        await emit(p, st(rows[1].spotify_id, { at: 1 }));
        await until(() => rec.switchHeld >= 1, 8000);
        const w0 = await p.evaluate(() => ({ changing: isChangingSong, index: currentSongIndex, resumes: window.__ytResumes, calls: window.__sdk.calls.length }));
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        const w1 = await p.evaluate(() => ({ resumes: window.__ytResumes, calls: window.__sdk.calls.slice(), track: spotifyPlayerProxy._track, onSpotify: ytPlayer === spotifyPlayerProxy }));
        rec.switchGate.open();
        await p.evaluate(() => window.__switching);
        check('C46 Pause pressed while a tapped Spotify row is still being saved as the current one: it pauses that row on Spotify, not the YouTube song before it',
            w0.changing && w0.index === i0 && w1.calls.slice(w0.calls).join() === 'pause' && w1.resumes === w0.resumes && w1.track === rows[1].spotify_id && w1.onSpotify,
            { w0, w1 });
        await ctx.close();
    }

    // ---- C47: the device goes offline mid-song, and Play is pressed before it is back
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const rR = sp(78);
        await stream(p, rec, rR, 50);
        await fire(p, 'not_ready', { device_id: 'fake-device' });
        await sleep(200);
        const n0 = rec.puts.length;
        await p.evaluate(() => { toggleMusic(); });
        await sleep(500);
        await fire(p, 'ready', { device_id: 'fake-device' });
        await until(() => rec.puts.length > n0, 6000);
        await sleep(300);
        const put = rec.puts[rec.puts.length - 1] || { body: {} };
        const s = await pageState(p);
        check('C47 the device goes offline mid-song and Play is pressed before it is back: once it is, the song goes on where it was, counted once',
            rec.puts.length === n0 + 1 && uriOf(put) === 'spotify:track:' + rR.spotify_id && put.body.position_ms === 50000 && s.onSpotify
            && counted(rec, rR) === 1 && s.yt.length === 0, { put, s, counted: counted(rec, rR) });
        await ctx.close();
    }

    // ---- C49: the song Spotify plays, asked for again (its row, Jump back in, a search hit)
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        // What the page showed (its player's states, in order)
        await p.evaluate(() => {
            window.__shown = [];
            const f = window.onPlayerStateChange;
            window.onPlayerStateChange = function (e) { window.__shown.push(e.data); return f.apply(this, arguments); };
        });
        const shown = () => p.evaluate(() => window.__shown.slice());
        const rS = sp(80);
        const aS = await stream(p, rec, rS, 90);
        await p.evaluate(() => { window.__shown = []; });
        const n0 = rec.puts.length;
        const c0 = (await calls()).length;
        await replay(p, aS.i);
        await sleep(400);
        const s1 = { puts: rec.puts.length - n0, calls: (await calls()).slice(c0), proxy: await proxyState(p), shown: await shown(), counted: counted(rec, rS), playing: await btnPlaying(p) };
        check('C49 the song Spotify plays, asked for again (its row, Jump back in): it starts over on the play Spotify holds (a seek to 0; no new play request, whose start the old play\'s news could pass for), counted again, never shown paused',
            s1.puts === 0 && s1.calls.join() === 'seek' && s1.proxy.state === 1 && s1.proxy.time < 1 && !s1.shown.includes(2) && s1.counted === 2 && s1.playing, s1);

        // Paused at 1:30, then asked for again
        await p.evaluate(() => toggleMusic());
        await emit(p, st(rS.spotify_id, { paused: true, at: 90 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        await p.evaluate(() => { window.__shown = []; });
        const n1 = rec.puts.length;
        const c1 = (await calls()).length;
        await replay(p, aS.i);
        await sleep(200);
        const mid = { calls: (await calls()).slice(c1), time: (await proxyState(p)).time };
        await emit(p, st(rS.spotify_id, { at: 0 }));
        await sleep(300);
        const s2 = { puts: rec.puts.length - n1, mid, proxy: await proxyState(p), shown: await shown(), playing: await btnPlaying(p) };
        check('C49b ...paused at 1:30, then asked for again: it goes to 0 and plays there (a seek, then a resume; no new play request)',
            s2.puts === 0 && s2.mid.calls.join() === 'seek,resume' && s2.mid.time === 0 && s2.proxy.state === 1 && s2.playing
            && s2.shown[s2.shown.length - 1] === 1, s2);
        await ctx.close();
    }

    // ---- C50: a play request that gets no answer at all (a stalled connection)
    {
        const { ctx, p, rec } = await open({ startWait: 1000 });
        await deviceReady(p);
        rec.putGate = gate();
        const rT = sp(81);
        const aT = await play(p, rT);
        await until(() => rec.puts.length >= 1);
        const mid = await proxyState(p);
        const moved = await pageUntil(p, () => ytPlayer === ytPlayerReal, null, 5000);
        await sleep(200);
        const s = await pageState(p, aT.i);
        const barred = await p.evaluate((id) => spotifyTracksFailed.has(id), rT.spotify_id);
        // The answer comes after all: nothing changes
        rec.putGate.open();
        rec.putGate = null;
        await sleep(300);
        const after = await pageState(p, aT.i);
        const n = rec.puts.length;
        const rU = sp(82);
        await play(p, rU);
        await until(() => rec.puts.length > n);
        check('C50 a play request that gets no answer at all: after the start wait the song plays from YouTube (the track isn\'t barred), the late answer changes nothing, and the next Spotify track asks Spotify again',
            mid.state === 3 && mid.loading && moved && s.onYoutube && s.yt.join() === 'ytMatch0001' && !barred && counted(rec, rT) === 1
            && after.onYoutube && after.yt.join() === 'ytMatch0001' && uriOf(rec.puts[n]) === 'spotify:track:' + rU.spotify_id, { mid, moved, s, barred, after, puts: rec.puts.map(uriOf) });
        await ctx.close();
    }

    // ---- C50b: the token for the play request doesn't come (the server's
    // own refresh stalls), and comes while the song's YouTube match is looked up
    {
        const { ctx, p, rec } = await open({ startWait: 1000 });
        await deviceReady(p);
        rec.tokenGate = gate();
        rec.resolveGate = gate();
        const t0 = rec.tokens;
        const rT = sp(108);
        await play(p, rT);
        const asked = await until(() => rec.tokens > t0, 3000);
        // The start wait passes: the song goes to YouTube, whose match is looked up
        const looked = await until(() => rec.resolves.length >= 1, 4000);
        rec.tokenGate.open();
        rec.tokenGate = null;
        await sleep(500);
        const puts = rec.puts.length;
        rec.resolveGate.open();
        rec.resolveGate = null;
        const moved = await pageUntil(p, () => ytPlayer === ytPlayerReal, null, 3000);
        await sleep(200);
        const s = await pageState(p);
        const barred = await p.evaluate((id) => spotifyTracksFailed.has(id), rT.spotify_id);
        check('C50b the token for the play request doesn\'t come: after the start wait the song plays from YouTube (not barred), and the token, coming while its match is looked up, sends no play request',
            asked && looked && puts === 0 && moved && s.onYoutube && s.yt.join() === 'ytMatch0001' && !barred && rec.puts.length === 0,
            { asked, looked, puts, moved, s, barred, all: rec.puts.length });
        await ctx.close();
    }

    // ---- C51: the browser holds the sound back before Spotify says anything of this track (a copy it swapped in without saying so)
    // Its paused state isn't the track's yet, so only the held-back flag keeps
    // the start wait (600 ms here) from moving it to YouTube and barring it.
    {
        const { ctx, p, rec } = await open({ startWait: 600 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const rV = sp(83);
        await play(p, rV);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const copy = 'Relinked'.padEnd(22, 'v');
        // As v1.10 says it: loading, autoplay_failed, then loaded and paused
        await emit(p, st(copy, { loading: true, name: rV.title }));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { paused: true, at: 0, name: rV.title }));
        await sleep(900);
        // A pause, resume or seek from before failing now (as v1.10 says it)
        // isn't the track's either
        await fire(p, 'playback_error', { message: 'Cannot perform operation; no list was loaded.' });
        await sleep(200);
        const v1 = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), playing: await btnPlaying(p),
            yt: (await pageState(p)).yt, failed: await p.evaluate((id) => spotifyTracksFailed.has(id), rV.spotify_id) };
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        const resumed = (await calls()).slice(c0);
        await emit(p, st(copy, { at: 1, name: rV.title }));
        await sleep(300);
        const v2 = { proxy: await proxyState(p), playing: await btnPlaying(p), puts: rec.puts.length };
        // Past the start wait that Play started: still the track, on Spotify
        await sleep(800);
        const v3 = { proxy: await proxyState(p), playing: await btnPlaying(p), yt: (await pageState(p)).yt,
            failed: await p.evaluate((id) => spotifyTracksFailed.has(id), rV.spotify_id) };
        check('C51 the browser holds the sound back before Spotify says anything of the track (a copy it swapped in without saying so): past the start wait, and after a playback_error, it is neither moved to YouTube nor barred, it shows paused, and Play resumes it there; then it counts as the track, still past the start wait Play started',
            v1.yt.length === 0 && !v1.failed && v1.proxy.state === 2 && v1.shown === 2 && !v1.playing && resumed.join() === 'resume' && v2.proxy.state === 1 && v2.playing && v2.puts === 1
            && v3.proxy.state === 1 && v3.playing && v3.yt.length === 0 && !v3.failed, { v1, resumed, v2, v3 });
        await ctx.close();
    }

    // ---- C52: Spotify fails the play request (503), or still doesn't know the device after one more try (404 twice)
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const failed = (id) => p.evaluate((id) => spotifyTracksFailed.has(id), id);
        rec.putStatuses = [503];
        const rW = sp(84);
        const aW = await play(p, rW);
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        await sleep(200);
        const w1 = { s: await pageState(p), failed: await failed(rW.spotify_id), puts: rec.puts.length };
        rec.putStatuses = [404, 404];
        const rX = sp(85);
        await play(p, rX);
        await until(() => rec.puts.length >= 3, 6000);
        await pageUntil(p, () => ytPlayer === ytPlayerReal && window.__yt.length >= 2);
        await sleep(200);
        const w2 = { s: await pageState(p), failed: await failed(rX.spotify_id), puts: rec.puts.length };
        const n = rec.puts.length;
        await replay(p, aW.i);
        await until(() => rec.puts.length > n);
        check('C52 Spotify fails the play request (503), or still doesn\'t know the device after one more try (404 twice): the song plays from YouTube this time, and the track is asked of Spotify again next time',
            w1.s.onYoutube && !w1.failed && w1.puts === 1 && w2.s.onYoutube && !w2.failed && w2.puts === 3 && uriOf(rec.puts[n]) === 'spotify:track:' + rW.spotify_id,
            { w1, w2, puts: rec.puts.map(uriOf) });
        await ctx.close();
    }

    // ---- C53: Spotify can't play the track; the lock screen's pause while its YouTube match is looked up
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const rY = sp(86);
        await play(p, rY);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        rec.resolveGate = gate();
        const r0 = rec.resolves.length;
        await emit(p, st(rY.spotify_id, { loading: true }));
        await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
        await until(() => rec.resolves.length > r0);
        await p.evaluate(() => window.__ms.pause());
        const shown = await p.evaluate(() => ytPlayer.getPlayerState());
        rec.resolveGate.open();
        rec.resolveGate = null;
        await pageUntil(p, () => window.__yt.length > 0);
        await sleep(300);
        const s = { ...(await pageState(p)), playing: await btnPlaying(p), ytState: await p.evaluate(() => window.__ytStub._s) };
        check('C53 Spotify can\'t play the track, and the lock screen\'s pause comes while its YouTube match is looked up: the match waits cued, it doesn\'t start',
            shown === 2 && s.onYoutube && s.yt.join() === 'cue:ytMatch0001' && s.ytState === 5 && !s.playing, { shown, s });
        await ctx.close();
    }

    // ---- C54: only a cue on Spotify's player when it goes away, while another song's match is looked up
    {
        const { ctx, p, rec } = await open({ stub: false });
        await deviceReady(p);
        const rA = sp(87), rB = sp(88);
        await makeCurrent(p, rA);
        await youtubeReady(p);
        await pageUntil(p, () => ytPlayer === spotifyPlayerProxy && spotifyPlayerProxy._state === 5);
        const cued = await proxyState(p);
        // B: Spotify turned it down earlier on this page, so its match is looked up
        await p.evaluate((id) => spotifyTracksFailed.add(id), rB.spotify_id);
        rec.resolveGate = gate();
        const r0 = rec.resolves.length;
        const tap = play(p, rB);
        await until(() => rec.resolves.length > r0);
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await sleep(100);
        rec.resolveGate.open();
        rec.resolveGate = null;
        await tap;
        await pageUntil(p, () => window.__yt.includes('ytMatch0001'));
        await sleep(300);
        const s = { ...(await pageState(p)), ytState: await p.evaluate(() => window.__ytStub._s) };
        check('C54 Spotify\'s player holds only a cue (the song before) when it goes away, while a tapped song\'s match is looked up: the tapped song plays, counted once',
            cued.state === 5 && s.onYoutube && s.yt[s.yt.length - 1] === 'ytMatch0001' && s.ytState === 1 && counted(rec, rB) === 1 && counted(rec, rA) === 0,
            { cued, s, counted: [counted(rec, rA), counted(rec, rB)] });
        await ctx.close();
    }

    // ---- C55-C58, C61: a track starting, and what comes meanwhile
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const afterPut = async (n) => { await until(() => rec.puts.length > n); await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading); };

        // The lock screen's pause, then its play, while the next track starts
        await stream(p, rec, sp(89));
        const n1 = rec.puts.length;
        const r1 = sp(90);
        await play(p, r1);
        await afterPut(n1);
        const c1 = (await calls()).length;
        await p.evaluate(() => window.__ms.pause());
        const shown1 = await p.evaluate(() => ytPlayer.getPlayerState());
        await p.evaluate(() => window.__ms.play());
        await emit(p, st(r1.spotify_id, { loading: true }));
        await emit(p, st(r1.spotify_id, { at: 0 }));
        await sleep(300);
        const x1 = { shown1, calls: (await calls()).slice(c1), proxy: await proxyState(p), playing: await btnPlaying(p), puts: rec.puts.length - n1 };
        check('C55 the lock screen\'s pause, then its play, while the next track starts: it plays as it starts (Play lets the held pause go; no new play request)',
            x1.shown1 === 2 && !x1.calls.includes('pause') && x1.proxy.state === 1 && x1.playing && x1.puts === 1, x1);

        // A seek while the track starts
        const n2 = rec.puts.length;
        const r2 = sp(91);
        await play(p, r2);
        await afterPut(n2);
        const c2 = (await calls()).length;
        await p.evaluate(() => ytPlayer.seekTo(42));
        const before2 = (await calls()).slice(c2);
        await emit(p, st(r2.spotify_id, { loading: true }));
        await emit(p, st(r2.spotify_id, { at: 0 }));
        await sleep(300);
        const x2 = { before2, calls: (await calls()).slice(c2), proxy: await proxyState(p) };
        check('C56 a seek while the track starts is held, and done once it starts: it plays from there',
            x2.before2.length === 0 && x2.calls.join() === 'seek' && x2.proxy.state === 1 && x2.proxy.time === 42, x2);

        // Another device takes the playback mid-song; then Back (restartSong)
        const r3 = sp(92);
        await stream(p, rec, r3, 60);
        await emit(p, null);
        await sleep(100);
        const n3 = rec.puts.length;
        await p.evaluate(() => restartSong());
        await until(() => rec.puts.length > n3);
        await sleep(200);
        const put3 = rec.puts[rec.puts.length - 1] || { body: {} };
        check('C57 another device takes the playback 1:00 into a song, then Back restarts it: Spotify is asked for the song from 0',
            rec.puts.length === n3 + 1 && uriOf(put3) === 'spotify:track:' + r3.spotify_id && !put3.body.position_ms, { put3 });
        await emit(p, st(r3.spotify_id, { at: 0 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 1);

        // Paused while the track starts, then Spotify can't play it
        const n4 = rec.puts.length;
        const r4 = sp(93);
        await play(p, r4);
        await afterPut(n4);
        await p.evaluate(() => ytPlayer.pauseVideo());
        await emit(p, st(r4.spotify_id, { loading: true }));
        const y4 = (await pageState(p)).yt.length;
        await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
        await pageUntil(p, (y4) => window.__yt.length > y4, y4);
        await sleep(200);
        const yt4 = (await pageState(p)).yt.slice(y4);
        check('C58 paused while the track starts, then Spotify can\'t play it: its YouTube match only waits cued', yt4.join() === 'cue:ytMatch0001', { yt4 });

        // A playback_error while the track's play request is on its way (a
        // pause or a seek from before that failed, as v1.10 says too)
        rec.putGate = gate();
        const n5 = rec.puts.length;
        const r5 = sp(94);
        await play(p, r5);
        await until(() => rec.puts.length > n5);
        await fire(p, 'playback_error', { message: 'Cannot perform operation; no list was loaded.' });
        rec.putGate.open();
        rec.putGate = null;
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await emit(p, st(r5.spotify_id, { loading: true }));
        await emit(p, st(r5.spotify_id, { at: 0 }));
        await sleep(300);
        const x5 = { failed: await p.evaluate((id) => spotifyTracksFailed.has(id), r5.spotify_id), proxy: await proxyState(p), s: await pageState(p) };
        check('C61 a playback_error while the track\'s play request is on its way (a pause or a seek from before that failed) isn\'t the track\'s: it streams, not barred',
            !x5.failed && x5.proxy.state === 1 && x5.proxy.track === r5.spotify_id && x5.s.onSpotify, x5);
        await ctx.close();
    }

    // ---- C59: paused while the track starts, then Spotify's player goes away
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const r = sp(95);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await p.evaluate(() => ytPlayer.pauseVideo());
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await pageUntil(p, () => window.__yt.length > 0);
        await sleep(200);
        const yt = (await pageState(p)).yt;
        check('C59 paused while the track starts, then Spotify\'s player goes away: the song only waits cued on YouTube', yt.join() === 'cue:ytMatch0001', { yt });
        await ctx.close();
    }

    // ---- C58b: paused while the track starts, Spotify can't play it, and YouTube has no match for it
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        await countNexts(p);
        rec.resolveNone = true;
        const r = sp(99);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await p.evaluate(() => ytPlayer.pauseVideo());
        await emit(p, st(r.spotify_id, { loading: true }));
        await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
        await until(() => rec.resolves.length >= 1);
        await sleep(400);
        const x = { nexts: await nexts(p), yt: (await pageState(p)).yt, playing: await btnPlaying(p), puts: rec.puts.length, resolves: rec.resolves.length,
            asked: await p.evaluate((id) => !!lastRequestedSong && lastRequestedSong.spotify_id === id, r.spotify_id) };
        check('C58b paused while the track starts, then Spotify can\'t play it and YouTube has no match: it stays paused (no skip to the next song, nothing played)',
            x.nexts === 0 && x.yt.length === 0 && !x.playing && x.puts === 1 && x.resolves === 1 && x.asked, x);
        await ctx.close();
    }

    // ---- C60: the browser holds the sound back (autoplay_failed) as the track loads, after a seek
    {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(96);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const c0 = (await calls()).length;
        // As v1.10 says it: loading, autoplay_failed, then loaded and paused
        await emit(p, st(r.spotify_id, { loading: true }));
        await p.evaluate(() => ytPlayer.seekTo(60));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(r.spotify_id, { paused: true, at: 0 }));
        await sleep(900);
        const x = { yt: (await pageState(p)).yt, failed: await p.evaluate((id) => spotifyTracksFailed.has(id), r.spotify_id), proxy: await proxyState(p),
            shown: await p.evaluate(() => ytPlayer.getPlayerState()), calls: (await calls()).slice(c0) };
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        const resumed = (await calls()).slice(c0 + x.calls.length);
        check('C60 the browser holds the sound back as the track loads (autoplay_failed): the track is fine (not moved to YouTube, nor barred); it shows paused where it was sought to, and Play resumes it there',
            x.yt.length === 0 && !x.failed && x.proxy.state === 2 && x.shown === 2 && x.calls.join() === 'seek' && x.proxy.time === 60 && resumed.join() === 'resume', { x, resumed });
        await ctx.close();
    }

    // ---- C62: after the play request, Spotify's first news is another track under another title
    {
        const { ctx, p, rec } = await open({ startWait: 1000 });
        await deviceReady(p);
        const r = sp(97);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const other = 'Otherwise'.padEnd(22, 'o');
        await emit(p, st(other, { loading: true, name: 'Another Song' }));
        await emit(p, st(other, { at: 5, name: 'Another Song' }));
        await sleep(200);
        const o1 = { proxy: await proxyState(p), playing: await btnPlaying(p) };
        const moved = await pageUntil(p, () => ytPlayer === ytPlayerReal, null, 5000);
        await sleep(200);
        const o2 = { s: await pageState(p), relinked: await p.evaluate((id) => spotifyRelinked.has(id), r.spotify_id) };
        check('C62 after the play request, Spotify\'s first news is another track under another title: it isn\'t taken for the track (it shows starting, not playing), and after the start wait the song plays from YouTube, Spotify paused',
            o1.proxy.state === 3 && o1.proxy.starting && !o1.playing && moved && o2.s.onYoutube && o2.s.yt.join() === 'ytMatch0001' && !o2.relinked && o2.s.calls.includes('pause'),
            { o1, moved, o2 });
        await ctx.close();
    }

    // ---- C63: a Spotify track with a match stored before, tapped while Spotify's player still loads; YouTube's player gets ready meanwhile
    {
        const { ctx, p, rec } = await open({ sdkHold: true, stub: false });
        const row = sp(98, { youtube_id: 'storedVid01' });
        const tap = play(p, row);
        await sleep(200);
        await youtubeReady(p);
        await sleep(200);
        await release(p);
        await deviceReady(p);
        await tap;
        await until(() => rec.puts.length >= 1, 6000);
        await sleep(300);
        const s = await pageState(p);
        check('C63 a Spotify track with a match stored before, tapped while Spotify\'s player still loads, and YouTube\'s player gets ready meanwhile: the tap isn\'t lost (it streams once the device is ready), and YouTube doesn\'t cue the stored match over it',
            rec.puts.length === 1 && uriOf(rec.puts[0]) === 'spotify:track:' + row.spotify_id && s.onSpotify && !s.yt.includes('cue:storedVid01'), { s, puts: rec.puts.map(uriOf) });
        await ctx.close();
    }

    // ---- C64: A streams (or is paused); B, a track Spotify turned down before, is tapped, and Spotify's player goes away while B's match is looked up
    for (const paused of [false, true]) {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const rA = sp(paused ? 101 : 99), rB = sp(paused ? 102 : 100);
        await stream(p, rec, rA, 30);
        if (paused) {
            await p.evaluate(() => toggleMusic());
            await emit(p, st(rA.spotify_id, { paused: true, at: 30 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        }
        await p.evaluate((id) => spotifyTracksFailed.add(id), rB.spotify_id);
        rec.resolveGate = gate();
        const r0 = rec.resolves.length;
        const tap = play(p, rB);
        await until(() => rec.resolves.length > r0);
        await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        await sleep(100);
        rec.resolveGate.open();
        rec.resolveGate = null;
        await tap;
        await pageUntil(p, () => window.__yt.includes('ytMatch0001'));
        await sleep(300);
        const s = { ...(await pageState(p)), ytState: await p.evaluate(() => window.__ytStub._s), last: await p.evaluate(() => lastRequestedSong && lastRequestedSong.spotify_id) };
        check(`C64${paused ? 'b' : ''} A ${paused ? 'is paused' : 'streams'}; B, a track Spotify turned down before, is tapped, and Spotify's player goes away while B's match is looked up: B plays from YouTube, counted once (A isn't handed to YouTube in its place)`,
            s.onYoutube && s.yt[s.yt.length - 1] === 'ytMatch0001' && s.ytState === 1 && s.last === rB.spotify_id && counted(rec, rB) === 1 && counted(rec, rA) === 1,
            { s, counted: [counted(rec, rA), counted(rec, rB)] });
        await ctx.close();
    }

    // ---- C65: a Spotify track plays to its end; Play then plays it again
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        await countNexts(p);
        const r = sp(103);
        await stream(p, rec, r, 199);
        await emit(p, st(r.spotify_id, { paused: true, at: 0, prev: [r.spotify_id] }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 0);
        const n = rec.puts.length;
        await p.evaluate(() => toggleMusic());
        await until(() => rec.puts.length > n);
        await sleep(300);
        const e = { nexts: await nexts(p), counted: counted(rec, r), put: uriOf(rec.puts[n]), position: (rec.puts[n] || { body: {} }).body.position_ms };
        check('C65 a Spotify track plays to its end; Play then plays it again from the start, and that play is counted',
            e.nexts === 1 && e.counted === 2 && e.put === 'spotify:track:' + r.spotify_id && !e.position, e);
        await ctx.close();
    }

    // ---- C66, C66b: Spotify answers the play request after the start wait,
    // while the song's YouTube match is still being looked up
    {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const late = async (r, pauseFirst) => {
            const n = rec.puts.length;
            const y0 = (await pageState(p)).yt.length;
            const s0 = rec.resolves.length;
            rec.putGate = gate();
            rec.resolveGate = gate();
            await play(p, r);
            await until(() => rec.puts.length > n);
            // No answer by the start wait: the song goes to YouTube, whose
            // match is looked up
            await until(() => rec.resolves.length > s0, 3000);
            // The lock screen's pause meanwhile (C66b)
            if (pauseFirst) await p.evaluate(() => window.__ms.pause());
            const c0 = (await calls()).length;
            // Spotify's answer comes now, and Spotify starts the track anyway
            rec.putGate.open();
            rec.putGate = null;
            await sleep(100);
            await emit(p, st(r.spotify_id, { loading: true }));
            await emit(p, st(r.spotify_id, { at: 0 }));
            await sleep(200);
            const mid = { proxy: await proxyState(p), playing: await btnPlaying(p), calls: (await calls()).slice(c0) };
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, (y0) => window.__yt.length > y0, y0, 3000);
            await sleep(200);
            return { mid, yt: (await pageState(p)).yt.slice(y0), puts: rec.puts.length - n, counted: counted(rec, r) };
        };
        const x = await late(sp(100), false);
        check('C66 Spotify answers the play request after the start wait, while the YouTube match is looked up: Spotify\'s start is stopped, and the song plays once, from YouTube',
            x.mid.calls.includes('pause') && x.mid.proxy.state !== 1 && x.yt.join() === 'ytMatch0001' && x.puts === 1 && x.counted === 1, x);
        const y = await late(sp(101), true);
        check('C66b ...the same, paused from the lock screen first: the song stays paused (its YouTube match only waits cued)',
            y.mid.calls.includes('pause') && !y.mid.playing && y.yt.join() === 'cue:ytMatch0001' && y.puts === 1, y);
        await ctx.close();
    }

    // ---- C67: a song paused, then Spotify goes on to a track of its own
    // (asked elsewhere: Spotify's app, Spotify Connect); the song asked for again
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(102);
        const a = await stream(p, rec, r, 60);
        await p.evaluate(() => ytPlayer.pauseVideo());
        await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        await emit(p, st('Elsewhere'.padEnd(22, 'e'), { at: 0, name: 'Something Else' }));
        await sleep(200);
        const n = rec.puts.length;
        const c0 = (await calls()).length;
        await replay(p, a.i);
        await until(() => rec.puts.length > n, 3000);
        const x = { puts: rec.puts.length - n, put: uriOf(rec.puts[n]), calls: (await calls()).slice(c0) };
        check('C67 a song paused, Spotify then plays a track of its own (asked elsewhere), and the song is asked for again: Spotify is asked for the song (not the other track resumed)',
            x.puts === 1 && x.put === 'spotify:track:' + r.spotify_id && !x.calls.includes('resume'), x);
        await ctx.close();
    }

    // ---- C68: the browser holds the sound back while the play request is
    // on its way, and Spotify plays a copy it swapped in without saying so
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(105);
        rec.putGate = gate();
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        const copy = 'Relinked'.padEnd(22, 'w');
        // Spotify takes the request before its answer reaches the page
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { loading: true, name: r.title }));
        await emit(p, st(copy, { paused: true, at: 0, name: r.title }));
        rec.putGate.open();
        rec.putGate = null;
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await sleep(300);
        const v1 = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), playing: await btnPlaying(p) };
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        const resumed = (await calls()).slice(c0);
        await emit(p, st(copy, { at: 1, name: r.title }));
        await sleep(300);
        const v2 = { proxy: await proxyState(p), playing: await btnPlaying(p), puts: rec.puts.length };
        check('C68 the browser holds the sound back while the play request is on its way (a copy Spotify swapped in without saying so): it shows paused once the answer is in, and Play resumes it; then it counts as the track',
            v1.proxy.state === 2 && v1.shown === 2 && !v1.playing && resumed.join() === 'resume' && v2.proxy.state === 1 && v2.playing && v2.puts === 1, { v1, resumed, v2 });
        await ctx.close();
    }

    // ---- C69: the browser holds the sound back, and the copy Spotify plays
    // is one this page can't tell is the track (no linked_from, another title)
    {
        const { ctx, p, rec } = await open({ startWait: 600 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const failed = (id) => p.evaluate((id) => spotifyTracksFailed.has(id), id);
        const r = sp(104);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const copy = 'Relinked'.padEnd(22, 'z');
        await emit(p, st(copy, { loading: true, name: 'Another Name Entirely' }));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { paused: true, at: 0, name: 'Another Name Entirely' }));
        await sleep(900);
        const v1 = { proxy: await proxyState(p), yt: (await pageState(p)).yt, failed: await failed(r.spotify_id) };
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        await sleep(100);
        const v2 = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()) };
        // The copy plays now; the page can't tell it is the track
        await emit(p, st(copy, { at: 0.1, name: 'Another Name Entirely' }));
        await pageUntil(p, () => window.__yt.length > 0, null, 3000);
        await sleep(200);
        const v3 = { s: await pageState(p), calls: (await calls()).slice(c0), failed: await failed(r.spotify_id) };
        check('C69 the browser holds the sound back, and Spotify\'s copy is one the page can\'t tell is the track: Play lets it through and it shows starting; after the start wait it plays from YouTube, and Spotify is paused',
            v1.proxy.state === 2 && v1.yt.length === 0 && !v1.failed && v2.proxy.state === 3 && v2.shown === 3
            && v3.s.onYoutube && v3.s.yt.join() === 'ytMatch0001' && v3.calls.join() === 'resume,pause' && v3.failed, { v1, v2, v3 });
        await ctx.close();
    }

    // ---- C70-C70c: the song asked for has the title of a track Spotify
    // still says it plays (a remaster of it): that track isn't taken for the
    // song's copy (relinked), whichever rule tells them apart
    {
        const sameTitle = async (setup) => {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            await countNexts(p);
            const rB = sp(111, { title: 'Same Song (Remastered 2011)' });
            const other = await setup(p, rec);
            const n = rec.puts.length;
            await play(p, rB);
            await until(() => rec.puts.length > n);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            if (other.late) await emit(p, st(other.late, { at: 0, name: 'Same Song' }));
            await sleep(300);
            const x = { proxy: await proxyState(p), playing: await btnPlaying(p), relinked: await p.evaluate((id) => spotifyRelinked.get(id) || '', rB.spotify_id) };
            await ctx.close();
            return x && { ...x, ok: x.proxy.state === 3 && x.proxy.track === rB.spotify_id && x.proxy.time === 0 && !x.playing && x.relinked === '' };
        };
        // The song before, which this page asked for, still playing at 2:30
        const a = await sameTitle(async (p, rec) => {
            const rA = sp(110, { title: 'Same Song' });
            await play(p, rA);
            await until(() => rec.puts.length >= 1);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            await emit(p, st(rA.spotify_id, { loading: true, name: rA.title }));
            await emit(p, st(rA.spotify_id, { at: 150, name: rA.title }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 1);
            return {};
        });
        check('C70 the song asked for has the title of the song before (a remaster of it), which Spotify still plays at 2:30: that isn\'t taken for the song (it shows starting, at 0)', a.ok, a);
        // Spotify's own pick after the song before ended, under that title:
        // never asked for here, so only "not the track before" tells it apart
        const b = await sameTitle(async (p, rec) => {
            const rA = sp(112);
            await stream(p, rec, rA, 10);
            await emit(p, st('Ownpick'.padEnd(22, 'o'), { at: 5, name: 'Same Song (Live)' }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 0);
            return {};
        });
        check('C70b Spotify goes on with a track of its own under the title of the song asked next, and still plays it: that isn\'t taken for the song', b.ok, b);
        // A song asked for just before, whose start Spotify says only now:
        // the track before was another, so only "asked for here" tells it apart
        const c = await sameTitle(async (p, rec) => {
            const rA = sp(113, { title: 'Same Song' });
            await play(p, rA);
            await until(() => rec.puts.length >= 1);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            return { late: rA.spotify_id };
        });
        check('C70c a song asked for just before starts on Spotify only after the next one, with the same title, was asked for: that isn\'t taken for the next one', c.ok, c);
    }

    // ---- C71: a Spotify track whose match the server won't store (it
    // answers saved: false), played twice from YouTube
    {
        const { ctx, p, rec } = await open({ linked: false });
        rec.resolveUnsaved = true;
        const r = sp(114);
        const a = await play(p, r);
        await pageUntil(p, () => window.__yt.length >= 1, null, 4000);
        await replay(p, a.i);
        await pageUntil(p, () => window.__yt.length >= 2, null, 4000);
        await sleep(200);
        const x = { yt: (await pageState(p)).yt, resolves: rec.resolves.length, stored: await p.evaluate((i) => songsData[i].youtube_id, a.i) };
        check('C71 a Spotify track whose match the server won\'t store is looked up once a page: played twice from YouTube, one lookup',
            x.yt.join() === 'ytMatch0001,ytMatch0001' && x.resolves === 1 && x.stored === '', x);
        await ctx.close();
    }

    // ---- C72, C72b: no answer by the start wait; while the song's YouTube
    // match is looked up, another device takes over, or Spotify's device
    // goes offline
    {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        const away = async (r, how, pauseFirst) => {
            const n = rec.puts.length;
            const y0 = (await pageState(p)).yt.length;
            const s0 = rec.resolves.length;
            rec.putGate = gate();
            rec.resolveGate = gate();
            await play(p, r);
            await until(() => rec.puts.length > n);
            // No answer by the start wait: the song goes to YouTube, whose
            // match is looked up
            await until(() => rec.resolves.length > s0, 3000);
            if (pauseFirst) await p.evaluate(() => window.__ms.pause());
            if (how === 'takeover') await emit(p, null);
            else await fire(p, 'not_ready', { device_id: 'fake-device' });
            await sleep(200);
            const mid = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), playing: await btnPlaying(p) };
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, (y0) => window.__yt.length > y0, y0, 3000);
            await sleep(200);
            const s = await pageState(p);
            const end = { yt: s.yt.slice(y0), onYoutube: s.onYoutube, playing: await btnPlaying(p) };
            // The play request's answer, at last, changes nothing
            rec.putGate.open();
            rec.putGate = null;
            await sleep(100);
            return { mid, end };
        };
        const x = await away(sp(115), 'takeover', true);
        check('C72 no answer by the start wait, paused from the lock screen, then another device takes over while the YouTube match is looked up: the song stays paused (its match only waits cued)',
            x.mid.shown === 2 && !x.mid.playing && x.end.yt.join() === 'cue:ytMatch0001' && !x.end.playing, x);
        const y = await away(sp(116), 'not_ready', false);
        check('C72b ...not paused, and Spotify\'s device goes offline meanwhile: the song shows starting until its match plays from YouTube',
            y.mid.shown === 3 && y.end.yt.join() === 'ytMatch0001' && y.end.onYoutube, y);
        await ctx.close();
    }

    // ---- C73: as C66b, and the browser holds back the sound of Spotify's
    // late start (autoplay blocked: the phone locked, the tab in the back)
    {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(117);
        rec.putGate = gate();
        rec.resolveGate = gate();
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await until(() => rec.resolves.length >= 1, 3000);
        await p.evaluate(() => window.__ms.pause());
        const c0 = (await calls()).length;
        rec.putGate.open();
        rec.putGate = null;
        await sleep(100);
        // Spotify starts the track anyway, and its sound is held back
        await emit(p, st(r.spotify_id, { loading: true }));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(r.spotify_id, { paused: true, at: 0 }));
        await sleep(200);
        const mid = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), calls: (await calls()).slice(c0) };
        rec.resolveGate.open();
        rec.resolveGate = null;
        await pageUntil(p, () => window.__yt.length > 0, null, 3000);
        await sleep(200);
        const x = { mid, yt: (await pageState(p)).yt, playing: await btnPlaying(p) };
        check('C73 ...paused from the lock screen, and the browser holds back the sound of Spotify\'s late start: the song stays paused (its YouTube match only waits cued)',
            x.mid.calls.includes('pause') && x.mid.shown === 2 && x.yt.join() === 'cue:ytMatch0001' && !x.playing, x);
        await ctx.close();
    }

    // ---- C74: a song paused, Spotify goes on to a track of its own (asked
    // elsewhere), and the page's Play is pressed
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(118);
        await stream(p, rec, r, 60);
        await p.evaluate(() => ytPlayer.pauseVideo());
        await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
        await pageUntil(p, () => spotifyPlayerProxy._state === 2);
        await emit(p, st('Otherpick'.padEnd(22, 'q'), { at: 0, name: 'Something Else' }));
        await sleep(200);
        const n = rec.puts.length;
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        await until(() => rec.puts.length > n, 3000);
        const put = rec.puts[n] || { body: {} };
        const x = { puts: rec.puts.length - n, put: uriOf(put), position: put.body.position_ms, calls: (await calls()).slice(c0) };
        check('C74 a song paused, Spotify then plays a track of its own (asked elsewhere), and the page\'s Play is pressed: Spotify is asked for the song again, where it was (not the other track resumed)',
            x.puts === 1 && x.put === 'spotify:track:' + r.spotify_id && x.position === 60000 && !x.calls.includes('resume'), x);
        await ctx.close();
    }

    // ---- C75: the browser holds the sound back before any news of the
    // track (a copy Spotify swapped in without saying so); the song is
    // sought while it starts, and again once it shows paused
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(119);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const copy = 'Relinked'.padEnd(22, 'v');
        await p.evaluate(() => ytPlayer.seekTo(60));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { loading: true, name: r.title }));
        await emit(p, st(copy, { paused: true, at: 0, name: r.title }));
        await sleep(200);
        const v1 = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()) };
        const c0 = (await calls()).length;
        await p.evaluate(() => ytPlayer.seekTo(120));
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        // The copy plays from where it was sought to
        await emit(p, st(copy, { at: 120, name: r.title }));
        await sleep(300);
        const v2 = { proxy: await proxyState(p), calls: (await calls()).slice(c0), position: await p.evaluate(() => window.__sdk.last && window.__sdk.last.position) };
        check('C75 the browser holds the sound back before any news of the track, sought while it starts and again once it shows paused: Play resumes it where it was sought to last',
            v1.proxy.state === 2 && v1.shown === 2 && v2.calls.join() === 'seek,resume' && v2.proxy.state === 1 && v2.position === 120000, { v1, v2 });
        await ctx.close();
    }

    // ---- C76: no answer by the start wait, and a playback_error comes while
    // the song's YouTube match is looked up
    {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        const barred = (id) => p.evaluate((id) => spotifyTracksFailed.has(id), id);
        rec.putGate = gate();
        rec.resolveGate = gate();
        const r = sp(120);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await until(() => rec.resolves.length >= 1, 3000);
        await fire(p, 'playback_error', { message: 'Cannot perform operation; no list was loaded.' });
        await sleep(100);
        const barredMid = await barred(r.spotify_id);
        rec.putGate.open();
        rec.putGate = null;
        rec.resolveGate.open();
        rec.resolveGate = null;
        await pageUntil(p, () => window.__yt.length > 0, null, 3000);
        await sleep(200);
        const x = { barredMid, barred: await barred(r.spotify_id), yt: (await pageState(p)).yt, resolves: rec.resolves.length };
        check('C76 no answer by the start wait, and a playback_error while the song\'s YouTube match is looked up: it plays from YouTube this time, looked up once, and the track isn\'t barred',
            !x.barredMid && !x.barred && x.yt.join() === 'ytMatch0001' && x.resolves === 1, x);
        await ctx.close();
    }

    // ---- C77, C77b, C83: Play on a song the browser held back before any
    // news of it (C69's copy, which the page can't tell is the track); then
    // another song within the start wait Play started; or Spotify loads the
    // copy again and its sound is held back again; or the browser refuses
    // Play's resume. Each first shows paused (held back), then starting.
    for (const next of ['song', 'held back', 'refused']) {
        const { ctx, p, rec } = await open({ startWait: 600 });
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const barred = (id) => p.evaluate((id) => spotifyTracksFailed.has(id), id);
        const shown = async () => ({ state: (await proxyState(p)).state, shown: await p.evaluate(() => ytPlayer.getPlayerState()) });
        const r = { song: sp(121), 'held back': sp(123), refused: sp(125) }[next];
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        const copy = 'Relinked'.padEnd(22, { song: 'n', 'held back': 'k', refused: 'f' }[next]);
        const name = 'Another Name Entirely';
        await emit(p, st(copy, { loading: true, name }));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { paused: true, at: 0, name }));
        await sleep(900);
        const before = await shown();
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        const after = await shown();
        const premise = before.state === 2 && before.shown === 2 && after.state === 3 && after.shown === 3;
        if (next === 'song') {
            await sleep(100);
            // Another song, still starting when that start wait is over
            const n = rec.puts.length;
            await play(p, sp(122));
            await until(() => rec.puts.length > n);
            await sleep(900);
            const x = { before, after, first: await barred(r.spotify_id), proxy: await proxyState(p) };
            check('C77 Play on a song the browser held back before any news of it (it shows paused, then starting), then another song, still starting when the start wait Play started is over: the first track isn\'t barred',
                premise && !x.first, x);
        } else if (next === 'held back') {
            await sleep(50);
            // As SDK v1.10 says a load whose sound the browser holds back
            await emit(p, st(copy, { loading: true, name }));
            await fire(p, 'autoplay_failed', {});
            await emit(p, st(copy, { paused: true, at: 0, name }));
            await sleep(1000);
            const x = { before, after, barred: await barred(r.spotify_id), proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), yt: (await pageState(p)).yt };
            check('C77b ...or, within the start wait Play started, Spotify loads its copy again and the browser holds that sound back too (loading, autoplay_failed, loaded and paused, as v1.10 says a load): it shows paused again, and past that start wait it is neither moved to YouTube nor barred',
                premise && !x.barred && x.yt.length === 0 && x.proxy.state === 2 && x.shown === 2, x);
        } else {
            // v1.10 says nothing of a resume the browser refuses: its
            // resume() resolves once the message is sent, its frame posts
            // no event (no autoplay_failed, no playback_error, no new
            // state), and getCurrentState() still gives the paused state
            await sleep(300);
            const mid = { ...(await shown()), barred: await barred(r.spotify_id) };
            const moved = await pageUntil(p, () => ytPlayer === ytPlayerReal, null, 3000);
            await sleep(200);
            const x = { before, after, mid, moved, s: await pageState(p), barred: await barred(r.spotify_id), calls: (await calls()).slice(c0) };
            check('C83 ...or the browser refuses the sound again on Play: SDK v1.10 tells the page nothing of that, so the page can\'t tell it from a start Spotify never makes: it shows starting until the start wait Play started is over, then the track is barred for the page and the song plays from YouTube, Spotify paused',
                premise && mid.state === 3 && mid.shown === 3 && !mid.barred && moved && x.barred && x.s.onYoutube && x.s.yt.join() === 'ytMatch0001'
                && x.calls.join() === 'resume,pause', x);
        }
        await ctx.close();
    }

    // ---- C78: paused from the lock screen while the track starts, then the
    // browser holds the sound back before any news of it (a copy Spotify
    // swapped in without saying so)
    {
        const { ctx, p, rec } = await open();
        await deviceReady(p);
        const calls = async () => (await pageState(p)).calls.filter(c => c !== 'activate' && c !== 'setVolume');
        const r = sp(124);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await pageUntil(p, () => !spotifyPlayerProxy._loading);
        await p.evaluate(() => window.__ms.pause());
        const copy = 'Relinked'.padEnd(22, 'h');
        await emit(p, st(copy, { loading: true, name: r.title }));
        await fire(p, 'autoplay_failed', {});
        await emit(p, st(copy, { paused: true, at: 0, name: r.title }));
        await sleep(200);
        const v1 = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()) };
        const c0 = (await calls()).length;
        await p.evaluate(() => toggleMusic());
        await sleep(200);
        await emit(p, st(copy, { at: 1, name: r.title }));
        await sleep(300);
        const v2 = { proxy: await proxyState(p), playing: await btnPlaying(p), calls: (await calls()).slice(c0) };
        check('C78 paused from the lock screen while the track starts, then the browser holds the sound back before any news of it: one Play plays it once Spotify\'s copy starts',
            v1.shown === 2 && v2.calls.join() === 'resume' && v2.proxy.state === 1 && v2.playing, { v1, v2 });
        await ctx.close();
    }

    // ---- C79, C79b: Spotify gives up on a song (no answer by the start
    // wait, or it refuses the track), a pause is held while its YouTube
    // match is looked up (the lock screen's, or the sleep timer's), and the
    // lookup finds nothing (no match, or it fails)
    for (const how of ['no answer', 'refused']) {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        await countNexts(p);
        rec.resolveGate = gate();
        if (how === 'no answer') {
            rec.putGate = gate();
            rec.resolveNone = true;
        } else {
            rec.putStatuses = [{ status: 403, reason: 'UNKNOWN' }];
            rec.resolveAbort = true;
        }
        const r = sp(how === 'no answer' ? 126 : 127);
        const a = await play(p, r);
        // Its row on screen
        await p.evaluate(() => rebuildSongList());
        await until(() => rec.resolves.length >= 1, 3000);
        if (how === 'no answer') await p.evaluate(() => window.__ms.pause());
        else await p.evaluate(() => fireSleep(true));
        const shownAtPause = await p.evaluate(() => ytPlayer.getPlayerState());
        rec.resolveGate.open();
        rec.resolveGate = null;
        await sleep(500);
        const cantPlay = () => p.evaluate(() => window.__toasts.filter(t => /can.t play/.test(t)));
        const x = { shownAtPause, nexts: await nexts(p), yt: (await pageState(p)).yt, playing: await btnPlaying(p), puts: rec.puts.length,
            lock: await p.evaluate(() => navigator.mediaSession.playbackState), toasts: await cantPlay(),
            unplayable: await p.evaluate((i) => songsData[i]._unplayable || '', a.i),
            row: await p.evaluate((i) => { const el = document.querySelector(`#songList .song-list-item[data-index="${i}"]`); return el && el.classList.contains('song-unplayable'); }, a.i) };
        const held = x.shownAtPause === 2 && x.nexts === 0 && x.yt.length === 0 && !x.playing && x.puts === 1 && x.lock === 'paused'
            && x.toasts.length === 0 && /no matching video/.test(x.unplayable) && x.row === true;
        // The play request's answer, at last, changes nothing
        if (rec.putGate) {
            rec.putGate.open();
            rec.putGate = null;
        }
        await sleep(100);
        // Play asks for the song again: of Spotify, which only gave no
        // answer; or, refused there, of YouTube, which has no match for it
        const n = rec.puts.length;
        await p.evaluate(() => toggleMusic());
        if (how === 'no answer') {
            await until(() => rec.puts.length > n, 3000);
            const y = { put: uriOf(rec.puts[n]), puts: rec.puts.length - n };
            check('C79 Spotify gives up on a song (no answer by the start wait), the lock screen pauses it while its YouTube match is looked up, and there is no match: it stays paused (nothing skips, nothing plays), its row says it can\'t play; Play then asks Spotify for it again',
                held && y.puts === 1 && y.put === 'spotify:track:' + r.spotify_id, { x, y });
        } else {
            await pageUntil(p, () => window.__nexts >= 1, null, 3000);
            const y = { nexts: await nexts(p), toasts: await cantPlay(), puts: rec.puts.length - n };
            check('C79b ...Spotify refuses the track, the sleep timer pauses it, and the lookup fails: it stays paused, its row says it can\'t play; Play then asks for it again, and with no match there either it says so and moves on to the next song',
                held && y.nexts === 1 && y.puts === 0 && y.toasts.length === 1 && /can.t play: no matching video was found on YouTube\. Skipping to the next song\./.test(y.toasts[0]), { x, y });
        }
        await ctx.close();
    }

    // ---- C80: repeat one, no answer by the start wait, and no YouTube
    // match: the song can't play. Then another device takes over, or the
    // device goes offline, or neither; and later Spotify's player is let go
    // (Disconnect, or Spotify turning its token down), when a match would
    // be found
    for (const [loss, drop, n] of [['', 'disconnect', 128], ['takeover', 'disconnect', 129], ['not_ready', 'token', 130]]) {
        const { ctx, p, rec } = await open({ startWait: 500 });
        await deviceReady(p);
        await p.evaluate(() => { loopMode = 'single'; });
        rec.putGate = gate();
        rec.resolveNone = true;
        const r = sp(n);
        await play(p, r);
        await until(() => rec.puts.length >= 1);
        await until(() => rec.resolves.length >= 1, 3000);
        await sleep(300);
        const after = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()), lock: await p.evaluate(() => navigator.mediaSession.playbackState),
            toasts: await p.evaluate(() => window.__toasts.filter(t => /can.t play/.test(t))) };
        if (loss === 'takeover') await emit(p, null);
        if (loss === 'not_ready') await fire(p, 'not_ready', { device_id: 'fake-device' });
        await sleep(200);
        const lost = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()) };
        rec.resolveNone = false;
        if (drop === 'disconnect') {
            rec.statusAnswer = { success: true, configured: true, connected: false };
            await p.evaluate(() => disconnectSpotify());
        } else {
            await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
        }
        const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
        await sleep(500);
        const s = await pageState(p);
        const end = { dropped, yt: s.yt, ytState: await p.evaluate(() => window.__ytStub._s), playing: await btnPlaying(p) };
        check(`C80${{ '': '', takeover: 'b', not_ready: 'c' }[loss]} repeat one, no answer by the start wait and no YouTube match: it says it can't play, stops showing starting and Spotify's player lets the song go${loss ? (loss === 'takeover' ? '; another device then takes over' : '; the device then goes offline') : ''}; once Spotify's player is let go (${drop === 'disconnect' ? 'Disconnect' : 'its token turned down'}) nothing starts the song by itself (at most its match is cued)`,
            after.toasts.length === 1 && !/Skipping/.test(after.toasts[0]) && after.proxy.state === 5 && after.proxy.track === '' && after.shown === 5 && after.lock === 'paused'
            && lost.shown === 5 && dropped && !end.yt.includes('ytMatch0001') && end.ytState !== 1 && !end.playing, { after, lost, end });
        rec.putGate.open();
        rec.putGate = null;
        await ctx.close();
    }

    // ---- C81: Spotify gives up on a song another way than the watchdog
    // (C73): its 204's start wait, a 503 for a request Spotify acted on
    // anyway, or a playback_error; paused from the lock screen while its
    // YouTube match is looked up, then the browser holds back the sound of
    // Spotify's late start (each on a page of its own: the stand-in's
    // getCurrentState would give a new load the last one's state)
    {
        const late = async (r, how) => {
            const { ctx, p, rec } = await open({ startWait: 500 });
            await deviceReady(p);
            rec.resolveGate = gate();
            if (how === '503') rec.putStatuses = [503];
            await play(p, r);
            await until(() => rec.puts.length >= 1);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            if (how === 'playback_error') await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
            // Its YouTube match is looked up
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            // Spotify starts the track anyway, and its sound is held back
            await emit(p, st(r.spotify_id, { loading: true }));
            await fire(p, 'autoplay_failed', {});
            await emit(p, st(r.spotify_id, { paused: true, at: 0 }));
            await sleep(200);
            const mid = { proxy: await proxyState(p), shown: await p.evaluate(() => ytPlayer.getPlayerState()) };
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            await sleep(200);
            const x = { mid, yt: (await pageState(p)).yt, playing: await btnPlaying(p) };
            await ctx.close();
            return x;
        };
        const x = {};
        for (const [how, n] of [['start wait', 131], ['503', 132], ['playback_error', 133]]) x[how] = await late(sp(n), how);
        check('C81 Spotify gives up on a song another way (its 204\'s start wait, a 503 for a request it acted on anyway, a playback_error), the lock screen pauses it while its YouTube match is looked up, and the browser holds back the sound of Spotify\'s late start: the song stays paused (its match only waits cued)',
            Object.values(x).every(v => v.mid.shown === 2 && v.yt.join() === 'cue:ytMatch0001' && !v.playing), x);
    }

    // ---- C82 to C82m: a song asked of Spotify again where it was (C74's
    // Play, after Spotify went on to a track of its own), or sought while it
    // starts, that Spotify can't take: it plays its YouTube match from
    // there; paused meanwhile, the match waits cued there, and Play plays it
    // from there. So does a song whose Spotify player is let go (C82e to
    // C82g, C82i), but not over a newer ask of it (C82j); a seek on a song
    // cued on Spotify's player moves where Play goes on from (C82h, C82k,
    // C82l); a track cued there has no length but its own, and shows cued
    // (C82m); one from Up next, only cued there, starts again from Spotify
    // on Back, which resumes nothing it held (C82n, C82o), unless Spotify
    // refused the track (C82r) or its device went offline (C82v), with no
    // match (a failed lookup isn't one: C82w); the lock screen is told the
    // cued time, and a seek from it shows, and is told back (C82p, C82q);
    // a song only cued there goes on from where it was sought (C82s), and
    // from its last second if sought past its end (C82u); and a seek from
    // the lock screen on a paused YouTube song shows where it went (C82t)
    {
        // The last thing YouTube's player was given, and where it was to start
        const last = (p) => p.evaluate(() => ({ yt: window.__yt[window.__yt.length - 1], at: window.__ytAt[window.__ytAt.length - 1] }));
        // Paused at 1:00; then Spotify plays a track of its own (asked
        // elsewhere). C82b on a page of its own: the stand-in's
        // getCurrentState would give its load that other track's state.
        const ownTrack = async (p, rec, r) => {
            await stream(p, rec, r, 60);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            await emit(p, st('Ownpick'.padEnd(22, 'p'), { at: 0, name: 'Something Else' }));
            await sleep(200);
        };
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Play: asked again at 1:00, and Spotify answers 503
            await ownTrack(p, rec, sp(134));
            let n = rec.puts.length;
            let y0 = (await pageState(p)).yt.length;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, (y0) => window.__yt.length > y0, y0, 3000);
            const a = { position: (rec.puts[n] || { body: {} }).body.position_ms, ...(await last(p)), onYoutube: (await pageState(p)).onYoutube };
            // Sought to 0:30 while it starts, then a 503
            n = rec.puts.length;
            y0 = (await pageState(p)).yt.length;
            rec.putGate = gate();
            rec.putStatuses = [503];
            await play(p, sp(135));
            await until(() => rec.puts.length > n);
            await p.evaluate(() => ytPlayer.seekTo(30));
            rec.putGate.open();
            rec.putGate = null;
            await pageUntil(p, (y0) => window.__yt.length > y0, y0, 3000);
            const b = await last(p);
            check('C82 Spotify can\'t take a song asked of it again at 1:00 (503), or one sought to 0:30 while it starts: it plays its YouTube match from there',
                a.position === 60000 && a.yt === 'ytMatch0001' && a.at === 60 && a.onYoutube && b.yt === 'ytMatch0001' && b.at === 30, { a, b });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Play; the lock screen pauses it while that request is on its
            // way, and Spotify refuses the track
            await ownTrack(p, rec, sp(136));
            const n = rec.puts.length;
            rec.putGate = gate();
            rec.putStatuses = [{ status: 403, reason: 'UNKNOWN' }];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > n);
            await p.evaluate(() => window.__ms.pause());
            rec.putGate.open();
            rec.putGate = null;
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            await sleep(200);
            const cued = { position: (rec.puts[n] || { body: {} }).body.position_ms, ...(await last(p)), playing: await btnPlaying(p) };
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, () => window.__yt.length > 1, null, 3000);
            const played = await last(p);
            check('C82b ...paused from the lock screen while that request is on its way, and Spotify refuses the track: its match waits cued at 1:00, and Play plays it from there',
                cued.position === 60000 && cued.yt === 'cue:ytMatch0001' && cued.at === 60 && !cued.playing && played.yt === 'ytMatch0001' && played.at === 60, { cued, played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Play: asked again at 1:00, and Spotify can't take it (503); the
            // lock screen pauses it while its YouTube match is looked up, and
            // there is none
            const r = sp(137);
            await ownTrack(p, rec, r);
            const n = rec.puts.length;
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await sleep(500);
            const held = { position: (rec.puts[n] || { body: {} }).body.position_ms, yt: (await pageState(p)).yt.length, playing: await btnPlaying(p),
                shown: await p.evaluate(() => ytPlayer === spotifyPlayerProxy && ytPlayer.getPlayerState()) };
            // Play asks Spotify for it again, from where it was
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            const again = { put: uriOf(rec.puts[m]), position: (rec.puts[m] || { body: {} }).body.position_ms };
            check('C82c ...or Spotify can\'t take it (503), the lock screen pauses it while its YouTube match is looked up, and there is none: Play asks Spotify for it again from 1:00',
                held.position === 60000 && held.yt === 0 && !held.playing && held.shown === 5
                && again.put === 'spotify:track:' + r.spotify_id && again.position === 60000, { held, again });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Play: asked again at 1:00, and Spotify refuses the track; the
            // lock screen pauses it while its YouTube match is looked up, and
            // the lookup fails. Play looks it up again, from YouTube's player.
            const r = sp(138);
            await ownTrack(p, rec, r);
            rec.resolveGate = gate();
            rec.resolveAbort = true;
            rec.putStatuses = [{ status: 403, reason: 'UNKNOWN' }];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await sleep(500);
            const held = { yt: (await pageState(p)).yt.length, playing: await btnPlaying(p),
                shown: await p.evaluate(() => ytPlayer === spotifyPlayerProxy && ytPlayer.getPlayerState()) };
            rec.resolveAbort = false;
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            const played = await last(p);
            check('C82d ...or Spotify refuses the track, the lock screen pauses it while its YouTube match is looked up, and the lookup fails: Play plays its match from 1:00',
                held.yt === 0 && !held.playing && held.shown === 5 && played.yt === 'ytMatch0001' && played.at === 60, { held, played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82c (503, a pause held during the lookup, no match); then
            // Spotify's player is let go (Disconnect), when a match would be
            // found
            const r = sp(139);
            await ownTrack(p, rec, r);
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await sleep(500);
            rec.resolveNone = false;
            rec.statusAnswer = { success: true, configured: true, connected: false };
            await p.evaluate(() => disconnectSpotify());
            const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            await sleep(200);
            const cued = { dropped, ...(await last(p)), playing: await btnPlaying(p) };
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, () => window.__yt.length > 1, null, 3000);
            const played = await last(p);
            check('C82e ...and Spotify\'s player is then let go (Disconnect), when a match would be found: its match waits cued at 1:00, and Play plays it from there',
                cued.dropped && cued.yt === 'cue:ytMatch0001' && cued.at === 60 && !cued.playing && played.yt === 'ytMatch0001' && played.at === 60, { cued, played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Play: asked again at 1:00, and Spotify takes no play requests
            // from this page (401): its player is let go
            const r = sp(140);
            await ownTrack(p, rec, r);
            const n = rec.puts.length;
            rec.putStatuses = [401];
            await p.evaluate(() => toggleMusic());
            const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            const played = { dropped, position: (rec.puts[n] || { body: {} }).body.position_ms, ...(await last(p)) };
            check('C82f ...or Spotify takes no play requests from this page (401) when it is asked again at 1:00: its player is let go, and its match plays from 1:00',
                played.dropped && played.position === 60000 && played.yt === 'ytMatch0001' && played.at === 60, { played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Paused at 1:00 on Spotify's player; then Disconnect
            const r = sp(141);
            await stream(p, rec, r, 60);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            rec.statusAnswer = { success: true, configured: true, connected: false };
            await p.evaluate(() => disconnectSpotify());
            const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            await sleep(200);
            const cued = { dropped, ...(await last(p)), playing: await btnPlaying(p) };
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, () => window.__yt.length > 1, null, 3000);
            const played = await last(p);
            check('C82g ...or Spotify\'s player is let go (Disconnect) while a song is paused on it at 1:00: its match waits cued at 1:00, and Play plays it from there',
                cued.dropped && cued.yt === 'cue:ytMatch0001' && cued.at === 60 && !cued.playing && played.yt === 'ytMatch0001' && played.at === 60, { cued, played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82c (503, a pause held during the lookup, no match); then
            // the lock screen seeks it to 0:30, and the sleeve's bar is
            // tapped while the song has no length
            const r = sp(142);
            await ownTrack(p, rec, r);
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 30 }));
            const tapped = await p.evaluate(() => {
                const bar = document.getElementById('sleeveProgressBar');
                if (!bar) return false;
                bar.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 }));
                return true;
            });
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            const again = { tapped, put: uriOf(rec.puts[m]), position: (rec.puts[m] || { body: {} }).body.position_ms };
            check('C82h ...or, cued there, the lock screen seeks it to 0:30 (a tap on the bar, with no length to go by, changes nothing): Play asks Spotify for it from 0:30',
                again.tapped && again.put === 'spotify:track:' + r.spotify_id && again.position === 30000, { again });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Asked for, and sought to 0:45 while it starts; its loading news
            // (at 0:00) comes, then its token is turned down
            const r = sp(143);
            const m = rec.puts.length;
            await play(p, r);
            await until(() => rec.puts.length > m);
            await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
            await p.evaluate(() => ytPlayer.seekTo(45));
            await emit(p, st(r.spotify_id, { loading: true }));
            const held = await p.evaluate(() => ({ state: spotifyPlayerProxy._state, holdSeek: spotifyPlayerProxy._holdSeek, time: spotifyPlayerProxy._currentTime }));
            await fire(p, 'authentication_error', { message: 'stand-in: token refused' });
            const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
            await pageUntil(p, () => window.__yt.length > 0, null, 3000);
            await sleep(200);
            const played = { dropped, held, ...(await last(p)), counted: counted(rec, r) };
            check('C82i ...or Spotify\'s player is let go (its token turned down) while a song sought to 0:45 is still starting: its match plays from 0:45, counted once',
                played.dropped && held.state === 3 && held.holdSeek === 45 && held.time === 0 && played.yt === 'ytMatch0001' && played.at === 45 && played.counted === 1, { played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Streams at 1:30; its device goes offline; it is asked for
            // again (as Jump back in or a search hit asks: that ask waits for
            // the device); then Disconnect
            const r = sp(144);
            const a = await stream(p, rec, r, 90);
            await fire(p, 'not_ready', { device_id: 'fake-device' });
            await sleep(200);
            const tap = replay(p, a.i);
            await sleep(400);
            rec.statusAnswer = { success: true, configured: true, connected: false };
            await p.evaluate(() => disconnectSpotify());
            const dropped = await pageUntil(p, () => spotifyPlayerProxy === null, null, 3000);
            await tap;
            await pageUntil(p, () => window.__yt.length > 0, null, 5000);
            await sleep(300);
            const got = { dropped, yts: (await pageState(p)).yt, ats: await p.evaluate(() => window.__ytAt.slice()) };
            check('C82j ...but not a song asked for again since (Jump back in), still waiting for the device when Spotify\'s player is let go (Disconnect): it plays as asked, its match from 0:00 (not cued where the play before was)',
                got.dropped && got.yts.join() === 'ytMatch0001' && got.ats.join() === '0', { got });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Asked again at 1:00; its loading news comes (its length known),
            // the lock screen pauses it, then Spotify can't play it
            // (playback_error), with no match: cued at 1:00 on Spotify's
            // player. Then Shift+→ moves it on 5 s
            const r = sp(145);
            await ownTrack(p, rec, r);
            rec.resolveNone = true;
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true, at: 60 }));
            await p.evaluate(() => window.__ms.pause());
            await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
            await until(() => rec.resolves.length >= 1, 3000);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const held = await p.evaluate(() => ({ time: ytPlayer.getCurrentTime(), dur: ytPlayer.getDuration(), cuedAt: songCuedAt && songCuedAt.at }));
            await p.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
            await p.keyboard.press('Shift+ArrowRight');
            await sleep(200);
            rec.resolveNone = false;
            const y0 = (await pageState(p)).yt.length;
            await p.evaluate(() => toggleMusic());
            await pageUntil(p, (y0) => window.__yt.length > y0, y0, 3000);
            const played = await last(p);
            check('C82k ...cued there with its length known, it shows 1:00, and Shift+→ moves it on 5 s: Play plays its match from 1:05',
                held.time === 60 && held.dur === 200 && held.cuedAt === 60 && played.yt === 'ytMatch0001' && played.at === 65, { held, played });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Asked for from the start, and Spotify can't take it (503); the
            // lock screen pauses it while its match is looked up, and there is
            // none: cued at 0:00 on Spotify's player. The lock screen then
            // seeks it to 0:30
            const r = sp(146);
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await play(p, r);
            await until(() => rec.resolves.length >= 1, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 30 }));
            const n = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > n, 3000);
            const again = { put: uriOf(rec.puts[n]), position: (rec.puts[n] || { body: {} }).body.position_ms };
            check('C82l ...and so it does for a song Spotify gave up on at 0:00: sought to 0:30 from the lock screen, Play asks Spotify for it from 0:30',
                again.put === 'spotify:track:' + r.spotify_id && again.position === 30000, { again });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // A plays on Spotify (its length known: 3:20); then B, another
            // Spotify track, is cued on Spotify's player (as a playlist
            // picked does)
            await stream(p, rec, sp(147), 30);
            await play(p, sp(148), true);
            await sleep(300);
            const cued = await p.evaluate(() => ({ state: ytPlayer === spotifyPlayerProxy && ytPlayer.getPlayerState(), dur: ytPlayer.getDuration(),
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            const playing = await btnPlaying(p);
            check('C82m a Spotify track cued on Spotify\'s player after another played there has no length until Spotify plays it, not the other one\'s 3:20; the page shows it cued at 0:00 (not the other one still playing at 0:30)',
                cued.state === 5 && cued.dur === 0 && cued.sleeve === '0:00 / 0:00' && !playing, { cued, playing });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // A Spotify song from Up next plays, and is paused at 1:00 while
            // Spotify goes on to a track of its own. Play asks for it again,
            // Spotify can't take it (503), the lock screen pauses it during
            // the lookup, and there is no match: cued at 1:00 on Spotify's
            // player. Then Back, a few seconds into a song from Up next,
            // starts it again
            const r = sp(149);
            const n0 = rec.puts.length;
            await p.evaluate((s) => { queueSong(s); advanceFromQueue(); }, r);
            await until(() => rec.puts.length > n0);
            await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true }));
            await emit(p, st(r.spotify_id, { at: 60 }));
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 1);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            await emit(p, st('Ownpick'.padEnd(22, 'p'), { at: 0, name: 'Something Else' }));
            await sleep(200);
            const r0 = rec.resolves.length;
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length > r0, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const held = await p.evaluate(() => ({ at: ytPlayer.getCurrentTime(), queued: !!(currentRadioSong && currentRadioSong._queued) }));
            const c0 = await p.evaluate(() => window.__sdk.calls.length);
            const n = rec.puts.length;
            await p.evaluate(() => prevSong());
            await until(() => rec.puts.length > n, 3000);
            await sleep(200);
            const calls = await p.evaluate((c0) => window.__sdk.calls.slice(c0), c0);
            const again = { put: uriOf(rec.puts[n]), position: (rec.puts[n] || { body: {} }).body.position_ms, calls,
                still: await p.evaluate((id) => !!currentRadioSong && currentRadioSong.spotify_id === id, r.spotify_id) };
            check('C82n a song from Up next that Spotify gave up on at 1:00, with no match (cued there at 1:00): Back starts it again, asking Spotify for it from the start, and resumes nothing Spotify held',
                held.at === 60 && held.queued && again.put === 'spotify:track:' + r.spotify_id && !again.position && !calls.includes('resume') && again.still, { held, again });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82c: cued at 1:00 on Spotify's player. Then Spotify's
            // player itself is told to play
            const r = sp(150);
            await ownTrack(p, rec, r);
            const r0 = rec.resolves.length;
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length > r0, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const shown = await p.evaluate(() => ({ state: spotifyPlayerProxy._state, at: ytPlayer.getCurrentTime() }));
            const c0 = await p.evaluate(() => window.__sdk.calls.length);
            await p.evaluate(() => ytPlayer.playVideo());
            await sleep(300);
            const calls = await p.evaluate((c0) => window.__sdk.calls.slice(c0), c0);
            check('C82o ...and Spotify\'s player, told to play while it holds only that cue, resumes nothing: what Spotify holds isn\'t the song',
                shown.state === 5 && shown.at === 60 && !calls.includes('resume'), { shown, calls });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82n, but Spotify refuses the track itself (playback_error
            // as it loads), so the page bars it, and there is no match: cued
            // at 1:00 on Spotify's player. Starting it again could only look
            // for the match again and skip on, so Back goes to the song before
            const r = sp(152);
            const n0 = rec.puts.length;
            await p.evaluate((s) => { queueSong(s); advanceFromQueue(); }, r);
            await until(() => rec.puts.length > n0);
            await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true }));
            await emit(p, st(r.spotify_id, { at: 60 }));
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 1);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            await emit(p, st('Ownpick'.padEnd(22, 'p'), { at: 0, name: 'Something Else' }));
            await sleep(200);
            rec.resolveNone = true;
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true, at: 60 }));
            const r0 = rec.resolves.length;
            await p.evaluate(() => window.__ms.pause());
            await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
            await until(() => rec.resolves.length > r0, 3000);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const held = await p.evaluate((id) => ({ state: spotifyPlayerProxy._state, at: ytPlayer.getCurrentTime(), barred: spotifyTracksFailed.has(id),
                queued: !!(currentRadioSong && currentRadioSong._queued) }), r.spotify_id);
            const r1 = rec.resolves.length;
            const t0 = await p.evaluate(() => window.__toasts.length);
            await p.evaluate(() => prevSong());
            await sleep(800);
            const after = await p.evaluate(({ id, t0 }) => ({ current: !!currentRadioSong && currentRadioSong.spotify_id === id, toasts: window.__toasts.slice(t0) }), { id: r.spotify_id, t0 });
            const lookups = rec.resolves.slice(r1).filter(b => JSON.stringify(b).includes(r.spotify_id) || JSON.stringify(b).includes(r.title)).length;
            check('C82r ...but one Spotify refused (barred for the page), with no match: Back goes to the song before, without looking for a match again or skipping on',
                held.state === 5 && held.at === 60 && held.barred && held.queued && !after.current && lookups === 0
                && !after.toasts.some(m => /can.t play/.test(m)), { held, after, lookups });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82n (Spotify couldn't take it just then, with no match:
            // cued at 1:00 on Spotify's player), but the device then goes
            // offline. Starting it again could only wait for the device, look
            // for the match again and skip on, so Back goes to the song before
            const r = sp(156);
            const n0 = rec.puts.length;
            await p.evaluate((s) => { queueSong(s); advanceFromQueue(); }, r);
            await until(() => rec.puts.length > n0);
            await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true }));
            await emit(p, st(r.spotify_id, { at: 60 }));
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 1);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            await emit(p, st('Ownpick'.padEnd(22, 'p'), { at: 0, name: 'Something Else' }));
            await sleep(200);
            const r0 = rec.resolves.length;
            rec.resolveGate = gate();
            rec.resolveNone = true;
            rec.putStatuses = [503];
            await p.evaluate(() => toggleMusic());
            await until(() => rec.resolves.length > r0, 3000);
            await p.evaluate(() => window.__ms.pause());
            rec.resolveGate.open();
            rec.resolveGate = null;
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            await fire(p, 'not_ready', { device_id: 'fake-device' });
            await pageUntil(p, () => !spotifyDeviceId, null, 2000);
            const held = await p.evaluate((id) => ({ state: spotifyPlayerProxy._state, at: ytPlayer.getCurrentTime(), barred: spotifyTracksFailed.has(id),
                device: spotifyDeviceId, queued: !!(currentRadioSong && currentRadioSong._queued) }), r.spotify_id);
            const r1 = rec.resolves.length;
            const t0 = await p.evaluate(() => window.__toasts.length);
            await p.evaluate(() => prevSong());
            await sleep(800);
            const after = await p.evaluate(({ id, t0 }) => ({ current: !!currentRadioSong && currentRadioSong.spotify_id === id, toasts: window.__toasts.slice(t0) }), { id: r.spotify_id, t0 });
            const lookups = rec.resolves.slice(r1).filter(b => JSON.stringify(b).includes(r.spotify_id) || JSON.stringify(b).includes(r.title)).length;
            check('C82v ...or one Spotify couldn\'t take just then, with no match, whose device then went offline: Back goes to the song before, without waiting for the device or skipping on',
                held.state === 5 && held.at === 60 && !held.barred && !held.device && held.queued && !after.current && lookups === 0
                && !after.toasts.some(m => /can.t play/.test(m)), { held, after, lookups });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // As C82r (Spotify refuses the track), but the match lookup fails
            // (the connection drops) instead of finding none. Once it's back,
            // Back starts the song again: another lookup finds its match
            const r = sp(157);
            const n0 = rec.puts.length;
            await p.evaluate((s) => { queueSong(s); advanceFromQueue(); }, r);
            await until(() => rec.puts.length > n0);
            await pageUntil(p, () => !!spotifyPlayerProxy && !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true }));
            await emit(p, st(r.spotify_id, { at: 60 }));
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 1);
            await p.evaluate(() => ytPlayer.pauseVideo());
            await emit(p, st(r.spotify_id, { paused: true, at: 60 }));
            await pageUntil(p, () => spotifyPlayerProxy._state === 2);
            await emit(p, st('Ownpick'.padEnd(22, 'p'), { at: 0, name: 'Something Else' }));
            await sleep(200);
            rec.resolveAbort = true;
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true, at: 60 }));
            const r0 = rec.resolves.length;
            await p.evaluate(() => window.__ms.pause());
            await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
            await until(() => rec.resolves.length > r0, 3000);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const held = await p.evaluate((id) => ({ state: spotifyPlayerProxy._state, at: ytPlayer.getCurrentTime(), barred: spotifyTracksFailed.has(id),
                queued: !!(currentRadioSong && currentRadioSong._queued), noMatch: !!(songCuedAt && songCuedAt.noMatch) }), r.spotify_id);
            rec.resolveAbort = false;
            const r1 = rec.resolves.length;
            const t0 = await p.evaluate(() => window.__toasts.length);
            await p.evaluate(() => prevSong());
            await until(() => rec.resolves.length > r1, 3000);
            await pageUntil(p, () => window.__yt[window.__yt.length - 1] === 'ytMatch0001', null, 3000);
            const after = await p.evaluate(({ id, t0 }) => ({ current: !!currentRadioSong && currentRadioSong.spotify_id === id, toasts: window.__toasts.slice(t0) }), { id: r.spotify_id, t0 });
            const lookups = rec.resolves.slice(r1).filter(b => JSON.stringify(b).includes(r.spotify_id) || JSON.stringify(b).includes(r.title)).length;
            const yt = await last(p);
            check('C82w ...but one whose match lookup failed (the connection dropped) rather than found none: Back starts it again, looks the match up again, and plays it',
                held.state === 5 && held.at === 60 && held.barred && held.queued && !held.noMatch && after.current && lookups >= 1 && yt.yt === 'ytMatch0001'
                && !after.toasts.some(m => /can.t play/.test(m)), { held, after, lookups, yt });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // Asked again at 1:00 (its length known from the loading news),
            // sought to 1:40 while it starts, paused from the lock screen,
            // then Spotify can't play it (playback_error), with no match:
            // cued at 1:40 on Spotify's player
            const r = sp(151);
            await ownTrack(p, rec, r);
            await p.evaluate(() => { window.__pos = []; navigator.mediaSession.setPositionState = (s) => { window.__pos.push(s); }; });
            rec.resolveNone = true;
            const m = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > m, 3000);
            await pageUntil(p, () => !spotifyPlayerProxy._loading);
            await emit(p, st(r.spotify_id, { loading: true, at: 60 }));
            // The lock screen's ~1 s tick starts over here, so only a stop tells it
            await p.evaluate(() => { ytPlayer.seekTo(100, true); mPositionStateTick = 0; });
            const r0 = rec.resolves.length;
            await p.evaluate(() => window.__ms.pause());
            // The pause tells it first: only what the cue tells it counts
            await p.evaluate(() => { window.__pos = []; });
            await fire(p, 'playback_error', { message: 'stand-in: it could not load' });
            await until(() => rec.resolves.length > r0, 3000);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            const told = await p.evaluate(() => ({ state: spotifyPlayerProxy._state, time: ytPlayer.getCurrentTime(), last: window.__pos[window.__pos.length - 1] || null,
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            check('C82p ...cued at 1:40 on Spotify\'s player (sought there while it started): the lock screen is told 1:40 of 3:20, as the page shows',
                told.state === 5 && told.time === 100 && !!told.last && told.last.position === 100 && told.last.duration === 200 && told.sleeve === '1:40 / 3:20', { told });
            // Then the lock screen seeks it to 2:30
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 150 }));
            await sleep(200);
            const sought = await p.evaluate(() => ({ cuedAt: songCuedAt && songCuedAt.at, last: window.__pos[window.__pos.length - 1] || null,
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            check('C82q ...and a seek from the lock screen to 2:30 shows on the page at once (no tick runs while it is cued), and the lock screen is told it',
                sought.cuedAt === 150 && sought.sleeve === '2:30 / 3:20' && !!sought.last && sought.last.position === 150 && sought.last.duration === 200, { sought });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // A plays on Spotify at 0:30 (its length known: 3:20), and another
            // row of the same track is cued there (as deleting A does when the
            // next row is that track), so it keeps its length. The lock screen
            // seeks it to 0:45
            const r = sp(153);
            const { i } = await stream(p, rec, r, 30);
            await p.evaluate((i) => { const s = Object.assign({}, songsData[i]); songsData.push(s); currentSongIndex = songsData.length - 1; return playSongSource(s, true); }, i);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 45 }));
            await sleep(200);
            const sought = await p.evaluate(() => ({ dur: ytPlayer.getDuration(),
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            const n = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > n, 3000);
            const again = { put: uriOf(rec.puts[n]), position: (rec.puts[n] || { body: {} }).body.position_ms };
            check('C82s a song only cued on Spotify\'s player (its length known), sought to 0:45 from the lock screen: it shows 0:45, and Play asks Spotify for it from 0:45',
                sought.dur === 200 && sought.sleeve === '0:45 / 3:20' && again.put === 'spotify:track:' + r.spotify_id && again.position === 45000, { sought, again });
            await ctx.close();
        }
        {
            const { ctx, p, rec } = await open();
            await deviceReady(p);
            // The same, sought past its end (as a lyric line of a longer
            // version, or a lock-screen scrubber left from the song before,
            // can be): it goes to its last second, as the desktop bar's End
            // key does, and Play asks Spotify for it from there
            const r = sp(155);
            const { i } = await stream(p, rec, r, 30);
            await p.evaluate((i) => { const s = Object.assign({}, songsData[i]); songsData.push(s); currentSongIndex = songsData.length - 1; return playSongSource(s, true); }, i);
            await pageUntil(p, () => !!spotifyPlayerProxy && spotifyPlayerProxy._state === 5, null, 3000);
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 250 }));
            await sleep(200);
            const sought = await p.evaluate(() => ({ cuedAt: songCuedAt && songCuedAt.at,
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            const n = rec.puts.length;
            await p.evaluate(() => toggleMusic());
            await until(() => rec.puts.length > n, 3000);
            const again = { put: uriOf(rec.puts[n]), position: (rec.puts[n] || { body: {} }).body.position_ms };
            check('C82u ...and sought past its end (4:10 of 3:20): it goes to its last second (3:19), and Play asks Spotify for it from there',
                sought.cuedAt === 199 && sought.sleeve === '3:19 / 3:20' && again.put === 'spotify:track:' + r.spotify_id && again.position === 199000, { sought, again });
            await ctx.close();
        }
        {
            const { ctx, p } = await open();
            // A YouTube song, paused (YouTube's player, as the stand-in here,
            // still reports the old place for a moment after a seek). The lock
            // screen seeks it to 2:30
            await play(p, sp(154, { spotify_id: '', youtube_id: 'ytPaused0154' }));
            await p.evaluate(() => { ytPlayer.pauseVideo(); onPlayerStateChange({ data: 2 });
                window.__pos = []; navigator.mediaSession.setPositionState = (s) => { window.__pos.push(s); }; });
            await p.evaluate(() => window.__ms.seekto({ action: 'seekto', seekTime: 150 }));
            await sleep(200);
            const shown = await p.evaluate(() => ({ onYoutube: ytPlayer === ytPlayerReal, last: window.__pos[window.__pos.length - 1] || null,
                sleeve: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent }));
            check('C82t a seek from the lock screen on a paused YouTube song shows where it went at once (2:30), and the lock screen is told it, though YouTube still reports the old place',
                shown.onYoutube && shown.sleeve === '2:30 / 3:20' && !!shown.last && shown.last.position === 150 && shown.last.duration === 200, { shown });
            await ctx.close();
        }
    }

    // ---- C84: Import everything, and sources the server can't read
    // (Spotify failing just then); the page reloads after an import
    {
        const { ctx, p } = await open();
        const reason = 'Spotify couldn’t read your Liked Songs just now. Try again in a moment.';
        const reasonPl = 'Spotify couldn’t read that playlist just now. Try again in a moment.';
        await p.route('**/spotify-library', (r) => {
            const body = JSON.parse(r.request().postData() || '{}');
            const answer = body.action === 'plan'
                ? { success: true, sources: [{ kind: 'liked', id: '', name: 'Liked Songs', total: 120 }, { kind: 'playlist', id: 'pl1', name: 'Road Trip', total: 2 },
                    { kind: 'playlist', id: 'pl2', name: 'Chill', total: 5 }, { kind: 'playlist', id: 'pl3', name: 'Gym', total: 7 }], skipped: 0 }
                : body.kind === 'liked' ? { success: false, error: reason }
                    : body.id === 'pl1' ? { success: true, imported: 2, next_offset: 2, done: true } : { success: false, error: reasonPl };
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
        });
        const reloaded = p.waitForEvent('load', { timeout: 15000 }).then(() => true, () => false);
        await p.evaluate(() => { showSpotifyImportModal(); importEntireSpotifyLibrary(); });
        await pageUntil(p, () => /Reloading/.test(document.getElementById('spotifyImportAllStatus').textContent), null, 5000);
        const status = await p.evaluate(() => document.getElementById('spotifyImportAllStatus').textContent).catch(() => '');
        const back = await reloaded;
        const toasted = await pageUntil(p, () => [...document.querySelectorAll('.m-toast')].some(t => /could not read/.test(t.textContent)), null, 5000);
        const toast = await p.evaluate(() => [...document.querySelectorAll('.m-toast')].map(t => t.textContent).join(' | ')).catch(() => '');
        const said = 'Imported 2 songs into 1 playlist · could not read: Liked Songs (' + reason + '); Chill, Gym (' + reasonPl + ')';
        check('C84 Import everything, where the server can\'t read three sources: the status line gives their names with the server\'s reasons, each said once for the names it is for, and after the page reloads a toast says the same',
            status.startsWith(said) && /Reloading/.test(status) && back && toasted && toast.startsWith(said), { status, back, toast });
        await ctx.close();
    }

    // ---- C85: Spotify's limit for this app used up, or a long wait, as the
    // server says it: Settings says why the account isn't shown, "Your
    // playlists" says it (and under a list cut short), a row's songs cut
    // short say how far they got, and Import everything stops there
    {
        const { ctx, p, rec } = await open();
        const limit = 'Spotify’s limit for this app is used up for now. Try again in about 2 hours.';
        rec.statusAnswer = { configured: true, connected: true, linked: true, user: { name: '', image: '', premium: false }, note: limit };
        await p.evaluate(() => showSettingsModal());
        await pageUntil(p, () => document.getElementById('spotifyStatusNote')?.hidden === false);
        const limited = await p.evaluate(() => {
            const note = document.getElementById('spotifyStatusNote');
            return { info: document.getElementById('spotifyUserInfo').textContent.trim(),
                shown: document.getElementById('spotifyConnected').style.display !== 'none',
                connect: document.getElementById('spotifyNotConnected').style.display !== 'none',
                note: note && !note.hidden ? note.textContent : null };
        });
        await p.evaluate(() => hideSettingsModal());
        rec.statusAnswer = LINKED_STATUS;
        await p.evaluate(() => showSettingsModal());
        await pageUntil(p, () => /Test Listener/.test(document.getElementById('spotifyUserInfo').textContent));
        const answered = await p.evaluate(() => document.getElementById('spotifyStatusNote')?.hidden === true);
        await p.evaluate(() => hideSettingsModal());
        check('C85 Settings, when Spotify\'s limit keeps the account from being read: connected (no Connect button), with the server\'s sentence saying why and when; gone once Spotify answers',
            /^Connected/.test(limited.info) && limited.shown && !limited.connect && limited.note === limit && answered, { limited, answered });

        rec.playlists = { success: false, error: limit, refused: false, limited: true };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /limit/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const noList = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        const some = 'Some of your playlists couldn’t be read. ' + limit;
        rec.playlists = { success: true, playlists: [{ id: 'pl1', name: 'Road Trip', image: '', tracks: 3, owner: 'Me' }], note: some };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /Road Trip/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const cut = await p.evaluate(() => ({ rows: document.querySelectorAll('#spotifyPlaylistsList .spotify-playlist-item').length,
            last: document.querySelector('#spotifyPlaylistsList > :last-child')?.textContent || '' }));
        // The row's songs: two of 150, then Spotify's limit
        await p.route('**/spotify', r => {
            const body = JSON.parse(r.request().postData() || '{}');
            if (body.action !== 'playlist_tracks') return r.fallback();
            const song = (n) => ({ title: 'Song ' + n, artist: 'Artist', album: '', cover: '', spotify_id: 'spRow000000' + n, duration_ms: 1000 });
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, songs: [song(1), song(2)], incomplete: true, playlistTotal: 150, limit }) });
        });
        await p.evaluate(() => document.querySelector('#spotifyPlaylistsList .spotify-playlist-item').click());
        await pageUntil(p, () => !!document.querySelector('.import-note'));
        const rowNote = await p.evaluate(() => document.querySelector('.import-note')?.textContent || '');
        await p.evaluate(() => hideSpotifyImportModal());
        check('C85b "Your playlists" says Spotify\'s limit in the server\'s words; a list cut short keeps its rows with the server\'s note under them; a row whose songs the limit cut short says how far the read got, and when to try again',
            noList === limit && cut.rows === 1 && cut.last === some && rowNote === 'Only 2 of 150 songs could be read. ' + limit, { noList, cut, rowNote });

        const asked = [];
        await p.route('**/spotify-library', (r) => {
            const body = JSON.parse(r.request().postData() || '{}');
            if (body.action !== 'plan') asked.push(body.kind + ':' + body.id);
            const answer = body.action === 'plan'
                ? { success: true, sources: [{ kind: 'liked', id: '', name: 'Liked Songs', total: 2 }, { kind: 'playlist', id: 'pl1', name: 'Road Trip', total: 2 },
                    { kind: 'playlist', id: 'pl2', name: 'Chill', total: 5 }, { kind: 'playlist', id: 'pl3', name: 'Gym', total: 7 }], skipped: 0 }
                : body.kind === 'liked' ? { success: true, imported: 2, next_offset: 2, done: true }
                    // A wait of two hours that doesn't say it's the limit
                    : body.id === 'pl1' ? { success: false, error: 'Spotify is busy right now. Try again in about 2 hours.', retry_after: 7200 }
                        : { success: false, error: limit, limited: true };
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
        });
        const reloaded = p.waitForEvent('load', { timeout: 15000 }).then(() => true, () => false);
        const started = Date.now();
        await p.evaluate(() => { showSpotifyImportModal(); importEntireSpotifyLibrary(); });
        await pageUntil(p, () => /Reloading/.test(document.getElementById('spotifyImportAllStatus').textContent), null, 5000);
        const took = Date.now() - started;
        const status = await p.evaluate(() => document.getElementById('spotifyImportAllStatus').textContent).catch(() => '');
        const back = await reloaded;
        const said = 'Imported 2 songs into 1 playlist · could not read: Road Trip (Spotify is busy right now. Try again in about 2 hours.); Chill, Gym (' + limit + ')';
        check('C85c Import everything: a wait over a minute isn\'t sat out, and Spotify\'s limit stops the import there, the sources left named with it and none of them asked for',
            status.startsWith(said) && took < 4000 && asked.join() === 'liked:,playlist:pl1,playlist:pl2' && back, { status, took, asked, back });
        await ctx.close();
    }

    // ---- C86: the connection has ended (Spotify won't refresh its token,
    // and the server dropped it), as the server says it
    {
        const ended = 'Your Spotify connection has ended: Spotify ends it six months after you connect, or when its access is taken back.';
        const { ctx, p, rec } = await open();
        rec.statusAnswer = { configured: true, connected: false, note: ended + ' Connect again to use Spotify here.' };
        await p.evaluate(() => showSettingsModal());
        await pageUntil(p, () => document.getElementById('spotifyStatusNote')?.hidden === false);
        const settings = await p.evaluate(() => {
            const note = document.getElementById('spotifyStatusNote');
            return { connect: document.getElementById('spotifyNotConnected').style.display !== 'none',
                connected: document.getElementById('spotifyConnected').style.display !== 'none',
                note: note && !note.hidden ? note.textContent : null };
        });
        await p.evaluate(() => hideSettingsModal());
        rec.statusAnswer = LINKED_STATUS;
        await p.evaluate(() => showSettingsModal());
        await pageUntil(p, () => /Test Listener/.test(document.getElementById('spotifyUserInfo').textContent));
        const after = await p.evaluate(() => document.getElementById('spotifyStatusNote')?.hidden === true);
        await p.evaluate(() => hideSettingsModal());
        check('C86 Settings, when the connection has ended: Connect, with the server\'s sentence saying why beside it; gone once connected',
            settings.connect && !settings.connected && settings.note === ended + ' Connect again to use Spotify here.' && after, { settings, after });

        const again = ended + ' Connect Spotify again in Settings → Account.';
        rec.playlists = { success: false, error: again, refused: true, ended: true };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /has ended/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const list = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        check('C86b "Your playlists", when the connection has ended: the server\'s sentence, not "could not read"', list === again, { list });

        const asked = [];
        await p.route('**/spotify-library', (r) => {
            const body = JSON.parse(r.request().postData() || '{}');
            if (body.action !== 'plan') asked.push(body.kind + ':' + body.id);
            const answer = body.action === 'plan'
                ? { success: true, sources: [{ kind: 'liked', id: '', name: 'Liked Songs', total: 2 }, { kind: 'playlist', id: 'pl1', name: 'Road Trip', total: 2 },
                    { kind: 'playlist', id: 'pl2', name: 'Chill', total: 5 }], skipped: 0 }
                : { success: false, error: again, ended: true };
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
        });
        const reloaded = p.waitForEvent('load', { timeout: 15000 }).then(() => true, () => false);
        await p.evaluate(() => { showSpotifyImportModal(); importEntireSpotifyLibrary(); });
        await pageUntil(p, () => /Reloading/.test(document.getElementById('spotifyImportAllStatus').textContent), null, 5000);
        const status = await p.evaluate(() => document.getElementById('spotifyImportAllStatus').textContent).catch(() => '');
        const back = await reloaded;
        const said = 'Imported 0 songs into 0 playlists · could not read: Liked Songs, Road Trip, Chill (' + again + ')';
        check('C86c Import everything, when the connection has ended: it stops at the first source, naming the ones left with the server\'s sentence, none of them asked for',
            status.startsWith(said) && asked.join() === 'liked:' && back, { status, asked, back });
        await ctx.close();

        // The page's own Spotify player, as it loads: the server says the
        // connection has ended, so Spotify songs play from YouTube, and the
        // first one to start says why
        const o2 = await open({ tokenEnded: true });
        await pageUntil(o2.p, () => spotifySdkGaveUp === true);
        const r = sp(170);
        await play(o2.p, r);
        await pageUntil(o2.p, () => [...document.querySelectorAll('.m-toast')].some(t => /connection has ended/.test(t.textContent)));
        const told = await o2.p.evaluate(() => [...document.querySelectorAll('.m-toast')].map(t => t.textContent).join(' | '));
        const s = await pageState(o2.p);
        check('C86d the player, when the server says the connection has ended: no Spotify player, the song plays from YouTube, and the page says the connection has ended and to connect again',
            /Your Spotify connection has ended, so Spotify songs play from YouTube/.test(told) && /connect Spotify again in Settings → Account/.test(told)
            && !s.proxy && s.onYoutube && o2.rec.puts.length === 0 && o2.rec.tokens >= 1, { told, s, puts: o2.rec.puts.length, tokens: o2.rec.tokens });
        await o2.ctx.close();
    }

    // ---- C87: Import everything leaves the playlists the server marks
    // unchanged since their last import as they are
    {
        // A run of it against the plan and answers given: what it asked
        // for, what its status line said along the way, and the reload
        const run = async (plan, answer) => {
            const { ctx, p } = await open();
            const asked = [];
            await p.route('**/spotify-library', (r) => {
                const body = JSON.parse(r.request().postData() || '{}');
                if (body.action !== 'plan') asked.push(body.kind + ':' + body.id);
                const reply = body.action === 'plan' ? { success: true, sources: plan, skipped: 0 } : answer(body);
                return r.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
            });
            const reloaded = p.waitForEvent('load', { timeout: 15000 }).then(() => true, () => false);
            await p.evaluate(() => {
                const status = document.getElementById('spotifyImportAllStatus');
                window.__said = [];
                new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
                showSpotifyImportModal();
                importEntireSpotifyLibrary();
            });
            await pageUntil(p, () => /Reloading/.test(document.getElementById('spotifyImportAllStatus').textContent), null, 5000);
            const said = await p.evaluate(() => window.__said.slice()).catch(() => []);
            const back = await reloaded;
            await ctx.close();
            return { asked, said, last: said[said.length - 1] || '', back };
        };
        const songs = { liked: 2, pl2: 5 };
        const a = await run([
            { kind: 'liked', id: '', name: 'Liked Songs', total: 2 },
            { kind: 'playlist', id: 'pl1', name: 'Road Trip', total: 3, unchanged: true },
            { kind: 'playlist', id: 'pl2', name: 'Chill', total: 5 },
            { kind: 'playlist', id: 'pl3', name: 'Focus', total: 4, unchanged: true },
        ], (body) => {
            const n = songs[body.kind === 'liked' ? 'liked' : body.id];
            return { success: true, done: true, next_offset: n, imported: n, slug: 'spotify-' + (body.id || 'liked') };
        });
        check('C87 Import everything: the playlists marked unchanged since their last import aren\'t asked for, the count goes over the ones read, and the summary says how many were left as they are',
            a.asked.join() === 'liked:,playlist:pl2' && a.said.some(t => t.startsWith('Importing 1/2: Liked Songs')) && a.said.some(t => t.startsWith('Importing 2/2: Chill'))
            && a.last.startsWith('Imported 7 songs into 2 playlists \u00b7 2 unchanged since the last import.') && a.back, a);

        const ended = 'Your Spotify connection has ended.';
        const b = await run([
            { kind: 'playlist', id: 'pl1', name: 'Road Trip', total: 3, unchanged: true },
            { kind: 'playlist', id: 'pl2', name: 'Chill', total: 5 },
            { kind: 'playlist', id: 'pl3', name: 'Focus', total: 4, unchanged: true },
            { kind: 'playlist', id: 'pl4', name: 'Gym', total: 6 },
        ], () => ({ success: false, error: ended, ended: true }));
        check('C87b ...and when it stops partway (the connection ended), the ones left as they are aren\'t named among those not read',
            b.asked.join() === 'playlist:pl2'
            && b.last.startsWith('Imported 0 songs into 0 playlists \u00b7 2 unchanged since the last import \u00b7 could not read: Chill, Gym (' + ended + ').') && b.back, b);
    }

    check('C18 no page errors and no error reports', sink.errs.length === 0 && sink.reports.length === 0, sink);
}

async function runNotSetUp(b, APP) {
    const sink = { errs: [], reports: [] };
    const { ctx, p, rec } = await openPage(b, APP, sink, { linked: false });
    const linked = await p.evaluate(() => typeof spotifyLinked === 'undefined' ? 'undefined' : spotifyLinked);
    await p.evaluate(() => showSettingsModal());
    await sleep(1000);
    check('S1 no Spotify on the server: the page says Spotify isn\'t linked, and Settings asks nothing about it', linked === false && rec.status === 0,
        { linked, status: rec.status });
    const r20 = sp(20);
    const a = await play(p, r20);
    await sleep(300);
    const s = await pageState(p, a.i);
    const active = await p.evaluate(() => String(activePlaylistId));
    check('S2 ...a Spotify row\'s YouTube match is stored as before', rec.resolves.length === 1 && String(rec.resolves[0].playlist_key) === active
        && Number(rec.resolves[0].song_index) === a.i && s.stored === 'ytMatch0001' && s.yt.join() === 'ytMatch0001', { resolves: rec.resolves, active, a, s });
    await p.evaluate(() => showSpotifyImportModal());
    const block = await p.evaluate(() => document.getElementById('spotifyUserPlaylists') === null);
    check('S3 ...and the import window has no "Your playlists"', block, block);
    check('S4 no page errors and no error reports', sink.errs.length === 0 && sink.reports.length === 0, sink);
    await ctx.close();
}

(async () => {
    const b = await L.launch();
    try {
        tag = 'shared server: ';
        const shared = await run(b, L.APP);
        await (shared ? runLinked : runNotSetUp)(b, L.APP);
        // The other way round, on an app server of its own
        const want = !shared;
        tag = `own server, Spotify ${want ? 'set up' : 'not set up'}: `;
        const taken = await listening(HOST, OWN_PORT);
        check(`setup: nothing else listens on ${OWN_PORT} (else stop it: lsof -nP -iTCP:${OWN_PORT} -sTCP:LISTEN)`, !taken, taken);
        if (!taken) {
            // Laravel's server.php serves from the working directory: public/
            const app = serve(['-S', `${HOST}:${OWN_PORT}`, '../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php'], path.join(REPO, 'public'),
                { SPOTIFY_CLIENT_ID: want ? 'test-client-id' : '', APP_URL: OWN.slice(0, -1), PHP_CLI_SERVER_WORKERS: '4', CACHE_STORE: 'array' });
            const ready = (await up(OWN + 'up')) && running(app);
            check('setup: it came up', ready, { ready });
            if (ready) {
                const got = await run(b, OWN);
                check('setup: it is set up the other way round', got === want, { want, got });
                await (got ? runLinked : runNotSetUp)(b, OWN);
            }
        }
    } finally {
        await b.close();
        stopServers();
    }
    const lines = results.map(r => (r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + (typeof r.info === 'string' ? r.info : JSON.stringify(r.info))));
    const passed = results.filter(r => r.ok).length;
    // Written in one go, and the process ends only once it is out: exiting
    // straight after this much output can lose its end down a pipe (CI's
    // run-all once got the results only up to C82b, and no "N/M passed")
    process.stdout.write(`${lines.join('\n')}\n\n${passed}/${results.length} passed\n`, () => process.exit(passed === results.length ? 0 : 1));
})().catch(e => { console.error(e); stopServers(); process.exit(1); });
