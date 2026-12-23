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
//    the page while Spotify streams.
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
// As v1.10 does, getCurrentState gives the last state it reported, and
// after a null one (another device took the playback) it holds nothing:
// a pause, a resume or a seek then fails with playback_error.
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
        this[f] = function () {
            window.__sdk.calls.push(f);
            var error = window.__sdk.listeners.playback_error;
            if (f !== 'setVolume' && window.__sdk.orphan && error) {
                setTimeout(function () { error({ message: 'Cannot perform operation; no list was loaded.' }); }, 0);
            }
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
// { status, reason } for Spotify's error body with that reason.
async function openPage(b, APP, sink, o = {}) {
    const ORIGIN = new URL(APP).origin;
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid'), serviceWorkers: 'block' });
    if (o.mode) await ctx.addInitScript((m) => { window.__sdkMode = m; }, o.mode);
    if (o.sdkHold) await ctx.addInitScript(() => { window.__sdkHold = true; });
    const p = await ctx.newPage();
    const rec = { puts: [], resolves: [], status: 0, statusDone: 0, tokens: 0, writes: [], logouts: 0, putStatus: 204, putStatuses: [], statusGate: null,
        repeats: [], switchGate: null, switchHeld: 0,
        statusAnswer: LINKED_STATUS, playlists: { success: true, playlists: [{ id: 'pl1', name: 'Road Trip', image: '', tracks: 3, owner: 'Me' }] } };
    p.on('pageerror', e => sink.errs.push(tag + e.message));
    await p.route(/youtube\.com|ytimg\.com|spotify\.com|scdn\.co|lrclib\.net/, r => r.abort());
    await p.route('https://sdk.scdn.co/spotify-player.js', async r => {
        if (o.sdk === 'blocked') return r.abort();
        return r.fulfill({ contentType: 'text/javascript', body: STAND_IN_SDK });
    });
    await p.route(/api\.spotify\.com\/v1\/me\/player\/play/, r => {
        rec.puts.push({ url: r.request().url(), auth: r.request().headers().authorization || '', body: JSON.parse(r.request().postData() || '{}') });
        // Each play request takes the next of putStatuses, then putStatus
        const next = rec.putStatuses.length ? rec.putStatuses.shift() : rec.putStatus;
        const { status, reason } = typeof next === 'object' ? next : { status: next };
        if (!reason) return r.fulfill({ status, body: '' });
        return r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { status, message: 'stand-in', reason } }) });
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
        if (o.tokenGate) await o.tokenGate;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ access_token: 'test-token' }) });
    });
    await p.route('**/spotify?action=playlists', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(rec.playlists) }));
    await p.route('**/spotify', r => {
        rec.logouts++;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    // A match for every track; stored when the page names the song (as the
    // server does for an account without Spotify linked)
    await p.route('**/spotify-resolve', r => {
        const body = JSON.parse(r.request().postData() || '{}');
        rec.resolves.push(body);
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, youtube_id: 'ytMatch0001', cached: true,
            saved: body.playlist_key !== '' && Number(body.song_index) >= 0 }) });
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
    // 'cue:' + what it cued; __ytResumes: its Play on what it holds); no
    // radio or lyrics lookups; the page's toasts in window.__toasts
    await p.evaluate((install) => {
        window.__yt = [];
        window.__ytResumes = 0;
        window.__ytStub = { _s: 5, _v: '', loadVideoById(id) { window.__yt.push(id); this._v = id; this._s = 1; },
            cueVideoById(id) { window.__yt.push('cue:' + id); this._v = id; this._s = 5; },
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
// for none; o.name its title), paused or not, still loading (o.loading), at
// a position (o.at, in seconds), the account's repeat (o.repeat: 0 off, 1
// the list, 2 the track), and the tracks played before it (o.prev)
const st = (id, o = {}) => ({ paused: !!o.paused, loading: !!o.loading, position: (o.at || 0) * 1000, duration: 200000, repeat_mode: o.repeat || 0,
    track_window: { current_track: id ? { id, uri: 'spotify:track:' + id, name: o.name || '', linked_from: { id: null, uri: null } } : null,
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
        rec.playlists = { success: false, error: 'Spotify said no' };
        await p.evaluate(() => showSpotifyImportModal());
        await pageUntil(p, () => /Could not read/.test(document.getElementById('spotifyPlaylistsList').textContent));
        const failed = await p.evaluate(() => document.getElementById('spotifyPlaylistsList').textContent.trim());
        await p.evaluate(() => hideSpotifyImportModal());
        check('C11 the import window lists "Your playlists" on a linked page with no Settings visit first, and says so when Spotify won\'t give them',
            list.shown && /Road Trip/.test(list.text) && /Could not read your Spotify playlists/.test(failed) && rec.status === 0, { list, failed, status: rec.status });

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
        const lastResolve = rec.resolves[rec.resolves.length - 1] || {};
        check('C25 Spotify\'s player goes away mid-song (authentication_error): the song goes on from its YouTube match, looked up for this page only, counted once',
            !m1.proxy && m1.gaveUp && m1.calls.includes('disconnect') && m1.onYoutube && m1.yt[m1.yt.length - 1] === 'ytMatch0001'
            && rec.resolves.length === r0 + 1 && lastResolve.playlist_key === '' && counted(rec, rH) === 1, { m1, lastResolve, counted: counted(rec, rH) });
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
        check('C26 Spotify\'s player goes away while its song is paused: the song waits cued on YouTube; Play plays it there, still counted once',
            cued.yt.join() === 'cue:ytMatch0001' && !cued.proxy && s.yt.join() === 'cue:ytMatch0001,ytMatch0001' && s.onYoutube && counted(rec, rI) === 1
            && rec.resolves.length === 1, { cued, s, counted: counted(rec, rI), resolves: rec.resolves.length });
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
        await pageUntil(p, () => ytPlayer === ytPlayerReal);
        await sleep(300);
        check('C35 the next track\'s catch-up reads the track before (Spotify hasn\'t switched yet): none of its time counts, and a playback_error still moves the new one to YouTube',
            c1.track === rD.spotify_id && c1.state === 3 && c1.starting && c1.time === 0 && await failed(rD.spotify_id), { c1 });

        // Paused (the media key) while the next track starts
        const rE = sp(64), rF = sp(65);
        await stream(p, rec, rE);
        const n3 = rec.puts.length;
        await play(p, rF);
        await afterPut(n3);
        const c2 = (await calls()).length;
        const st3 = await p.evaluate(() => ytPlayer.getPlayerState());
        await p.evaluate(() => toggleMusic());
        const afterBtn = { calls: (await calls()).slice(c2), puts: rec.puts.length - n3 };
        await p.evaluate(() => ytPlayer.pauseVideo());
        const held = { calls: (await calls()).slice(c2), shown: await p.evaluate(() => ytPlayer.getPlayerState()), playing: await btnPlaying(p) };
        await emit(p, st(rF.spotify_id, { loading: true }));
        await emit(p, st(rF.spotify_id, { at: 0 }));
        await sleep(300);
        const e1 = { calls: (await calls()).slice(c2), proxy: await proxyState(p), playing: await btnPlaying(p) };
        check('C36 the media key pauses a track still starting: nothing reaches the SDK until it starts, then it is paused (the page\'s own button meanwhile does nothing)',
            st3 === 3 && afterBtn.calls.length === 0 && afterBtn.puts === 1 && held.calls.length === 0 && held.shown === 2 && !held.playing
            && e1.calls.join() === 'pause' && e1.proxy.state === 2 && !e1.playing, { st3, afterBtn, held, e1 });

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
        const j1 = { puts: rec.puts.length - n7, failed: [await failed(rJ.spotify_id), await failed(rK.spotify_id)], s: await pageState(p) };
        await p.evaluate(() => { spotifyBackoffUntil = 0; });
        await play(p, rL);
        await until(() => rec.puts.length > n7 + 1);
        await sleep(200);
        check('C40 Spotify says too many requests (429): the song plays from YouTube (the track isn\'t barred), and so does the next one, at once, with no play request; once the wait is over, Spotify tracks stream again',
            j1.puts === 1 && !j1.failed[0] && !j1.failed[1] && aK.ms < 2500 && j1.s.onYoutube && rec.resolves.length === r1 + 2
            && rec.puts.length === n7 + 2 && uriOf(rec.puts[n7 + 1]) === 'spotify:track:' + rL.spotify_id, { j1, aK, puts: rec.puts.slice(n7).map(uriOf) });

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
        check('C41 Spotify says the app\'s quota is used up (429 QUOTA_EXCEEDED): Spotify songs play from YouTube from now on, with no more play requests; the page says so once',
            m1.puts === 1 && m1.toasts.length === 1 && /limit/.test(m1.toasts[0]) && !m1.failed && m1.s.onYoutube, m1);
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
        check('C43 Spotify turns its token down before anything plays (authentication_error): nothing said then; the next Spotify song plays from YouTube, and the page says to connect again, once',
            before.length === 0 && after.length === 1 && /connect it again/.test(after[0]) && !s.proxy && rec.puts.length === 0 && s.onYoutube, { before, after, s, puts: rec.puts.length });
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
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + (typeof r.info === 'string' ? r.info : JSON.stringify(r.info)))));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); stopServers(); process.exit(1); });
