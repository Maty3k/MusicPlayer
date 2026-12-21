// Spotify playback (public/js/spotify-playback.js, its own file since it
// came out of script.js) still works end to end, with a stand-in for
// Spotify's Web Playback SDK served at the SDK's own address, so the real
// <script> order is what runs (queue-check calls initSpotifyPlayer itself):
//  A it loads before script.js and before the SDK's <script>, and its
//    functions are global; when the SDK runs, its ready callback is there
//  B the SDK's player starts and its device is ready; a Spotify-only song
//    plays on that device, the SDK's state shows on the page, pause goes to
//    the SDK; Connect reports a sign-in error; Disconnect signs out and
//    lets the SDK's player go.
//    With Spotify set up on the server (SPOTIFY_CLIENT_ID), it goes through
//    Settings → Spotify: coming back from Spotify's sign-in shows the
//    Premium account and starts the player, and after Disconnect the card
//    offers Connect again. Without it (as in CI) there is no card and the
//    page starts no player, so the test marks the account connected and
//    calls the SDK's own entry point, onSpotifyWebPlaybackSDKReady.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

// What the SDK script does: define window.Spotify, then call the page's
// window.onSpotifyWebPlaybackSDKReady. Its player reports to window.__sdk.
const STAND_IN_SDK = `
window.__sdk = { created: 0, listeners: {}, calls: [], readyType: typeof window.onSpotifyWebPlaybackSDKReady };
window.Spotify = { Player: function (opts) {
    window.__sdk.created++;
    window.__sdk.opts = { name: opts.name, volume: opts.volume, hasToken: typeof opts.getOAuthToken === 'function' };
    this.addListener = function (type, fn) { window.__sdk.listeners[type] = fn; };
    this.connect = function () {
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

(async () => {
    const b = await L.launch();
    // The app's service worker would make these requests itself, past p.route
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid'), serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const errs = [], dialogs = [], plays = [], logouts = [];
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

    // Back from Spotify's sign-in: the page checks the connection on load
    await p.goto(APP + '?spotify=connected');
    await p.waitForLoadState('load');

    // ---- A
    // The page's own scripts by name, and Spotify's SDK as 'SDK'
    const order = await p.evaluate(() => Array.from(document.scripts).map(s => s.src).filter(Boolean)
        .map(src => src.includes('sdk.scdn.co') ? 'SDK' : (src.match(/\/js\/([\w-]+)\.js/) || [])[1])
        .filter(Boolean));
    const at = n => order.indexOf(n);
    check('A1 spotify-playback.js loads after the scanner, before script.js and before the SDK',
        at('song-scanner') < at('spotify-playback') && at('spotify-playback') < at('script') && at('script') < at('SDK') && at('spotify-playback') > -1, order.join(','));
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
        // A connected Premium account, then what the SDK does once it loads
        await p.evaluate(() => { spotifyConnected = spotifyPremium = true; window.onSpotifyWebPlaybackSDKReady(); });
        await p.waitForFunction(() => spotifyDeviceId === 'fake-device', null, { timeout: 10000 }).catch(() => {});
    }
    console.log('Spotify set up on the server: ' + (configured ? 'yes (the Settings card is tested)' : 'no (the SDK\'s entry point is called)'));

    // ---- B: connected, the SDK's player started
    if (configured) {
        const card = await p.evaluate(() => ({
            connected: document.getElementById('spotifyConnected').style.display === '',
            notConnected: document.getElementById('spotifyNotConnected').style.display,
            info: document.getElementById('spotifyUserInfo').textContent.trim(),
        }));
        check('B1 Settings shows the Premium account', card.connected && card.notConnected === 'none' && /Test Listener/.test(card.info) && /PREMIUM/.test(card.info), JSON.stringify(card));
    }
    const sdk = await p.evaluate(() => ({ created: window.__sdk.created, opts: window.__sdk.opts, device: spotifyDeviceId, proxy: !!spotifyPlayerProxy }));
    check('B2 the SDK\'s player starts once and its device is ready', sdk.created === 1 && sdk.opts.name === 'Music Player' && sdk.opts.hasToken && sdk.device === 'fake-device' && sdk.proxy, JSON.stringify(sdk));

    // A Spotify-only song
    const ID = '4uLU6hMCjMI75M1A2tKUQC';
    await p.evaluate(id => playRadioSong({ title: 'Spotify Song', artist: 'Tester', album: '', cover: '', youtube_id: '', mp3_url: '', spotify_id: id }), ID);
    await p.waitForTimeout(800);
    check('B3 a Spotify-only song plays through the SDK\'s player', await p.evaluate(() => ytPlayer === spotifyPlayerProxy));
    const play = plays[plays.length - 1] || {};
    check('B4 ...on its device, with the token', plays.length === 1 && play.method === 'PUT' && /device_id=fake-device/.test(play.url)
        && play.auth === 'Bearer test-token' && JSON.parse(play.body || '{}').uris?.[0] === 'spotify:track:' + ID, JSON.stringify(plays));

    await p.evaluate(() => window.__sdk.listeners.player_state_changed({ paused: false, position: 42000, duration: 200000, track_window: { current_track: {} } }));
    await p.waitForTimeout(300);
    const playing = await p.evaluate(() => ({ btn: document.getElementById('playBtn').classList.contains('playing'), at: ytPlayer.getCurrentTime(), dur: ytPlayer.getDuration() }));
    check('B5 the SDK saying "playing" shows on the page, with its time', playing.btn && playing.at === 42 && playing.dur === 200, JSON.stringify(playing));

    await p.evaluate(() => toggleMusic()); await p.waitForTimeout(200);
    await p.evaluate(() => window.__sdk.listeners.player_state_changed({ paused: true, position: 43000, duration: 200000, track_window: { current_track: {} } }));
    await p.waitForTimeout(300);
    const paused = await p.evaluate(() => ({ calls: window.__sdk.calls.slice(), btn: document.getElementById('playBtn').classList.contains('playing') }));
    check('B6 pause goes to the SDK, and its "paused" shows', paused.calls.includes('pause') && !paused.btn, JSON.stringify(paused));

    // Connect: the server's error is shown
    await p.evaluate(() => connectSpotify()); await p.waitForTimeout(500);
    check('B7 Connect shows the server\'s sign-in error', dialogs.includes('Spotify sign-in is off in this test'), JSON.stringify(dialogs));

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
    check('B8 Disconnect signs out on the server', logouts.length === 1 && JSON.parse(logouts[0] || '{}').action === 'logout', JSON.stringify(logouts));
    check('B9 ...lets the SDK\'s player go and forgets the device', after.proxy === null && after.device === null && !after.connected && !after.premium && after.calls.includes('disconnect'), JSON.stringify(after));
    if (configured) check('B10 ...and Settings offers Connect again', after.notConnected === '' && after.card === 'none', JSON.stringify(after));
    check('B11 no errors', errs.length === 0, errs.join(' | '));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
