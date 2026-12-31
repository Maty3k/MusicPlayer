// Save for offline, on a phone: an uploaded song plays with no connection.
// The song is a real upload (a few seconds of tone, taken out again at the
// end), and the service worker is on, as it is for people.
//   S. The playlist's ⋯ offers it once a song can be saved, and saving keeps
//      the song on the device.
//   O. No connection: the app starts, the song plays and can be sought in;
//      the YouTube songs show they can't.
//   R. Taking it off the device again.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

/** A few seconds of a quiet tone, as a WAV file. */
function tone(seconds) {
    const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(800 * Math.sin(i * 2 * Math.PI * 440 / rate)), 44 + i * 2);
    return b;
}

(async () => {
    const b = await L.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: L.state('few'), serviceWorkers: 'allow' });
    await ctx.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com|lrclib\.net|fonts\.g/, (r) => r.abort());
    const p = await ctx.newPage();
    p.__errs = []; p.on('pageerror', (e) => p.__errs.push(e.message));
    p.__alerts = []; p.on('dialog', (d) => { p.__alerts.push(d.message()); d.accept(); });
    const save = (body) => p.evaluate((x) => fetch('/save-music', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x) }).then((r) => r.json()), body);
    const load = async () => { await p.goto(APP); await p.waitForLoadState('load'); await p.waitForTimeout(1200); };
    const openMenu = async () => {
        await p.evaluate(() => { if (!document.getElementById('musicPlayerView').classList.contains('active')) openPlayerView(); });
        await p.waitForTimeout(700);
        await p.tap('#mPlMore'); await p.waitForTimeout(500);
    };
    let index = -1;

    try {
        await load();
        await p.evaluate(() => navigator.serviceWorker.ready.then(() => navigator.serviceWorker.controller || new Promise((done) => { navigator.serviceWorker.addEventListener('controllerchange', done); setTimeout(done, 8000); })));
        const before = await p.evaluate(() => songsData.filter(songCanBeOffline).length);
        await openMenu();
        const no = await p.evaluate(() => !!document.querySelector('#mPlaylistSheet [data-m-pl="offline"]') && document.querySelector('#mPlaylistSheet [data-m-pl="offline"]').getClientRects().length > 0);
        await p.evaluate(() => history.back()); await p.waitForTimeout(500);

        // Upload a song and add it, as Add songs does
        const up = await p.evaluate(async (bytes) => uploadAudioFile(new File([new Uint8Array(bytes)], 'Tone.wav', { type: 'audio/wav' }), null), [...tone(6)]);
        const list = await p.evaluate(() => String(activePlaylistId));
        if (up.success) await save({ action: 'add', playlist: list, song: { title: 'Offline Tone', artist: 'Test', album: '', cover: '', youtube_id: '', mp3_url: up.mp3_url } });
        await load();
        index = await p.evaluate(() => songsData.findIndex((s) => s.title === 'Offline Tone'));
        await openMenu();
        const row = p.locator('#mPlaylistSheet [data-m-pl="offline"]');
        const offered = await row.isVisible();
        if (offered) await row.tap();
        await p.waitForFunction(() => getOfflinePlaylists().includes(String(activePlaylistId)), null, { timeout: 10000 }).catch(() => {});
        const kept = await p.evaluate(async (url) => ({ saved: getOfflinePlaylists(), file: !!url && !!(await (await caches.open(OFFLINE_MEDIA_CACHE)).match(url)) }), up.mp3_url);
        check('S1 a playlist of YouTube songs has no Save for offline; with an uploaded song it does', before === 0 && !no && index >= 0 && offered, { before, no, up, index, offered });
        check('S2 saving keeps the song on the device', kept.saved.includes(list) && kept.file && !p.__alerts.length, { kept, alerts: p.__alerts });
        await p.waitForTimeout(1500); // the worker keeps the page and its files

        await ctx.setOffline(true);
        p.__errs.length = 0;
        await p.reload().catch(() => {}); await p.waitForTimeout(2000);
        const off = await p.evaluate((i) => {
            openPlayerView();
            const look = (n) => { const r = document.querySelector(`#songList .song-list-item[data-index="${n}"]`); return r ? Number(getComputedStyle(r).opacity) : null; };
            return { online: navigator.onLine, mode: document.body.classList.contains('offline-mode'), n: songsData.length, song: look(i), other: look(songsData.findIndex((s) => !s.mp3_url)) };
        }, index).catch((e) => ({ error: e.message }));
        check('O1 with no connection the app starts, and only the YouTube songs are greyed out', off.online === false && off.mode && off.song === 1 && off.other < 0.7, off);
        await p.waitForTimeout(500);
        await p.tap(`#songList .song-list-item[data-index="${index}"]`);
        const audio = () => p.evaluate((url) => { const a = mp3PlayerProxy && mp3PlayerProxy._audio; return a && a.src.endsWith(url) ? { t: a.currentTime, paused: a.paused, d: a.duration, err: a.error && a.error.code } : null; }, up.mp3_url);
        let a1 = null;
        for (let i = 0; i < 24 && !(a1 && a1.t > 0.5); i++) { await p.waitForTimeout(250); a1 = await audio(); }
        check('O2 tapping the saved song plays it', !!a1 && a1.t > 0.5 && !a1.paused && !a1.err && Math.abs(a1.d - 6) < 0.2, a1);
        await p.evaluate(() => ytPlayer.seekTo(4, true)); await p.waitForTimeout(600);
        const a2 = await audio();
        check('O3 and it can be sought in', !!a2 && a2.t >= 4 && a2.t < 5.9, a2);
        check('O errors', p.__errs.length === 0, p.__errs);

        await ctx.setOffline(false);
        await load();
        await openMenu();
        await p.tap('#mPlaylistSheet [data-m-pl="offline"]');
        await p.waitForFunction(() => !getOfflinePlaylists().includes(String(activePlaylistId)), null, { timeout: 10000 }).catch(() => {});
        const gone = await p.evaluate(async (url) => ({ saved: getOfflinePlaylists(), file: !!(await (await caches.open(OFFLINE_MEDIA_CACHE)).match(url)) }), up.mp3_url);
        check('R1 the same row takes it off the device again', !gone.saved.includes(list) && !gone.file, gone);
    } finally {
        // The upload goes with its song
        await ctx.setOffline(false);
        if (index >= 0) {
            await load().catch(() => {});
            const out = await p.evaluate(() => songsData.findIndex((s) => s.title === 'Offline Tone')).catch(() => -1);
            if (out >= 0) await save({ action: 'delete', index: out }).catch(() => {});
        }
    }

    await b.close();
    const passed = results.filter((r) => r.ok).length;
    results.forEach((r) => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
