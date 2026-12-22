// The Up next queue (resources/js/queue.js, its own file since it came out of
// script.js) is still wired to script.js. queue-check covers what the queue
// does; this covers what moving it could break, the places where script.js
// reaches into it as the page loads:
//  A it is in the app's script (/js/script.js) after spotify-playback.js and
//    before script.js, not loaded on its own, and its functions are global;
//    the page loads with no errors (after script.js, the desktop side
//    panel's first draw would read queue.js's let and const too early)
//  B desktop: queueing updates the bar's count; Up next opens in the side
//    panel (script.js's wrapper of openQueueModal), its rows are labelled
//    (the wrapper of renderQueue); a "Next from" song plays on a click
//    (the click listener queue.js adds on load)
//  C phone: a queue saved on this device is back after a reload, counted
//    on Now Playing; Up next opens as a window, follows the song as it
//    changes (followSongChanges, which stays in script.js) and closes with
//    back (script.js wraps its open/close for the back button)
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const READS = ['getPlaylist', 'searchLibrary', 'stats', 'getAll'];

(async () => {
    const b = await L.launch();

    async function open(vp, phone, savedQueue) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        await ctx.addInitScript((saved) => {
            try {
                localStorage.setItem('songSource', 'youtube');
                // Once per tab (a reload keeps what the test queued)
                if (!sessionStorage.getItem('queueWiring')) {
                    sessionStorage.setItem('queueWiring', '1');
                    if (saved) localStorage.setItem('playQueue', saved); else localStorage.removeItem('playQueue');
                }
            } catch (e) { /* private mode */ }
        }, savedQueue || '');
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (READS.includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        p.load = async () => {
            await p.goto(APP); await p.waitForTimeout(1200);
            // Songs play on a stub; no radio or lyrics lookups
            await p.evaluate(() => {
                const stub = { _s: 5, loadVideoById() { this._s = 1; }, cueVideoById() { this._s = 5; }, playVideo() { this._s = 1; }, pauseVideo() { this._s = 2; },
                    stopVideo() {}, seekTo() {}, setVolume() {}, getVolume() { return 100; }, mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
                    getPlayerState() { return this._s; }, getCurrentTime() { return 0; }, getDuration() { return 200; }, getVideoData() { return {}; }, destroy() {} };
                ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
                window.fetchRadioRecommendations = function () {};
                window.loadLyricsForSong = async function () {};
            });
        };
        await p.load();
        return p;
    }
    const settle = async (p) => {
        await p.waitForTimeout(60);
        await p.waitForFunction(() => !isChangingSong, null, { timeout: 6000, polling: 50 }).catch(() => {});
        await p.waitForTimeout(150);
    };

    // ---- A + B: desktop
    const d = await open({ width: 1440, height: 900 }, false);
    // The files the app's script joins, in order, from the lines naming them
    const app = await d.evaluate(async () => {
        const tag = Array.from(document.scripts).find(s => /\/js\/script\.js\?/.test(s.src));
        const text = tag ? await (await fetch(tag.src)).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: Array.from(document.scripts).some(s => /\/js\/queue\.js/.test(s.src)),
        };
    });
    const at = f => app.parts.indexOf(f);
    check('A1 queue.js is in the app\'s script after spotify-playback.js and before script.js, and not loaded on its own',
        at('resources/js/spotify-playback.js') > -1 && at('resources/js/spotify-playback.js') < at('resources/js/queue.js') && at('resources/js/queue.js') < at('resources/js/script.js') && !app.alone, JSON.stringify(app));
    check('A2 its functions are global', await d.evaluate(() => ['queueSong', 'renderQueue', 'openQueueModal', 'hideQueueModal', 'updateQueueBadge', 'restoreQueue', 'nextFrom', 'queueWindowOpen']
        .every(n => typeof window[n] === 'function')));
    check('A3 the page loads with no errors', d.__errs.length === 0, d.__errs.join(' | '));

    const titles = await d.evaluate(() => {
        if (songsData.length < 6) return null;
        // In order, as queue-check plays (the test account shuffles, and with
        // shuffle on "Next from" only says so)
        shuffleMode = 'off'; shuffleQueue = []; loopMode = 'playlist';
        queueSong(songsData[3], false);
        queueSong(songsData[4], false);
        return [songsData[3].title, songsData[4].title];
    });
    await d.waitForTimeout(200);
    const bar = await d.evaluate(() => { const c = document.getElementById('dvBarQueueCount'); return c && { text: c.textContent, hidden: c.hidden }; });
    check('B1 queueing two songs counts them on the bar', titles && bar && bar.text === '2' && !bar.hidden, JSON.stringify({ titles, bar }));

    await d.evaluate(() => openQueueModal()); await d.waitForTimeout(400);
    const panel = await d.evaluate(() => ({
        inPanel: !!document.querySelector('#dvPanelQueue #queueBody'),
        panelOpen: document.documentElement.classList.contains('dv-panel'),
        modal: document.getElementById('queueModal').classList.contains('active'),
    }));
    check('B2 Up next opens in the side panel, not as a window', panel.inPanel && panel.panelOpen && !panel.modal, JSON.stringify(panel));
    const labels = await d.evaluate(() => Array.from(document.querySelectorAll('#queueBody .queue-item[data-qindex] .queue-item-remove')).map(b => b.getAttribute('aria-label')));
    check('B3 its rows say which song they\'re for', titles && labels.length === 2 && labels[0] === 'Remove from queue: ' + titles[0] && labels[1] === 'Remove from queue: ' + titles[1], JSON.stringify(labels));

    const nf = await d.evaluate(() => {
        const row = document.querySelector('#queueBody .dv-nf-row[data-nf-index]');
        return row ? { index: +row.dataset.nfIndex, title: songsData[+row.dataset.nfIndex].title, before: currentSongIndex } : null;
    });
    // (a click, as a person would: the row has to be there and on top)
    let clickErr = null;
    if (nf) await d.click(`#queueBody .dv-nf-row[data-nf-index="${nf.index}"]`, { timeout: 5000 }).catch(e => { clickErr = e.message.split('\n')[0]; });
    await settle(d);
    const playing = await d.evaluate(() => ({ idx: currentSongIndex, radio: !!currentRadioSong }));
    // (that song isn't the one playing already, or the click would prove nothing)
    check('B4 a "Next from" song plays on a click', nf && nf.index !== nf.before && !clickErr && playing.idx === nf.index && !playing.radio, JSON.stringify({ nf, clickErr, playing }));
    check('B5 no errors', d.__errs.length === 0, d.__errs.join(' | '));

    // ---- C: phone, with two songs saved in this device's queue
    const saved = await d.evaluate(() => localStorage.getItem('playQueue'));
    const m = await open({ width: 390, height: 844 }, true, saved);
    const npCount = await m.evaluate(() => { const c = document.getElementById('mNpQueueCount'); return c && { text: c.textContent, hidden: c.hidden }; });
    const restored = await m.evaluate(() => playQueue.map(q => q.title));
    check('C1 the saved queue is back after a reload, counted on Now Playing', titles && restored.join('|') === titles.join('|') && npCount && npCount.text === '2' && !npCount.hidden,
        JSON.stringify({ restored, npCount }));

    await m.evaluate(() => openQueueModal()); await m.waitForTimeout(400);
    check('C2 Up next opens as a window on the phone', await m.evaluate(() => document.getElementById('queueModal').classList.contains('active')));
    const next = await m.evaluate(() => {
        const i = currentSongIndex === 1 ? 2 : 1;
        switchSong(i);
        return songsData[i].title;
    });
    await settle(m);
    const nowRow = await m.evaluate(() => { const t = document.querySelector('#queueBody .queue-now .queue-item-title'); return t ? t.textContent : null; });
    check('C3 the open window follows the song as it changes', nowRow === next, JSON.stringify({ nowRow, next }));

    // Without the back layer, back leaves the page (to about:blank here)
    await m.evaluate(() => history.back()).catch(() => {}); await m.waitForTimeout(600);
    const after = await m.evaluate(() => ({ closed: !document.getElementById('queueModal').classList.contains('active'),
        path: location.pathname, player: typeof songsData !== 'undefined' })).catch(() => ({ left: m.url() }));
    check('C4 back closes it, and the player is still there', !after.left && after.closed && after.path === '/' && after.player, JSON.stringify(after));
    check('C5 no errors', m.__errs.length === 0, m.__errs.join(' | '));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => {
    // What was checked before it stopped, and what stopped it
    console.error(e);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    console.log('FAIL the suite stopped: ' + String((e && e.message) || e).split('\n')[0]);
    console.log(`\n${results.filter(r => r.ok).length}/${results.length + 1} passed`);
    process.exit(1);
});
