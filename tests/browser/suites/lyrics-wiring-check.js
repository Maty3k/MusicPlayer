// Synced lyrics (resources/js/lyrics.js, its own file since it came out of
// script.js) are still wired to script.js. lyrics-check covers which lyrics
// a song gets and when a line lights, calling lyrics.js itself; this covers
// what moving it could break: the places where script.js calls in, reached
// the way a listener reaches them, and what lyrics.js does as the page
// loads. LRCLIB is faked, the player is a stub whose time the checks set.
//  A it is in the app's script (/js/script.js) after playlist-import.js and
//    before script.js, not loaded on its own, and its functions are global;
//    the page loads with no errors, also when what it saved can't be read
//  B desktop: a song change loads that song's lyrics; once it plays, the
//    pick knows its length and the progress tick lights the lines; a click
//    on a line goes there, and a restart clears the lit line; the bar's
//    button opens them in the side panel, where the offset buttons work
//  C desktop: off, and a song's offset, are back after a reload, on the
//    controls as the page loads; the bar's button turns lyrics on again
//  D phone: Settings' switch says whether lyrics are on, and turns them off
//    and on for the song on the player
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const READS = ['getPlaylist', 'searchLibrary', 'stats', 'getAll'];

(async () => {
    const b = await L.launch();

    // unreadable: reading any saved lyrics setting throws
    async function open(vp, phone, unreadable) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        await ctx.addInitScript((unreadable) => {
            try {
                localStorage.setItem('songSource', 'youtube');
                // Once per tab (a reload keeps what the test set)
                if (!sessionStorage.getItem('lyricsWiring')) {
                    sessionStorage.setItem('lyricsWiring', '1');
                    ['lyricsEnabled', 'lyricsOffsets', 'lyricsChoices', 'dvPanel'].forEach(k => localStorage.removeItem(k));
                }
            } catch (e) { /* private mode */ }
            if (unreadable) {
                const get = Storage.prototype.getItem;
                Storage.prototype.getItem = function (k) {
                    if (/^lyrics(Enabled|Offsets|Choices)$/.test(k)) throw new DOMException('unreadable', 'SecurityError');
                    return get.call(this, k);
                };
            }
        }, !!unreadable);
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        // Ten lines per song, at 2 s, 6 s, 10 s…, each naming its song
        await p.route(/lrclib\.net\/api\/search/, (route) => {
            const q = new URL(route.request().url()).searchParams;
            const title = q.get('track_name');
            const lines = Array.from({ length: 10 }, (_, i) => `[00:${String(2 + i * 4).padStart(2, '0')}.00]${title}, line ${i + 1}`).join('\n');
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(title ? [{ id: 1, trackName: title, artistName: q.get('artist_name'),
                albumName: '', duration: 200, instrumental: false, plainLyrics: lines.replace(/\[[^\]]*\]/g, ''), syncedLyrics: lines }] : []) });
        });
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (READS.includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        // (after a reload too)
        p.stub = () => p.evaluate(() => {
            window.__t = 0; window.__seeks = [];
            const stub = { _s: 5, loadVideoById() { this._s = 1; }, cueVideoById() { this._s = 5; }, playVideo() { this._s = 1; }, pauseVideo() { this._s = 2; },
                stopVideo() {}, seekTo(t) { window.__t = t; window.__seeks.push(t); }, setVolume() {}, getVolume() { return 100; }, mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
                getPlayerState() { return this._s; }, getCurrentTime() { return window.__t; }, getDuration() { return 200; }, getVideoData() { return {}; }, destroy() {} };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
            window.fetchRadioRecommendations = function () {};
            shuffleMode = 'off'; shuffleQueue = []; loopMode = 'playlist';
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }
    // A song change, as a tap on a row makes it, then the player says it plays
    const change = async (p, i) => {
        const title = await p.evaluate((i) => { switchSong(i); return songsData[i].title; }, i);
        await p.waitForTimeout(60);
        await p.waitForFunction(() => !isChangingSong, null, { timeout: 6000, polling: 50 }).catch(() => {});
        return title;
    };
    const lyricsOf = (p, title) => p.waitForFunction((t) => { const l = document.querySelector('#sleeveLyrics .lyrics-line'); return l && l.textContent === t + ', line 1'; }, title, { timeout: 5000, polling: 50 }).then(() => true, () => false);
    const plays = p => p.evaluate(() => { ytPlayer._s = 1; onPlayerStateChange({ data: 1 }); });
    const litBecomes = (p, text) => p.waitForFunction((t) => { const l = document.querySelector('#sleeveLyrics .lyrics-line.active'); return (l ? l.textContent : null) === t; }, text, { timeout: 3000, polling: 50 }).then(() => true, () => false);
    const see = p => p.evaluate(() => {
        const text = s => { const el = document.querySelector(s); return el ? el.textContent : null; };
        return {
            lit: text('#sleeveLyrics .lyrics-line.active'), note: text('#sleeveLyrics .lyrics-placeholder'), lines: document.querySelectorAll('#sleeveLyrics .lyrics-line').length,
            offset: text('#lyricsOffsetValue'), off: document.getElementById('lyricsToggleBtn').classList.contains('off'), on: lyricsEnabled,
            saved: { on: localStorage.getItem('lyricsEnabled'), offsets: localStorage.getItem('lyricsOffsets') },
            panel: !!document.querySelector('#dvPanelLyrics #sleeveLyrics') && document.documentElement.classList.contains('dv-panel'),
            pressed: (document.getElementById('dvBarLyrics') || document.body).getAttribute('aria-pressed'),
        };
    });
    const click = (p, sel) => p.click(sel, { timeout: 5000 }).then(() => '', e => e.message.split('\n')[0]);

    // ---- A: the file in the app's script
    const d = await open({ width: 1440, height: 900 }, false);
    // The files the app's script joins, in order, from the lines naming them
    const app = await d.evaluate(async () => {
        const tag = Array.from(document.scripts).find(s => /\/js\/script\.js\?/.test(s.src));
        const text = tag ? await (await fetch(tag.src)).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: Array.from(document.scripts).some(s => /\/js\/lyrics\.js/.test(s.src)),
        };
    });
    const at = f => app.parts.indexOf('resources/js/' + f);
    check('A1 lyrics.js is in the app\'s script after playlist-import.js and before script.js, and not loaded on its own',
        at('playlist-import.js') > -1 && at('playlist-import.js') < at('lyrics.js') && at('lyrics.js') < at('script.js') && !app.alone, app);
    check('A2 its functions are global', await d.evaluate(() => ['loadLyricsForSong', 'renderLyrics', 'updateActiveLyric', 'maybeRefineLyricsWithDuration', 'clearActiveLyricHighlight', 'toggleLyrics', 'updateLyricsControls']
        .every(n => typeof window[n] === 'function')));
    check('A3 the page loads with no errors', d.__errs.length === 0, d.__errs);
    {
        const u = await open({ width: 1440, height: 900 }, false, true);
        // (dvSidePanel: script.js ran on to near its end)
        const s = await u.evaluate(() => ({ ran: !!window.dvSidePanel, on: typeof lyricsEnabled !== 'undefined' && lyricsEnabled })).catch(e => ({ stopped: e.message.split('\n')[0] }));
        check('A4 saved lyrics settings that can\'t be read count as none: lyrics are on, and the page runs', u.__errs.length === 0 && s.ran && s.on === true, { s, errs: u.__errs });
        await u.context().close();
    }

    // ---- B: desktop, a song's lyrics from the change to the restart
    await d.stub();
    const one = await change(d, 1);
    check('B1 a song change loads that song\'s lyrics', await lyricsOf(d, one), await see(d));
    const early = await d.evaluate(() => currentLyricsResult && currentLyricsResult.matchedWithDuration);
    await d.evaluate(() => { window.__t = 11; });
    await plays(d);
    const lit = await litBecomes(d, one + ', line 3');
    const known = await d.evaluate(() => currentLyricsResult && currentLyricsResult.matchedWithDuration);
    check('B2 once it plays, the pick knows the song\'s length', early === false && known === true, { early, known });
    check('B3 the progress tick lights the line at 11 s', lit, await see(d));
    await d.evaluate(() => { window.__t = 15; });
    check('B4 ...and moves on with the song', await litBecomes(d, one + ', line 4'), await see(d));

    const opened = await click(d, '#dvBarLyrics'); await d.waitForTimeout(500);
    const panel = await see(d);
    check('B5 the bar\'s button opens them in the side panel', !opened && panel.panel && panel.pressed === 'true' && panel.lines === 10, { opened, panel });
    const lineClick = await click(d, '#sleeveLyrics .lyrics-line[data-index="6"]');
    const jumped = await litBecomes(d, one + ', line 7');
    const seeks = await d.evaluate(() => window.__seeks);
    check('B6 a click on a line goes to it and lights it', !lineClick && jumped && seeks[seeks.length - 1] === 26, { lineClick, seeks, now: await see(d) });

    const plus = [await click(d, '#lyricsOffsetPlus'), await click(d, '#lyricsOffsetPlus'), await click(d, '#lyricsOffsetPlus'), await click(d, '#lyricsOffsetMinus')].join('');
    const moved = await see(d);
    check('B7 the offset buttons move the lyrics in half seconds, kept for the song', !plus && moved.offset === '+1s' && Object.values(JSON.parse(moved.saved.offsets || '{}')).join() === '1', { plus, moved });
    // At 29.5 s line 7 (26 s) is lit; a second sooner, line 8 (30 s) is
    await d.evaluate(() => { window.__t = 29.5; });
    check('B8 ...and the lit line follows the offset', await litBecomes(d, one + ', line 8'), await see(d));
    // In one go: no tick in between to clear it instead
    const restart = await d.evaluate(() => {
        const lit = () => { const l = document.querySelector('#sleeveLyrics .lyrics-line.active'); return l ? l.textContent : null; };
        const before = lit(); restartSong(); return { before, after: lit() };
    });
    check('B9 a restart clears the lit line at once', restart.before === one + ', line 8' && restart.after === null, restart);
    const two = await change(d, 2);
    const next = await lyricsOf(d, two);
    const other = await see(d);
    check('B10 the next song brings its own lyrics, with no offset', next && other.offset === '0s', { two, other });

    // ---- C: desktop, off and the offset over a reload
    const offClick = await click(d, '#lyricsToggleBtn'); await d.waitForTimeout(200);
    const off = await see(d);
    check('C1 the sleeve\'s button turns lyrics off', !offClick && off.off && !off.on && off.note === 'Lyrics are off' && off.saved.on === '0', { offClick, off });
    await d.evaluate(() => { localStorage.setItem('dvPanel', ''); });
    await d.reload(); await d.waitForTimeout(1200);
    const loaded = await see(d);
    check('C2 after a reload they are still off, and the controls say so as the page loads', loaded.off && !loaded.on && !loaded.panel, loaded);
    await d.stub();
    await change(d, 1); await d.waitForTimeout(300);
    const quiet = await see(d);
    check('C3 a song change leaves them off', quiet.note === 'Lyrics are off' && quiet.lines === 0, quiet);
    const onClick = await click(d, '#dvBarLyrics');
    const back = await lyricsOf(d, one); await d.waitForTimeout(400);
    const again = await see(d);
    check('C4 the bar\'s button turns them on and shows them, with the song\'s offset from before', !onClick && back && again.panel && again.on && !again.off && again.pressed === 'true' && again.offset === '+1s', { onClick, again });
    check('C5 no errors on the desktop', d.__errs.length === 0, d.__errs);
    await d.context().close();

    // ---- D: phone, Settings' switch
    const m = await open({ width: 390, height: 844 }, true);
    await m.stub();
    const three = await change(m, 3);
    const mine = await lyricsOf(m, three);
    await m.evaluate(() => { window.__t = 7; }); await plays(m);
    check('D1 a song change loads its lyrics, and they follow the song', mine && await litBecomes(m, three + ', line 2'), await see(m));
    const flip = () => m.evaluate(() => { showSettingsModal(); const t = document.getElementById('settingsLyricsToggle'); const was = t.checked; t.click(); hideSettingsModal(); return was; });
    const was = await flip(); await m.waitForTimeout(200);
    const mOff = await see(m);
    check('D2 Settings\' switch is on with them, and turns them off', was === true && !mOff.on && mOff.off && mOff.note === 'Lyrics are off', { was, mOff });
    const wasOff = await flip();
    check('D3 ...then says off, and turns them on for the song playing', wasOff === false && await lyricsOf(m, three) && await litBecomes(m, three + ', line 2'), { wasOff, now: await see(m) });
    check('D4 no errors on the phone', m.__errs.length === 0, m.__errs);

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + JSON.stringify(r.info))));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => {
    // What was checked before it stopped, and what stopped it
    console.error(e);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + JSON.stringify(r.info))));
    console.log('FAIL the suite stopped: ' + String((e && e.message) || e).split('\n')[0]);
    console.log(`\n${results.filter(r => r.ok).length}/${results.length + 1} passed`);
    process.exit(1);
});
