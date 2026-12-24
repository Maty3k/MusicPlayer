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
// and asks for a token as it connects, as the real one does.
const STAND_IN_SDK = `
window.__sdk = { created: 0, listeners: {}, calls: [], readyType: typeof window.onSpotifyWebPlaybackSDKReady };
window.Spotify = { Player: function (opts) {
    window.__sdk.created++;
    window.__sdk.opts = { name: opts.name, volume: opts.volume, hasToken: typeof opts.getOAuthToken === 'function' };
    this.addListener = function (type, fn) { window.__sdk.listeners[type] = fn; };
    this.connect = function () {
        opts.getOAuthToken(function (token) { window.__sdk.token = token; });
        setTimeout(function () { if (window.__sdk.listeners.ready) window.__sdk.listeners.ready({ device_id: 'fake-device' }); }, 50);
        return Promise.resolve(true);
    };
    this.getCurrentState = function () { return Promise.resolve(null); };
    ['resume', 'pause', 'seek', 'setVolume'].forEach(function (f) {
        this[f] = function () { window.__sdk.calls.push(f); return Promise.resolve(); };
    }, this);
    this.disconnect = function () { window.__sdk.calls.push('disconnect'); };
} };
if (typeof window.onSpotifyWebPlaybackSDKReady === 'function') window.onSpotifyWebPlaybackSDKReady();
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
    // Disconnect. (Without Spotify set up on the server the page asks too,
    // but has no Settings card to show it on and stops there.)
    let status = { success: true, configured: true, connected: true, user: { name: 'Test Listener', premium: true, image: '' } };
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

    await p.evaluate(() => window.__sdk.listeners.player_state_changed({ paused: false, position: 42000, duration: 200000, track_window: { current_track: {} } }));
    await p.waitForTimeout(300);
    const playing = await p.evaluate(() => ({ btn: document.getElementById('playBtn').classList.contains('playing'), at: ytPlayer.getCurrentTime(), dur: ytPlayer.getDuration() }));
    check('B7 the SDK saying "playing" shows on the page, with its time', playing.btn && playing.at === 42 && playing.dur === 200, JSON.stringify(playing));

    await p.evaluate(() => toggleMusic()); await p.waitForTimeout(200);
    await p.evaluate(() => window.__sdk.listeners.player_state_changed({ paused: true, position: 43000, duration: 200000, track_window: { current_track: {} } }));
    await p.waitForTimeout(300);
    const paused = await p.evaluate(() => ({ calls: window.__sdk.calls.slice(), btn: document.getElementById('playBtn').classList.contains('playing') }));
    check('B8 pause goes to the SDK, and its "paused" shows', paused.calls.includes('pause') && !paused.btn, JSON.stringify(paused));
    await p.evaluate(() => toggleMusic()); await p.waitForTimeout(200);
    const resumed = await p.evaluate(() => window.__sdk.calls.slice());
    check('B9 play again goes to the SDK as a resume', resumed.filter(c => c === 'resume').length === 1, JSON.stringify(resumed));

    // The track ends: paused at 0 with no track left, as the SDK reports it
    await p.evaluate(() => { window.__nexts = 0; window.playNextByLoop = function () { window.__nexts++; }; });
    await p.evaluate(() => window.__sdk.listeners.player_state_changed({ paused: true, position: 0, duration: 200000, track_window: { current_track: null } }));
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

(async () => {
    const b = await L.launch();
    try {
        tag = 'shared server: ';
        const shared = await run(b, L.APP);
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
