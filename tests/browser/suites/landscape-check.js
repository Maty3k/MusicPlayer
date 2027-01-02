// Phone landscape: the player screen splits into the playlist (left) and
// the playing song (right: cover, names, lyrics, progress, transport).
//  A layout at 844x390, 932x430 and 667x375: both halves on screen, nothing
//    past the screen's edges, the list scrolls, the dock steps aside
//  B the right half works: play, previous, next, shuffle and repeat reach
//    the player; a thumb drag on the progress bar seeks where it's let go,
//    and nowhere while the song has no length yet, or none to seek in (a
//    live stream); a thumb's tap on the bar or a tap on a lyric line of a
//    paused song shows where it went at once (the dock and the lock screen
//    too) and lights that line (with a lyric offset too), and a line past
//    the song's end goes to its last second
//  C back to the crate brings the dock back; rotating to portrait and
//    back leaves nothing stuck
//  D portrait phones and the desktop don't get any of it; the desktop bar
//    and its keys seek nowhere in a live stream either
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

const LRC = Array.from({ length: 30 }, (_, i) => `[00:${String(i * 2).padStart(2, '0')}.00]Lyric line ${i + 1}`).join('\n');

(async () => {
    const b = await L.launch();

    async function open(vp, opts = {}) {
        const touch = opts.touch !== false;
        const ctx = await b.newContext({ viewport: vp, isMobile: touch, hasTouch: touch, storageState: L.state('mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route(/lrclib\.net/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([
            { id: 1, trackName: 'Song 1 of Favorites', artistName: 'Artist A', duration: 200, syncedLyrics: LRC, plainLyrics: 'x' }]) }));
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['getPlaylist', 'searchLibrary', 'stats', 'getAll'].includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        await p.evaluate(async () => {
            window.__calls = []; window.__t = 20;
            const stub = { _s: 1, loadVideoById() {}, cueVideoById() {}, playVideo() {}, pauseVideo() {}, stopVideo() {},
                seekTo(t) { window.__t = t; window.__calls.push('seek ' + Math.round(t)); }, setVolume() {}, getVolume() { return 100; },
                mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
                getPlayerState() { return this._s; }, getCurrentTime() { return window.__t; }, getDuration() { return 200; }, getVideoData() { return {}; }, destroy() {} };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
            // Record what the transport asks for instead of changing songs
            window.toggleMusic = () => window.__calls.push('toggle');
            window.prevSong = () => window.__calls.push('prev');
            window.nextSong = () => window.__calls.push('next');
            window.toggleShuffle = () => window.__calls.push('shuffle');
            window.toggleLoopMode = () => window.__calls.push('loop');
            openPlayerView();
            await loadLyricsForSong(songsData[currentSongIndex], 200);
            updateSleeveProgress();
        });
        await p.waitForTimeout(500);
        return { ctx, p };
    }

    const layout = (p) => p.evaluate(() => {
        const box = (sel) => {
            const e = document.querySelector(sel);
            if (!e) return null;
            const r = e.getBoundingClientRect();
            return { x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), d: getComputedStyle(e).display };
        };
        const list = document.getElementById('songList');
        return {
            vw: innerWidth, vh: innerHeight,
            sidebar: box('.music-sidebar'), main: box('.music-main'), list: box('#songList'),
            art: box('.sleeve-art'), title: box('.sleeve-mobile-nowplaying'), lyrics: box('.sleeve-lyrics-zone'),
            progress: box('.sleeve-progress'), transport: box('#mTransport'), play: box('#mPlayBtn'),
            dock: box('#mDock'), grid: getComputedStyle(document.querySelector('.vinyl-sleeve')).display,
            listScrolls: list.scrollHeight > list.clientHeight + 4,
            pageScrolls: document.scrollingElement.scrollHeight > innerHeight + 1,
        };
    });
    const inside = (bx, s) => bx && bx.w > 0 && bx.x >= -1 && bx.y >= -1 && bx.r <= s.vw + 1 && bx.b <= s.vh + 1;

    // A: layout
    for (const vp of [{ width: 844, height: 390 }, { width: 932, height: 430 }, { width: 667, height: 375 }]) {
        const { ctx, p } = await open(vp);
        const s = await layout(p);
        const tag = `${vp.width}x${vp.height}`;
        check(`A ${tag}: list on the left, player on the right`, s.sidebar.x <= 1 && s.main.x >= s.sidebar.r - 1 && s.grid === 'grid', s);
        check(`A ${tag}: cover, names, progress and transport all on screen`,
            ['art', 'title', 'progress', 'transport', 'play'].every(k => inside(s[k], s)), s);
        check(`A ${tag}: the list scrolls in its half, the page doesn't`, s.listScrolls && !s.pageScrolls && inside(s.list, s), s);
        check(`A ${tag}: lyrics have room between the names and the progress`, s.lyrics && s.lyrics.h >= 80 && s.lyrics.y >= s.title.b - 1 && s.lyrics.b <= s.progress.y + 1, s);
        check(`A ${tag}: the dock steps aside`, s.dock.d === 'none', s);
        check(`A ${tag}: errors`, p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // B: the right half works
    {
        const { ctx, p } = await open({ width: 844, height: 390 });
        for (const id of ['mPlayBtn', 'mPrevBtn', 'mNextBtn', 'mShuffleBtn', 'mLoopBtn']) await p.tap('#' + id);
        const calls = await p.evaluate(() => window.__calls.slice());
        check('B play, previous, next, shuffle and repeat reach the player', ['toggle', 'prev', 'next', 'shuffle', 'loop'].every(c => calls.includes(c)), calls);

        await p.evaluate(() => { window.__calls = []; });
        const bar = await p.evaluate(() => { const r = document.getElementById('sleeveProgressBar').getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
        // A touch drag from 10% to 75% of the bar
        const cdp = await ctx.newCDPSession(p);
        const pt = (f) => [{ x: bar.x + bar.w * f, y: bar.y }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.1) });
        for (const f of [0.3, 0.5, 0.75]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(f) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.waitForTimeout(400);
        const seeks = await p.evaluate(() => window.__calls.filter(c => c.startsWith('seek')));
        const last = seeks.length ? Number(seeks[seeks.length - 1].split(' ')[1]) : -1;
        check('B a thumb drag on the progress bar seeks where it is let go (75% of 200s)', Math.abs(last - 150) <= 4, seeks);

        // The same drag while the song has no length yet (it sought to 0:00)
        await p.evaluate(() => { window.__calls = []; ytPlayer.getDuration = () => 0; document.getElementById('sleeveProgressFill').style.width = '0%'; });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.1) });
        for (const f of [0.3, 0.5, 0.75]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(f) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.waitForTimeout(400);
        const none = await p.evaluate(() => ({ seeks: window.__calls.filter(c => c.startsWith('seek')), fill: parseFloat(document.getElementById('sleeveProgressFill').style.width) }));
        check('B ...and while the song has no length yet, it seeks nowhere (the drag still shows where it is)', none.seeks.length === 0 && Math.abs(none.fill - 75) <= 4, none);

        // ...nor for a live stream (no length to seek in): a drag, or a tap once the drag is over
        await p.evaluate(() => { window.__calls = []; ytPlayer.getDuration = () => Infinity; });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.1) });
        for (const f of [0.3, 0.5, 0.75]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(f) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.waitForTimeout(600);
        await p.evaluate((x) => document.getElementById('sleeveProgressBar').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x })), bar.x + bar.w * 0.5);
        await p.waitForTimeout(200);
        const live = await p.evaluate(() => window.__calls.filter(c => c.startsWith('seek')));
        check('B ...nor for a live stream (no length to seek in): a drag or a tap seeks nowhere', live.length === 0, live);

        // Paused, with a player that reports a seek's place a moment late (as
        // YouTube's does): a thumb's tap on the bar (the scrub's pointer
        // events, as phones send them; its click is swallowed), then a tap on
        // a lyric line, shows where it went at once, on the dock and the
        // lock screen too
        await p.evaluate(() => {
            window.__calls = []; ytPlayer.getDuration = () => 200; ytPlayer._s = 2; onPlayerStateChange({ data: 2 });
            ytPlayer.seekTo = (t) => { window.__calls.push('seek ' + Math.round(t)); setTimeout(() => { window.__t = t; }, 1500); };
            window.__pos = []; navigator.mediaSession.setPositionState = (s) => { window.__pos.push(s); };
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.5) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.waitForTimeout(100);
        const tapped = await p.evaluate(() => {
            const told = window.__pos[window.__pos.length - 1] || null;
            const dock = document.getElementById('mDockProgress');
            const elapsed = document.getElementById('sleeveTimeElapsed').textContent;
            return { elapsed, told: told && { position: told.position, duration: told.duration },
                matches: !!told && elapsed === formatTime(told.position),
                dock: dock ? parseFloat(String(dock.style.transform).replace('scaleX(', '')) : null };
        });
        await p.evaluate(() => document.querySelector('.lyrics-line[data-index="20"]').click());
        await p.waitForTimeout(100);
        const lined = await p.evaluate(() => ({ elapsed: document.getElementById('sleeveTimeElapsed').textContent, seeks: window.__calls.filter(c => c.startsWith('seek')),
            lit: Array.from(document.querySelectorAll('.lyrics-line.active')).map(e => e.dataset.index).join() }));
        const first = lined.seeks.length === 2 ? Number(lined.seeks[0].slice(5)) : NaN;
        check('B ...and paused, a thumb\'s tap on the bar or a tap on a lyric line shows where it went at once (the dock and the lock screen too), and lights that line, though the player reports it late',
            // The tap lands at about half the bar (a touch point can be a
            // pixel off): about 100 s of 200
            Math.abs(first - 100) <= 1.5 && lined.seeks[1] === 'seek 40' && !!tapped.told && Math.abs(tapped.told.position - 100) <= 1.5
            && tapped.told.duration === 200 && tapped.matches && tapped.dock !== null && Math.abs(tapped.dock - 0.5) <= 0.01
            && lined.elapsed === '0:40' && lined.lit === '20', { tapped, lined });
        // A lyric line past the song's end (lyrics longer than the song):
        // its last second, as YouTube's player sends a seek past the end to
        // 0:00, and the very end would finish the song
        await p.evaluate(() => { ytPlayer.getDuration = () => 30; window.__calls = []; });
        await p.evaluate(() => document.querySelector('.lyrics-line[data-index="25"]').click());
        await p.waitForTimeout(100);
        const past = await p.evaluate(() => ({ shown: document.getElementById('sleeveTimeElapsed').textContent + ' / ' + document.getElementById('sleeveTimeTotal').textContent,
            seeks: window.__calls.filter(c => c.startsWith('seek')).join() }));
        check("B ...and a lyric line past the song's end goes to its last second, and shows it", past.shown === '0:29 / 0:30' && past.seeks === 'seek 29', past);
        // With a lyric offset (lyrics early or late), a tap on a line lights
        // that line: its time less the offset, added back, can come out a
        // hair short of it (15.51 s with -0.5 s gives 15.509999999999998)
        await p.evaluate(() => { ytPlayer.getDuration = () => 200; window.__calls = []; currentLyrics[7].time = 15.51; currentLyricsOffset = -0.5; });
        await p.evaluate(() => document.querySelector('.lyrics-line[data-index="7"]').click());
        await p.waitForTimeout(100);
        const offset = await p.evaluate(() => ({ seeks: window.__calls.filter(c => c.startsWith('seek')).join(),
            lit: Array.from(document.querySelectorAll('.lyrics-line.active')).map(e => e.dataset.index).join() }));
        await p.evaluate(() => { currentLyricsOffset = 0; });
        check('B ...and with a lyric offset, a tap on a line lights that line', offset.seeks === 'seek 16' && offset.lit === '7', offset);
        check('B errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // C: leaving and rotating
    {
        const { ctx, p } = await open({ width: 844, height: 390 });
        await p.tap('#backToCrate'); await p.waitForTimeout(500);
        const crate = await layout(p);
        check('C back to the crate: the dock is back', crate.dock.d !== 'none' && inside(crate.dock, crate), crate.dock);

        await p.evaluate(() => openPlayerView()); await p.waitForTimeout(300);
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(700);
        const port = await layout(p);
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(700);
        await p.evaluate(() => openPlayerView()); await p.waitForTimeout(300);
        const back = await layout(p);
        check('C portrait in between has no split', port.grid !== 'grid', { grid: port.grid });
        check('C rotated back: the split again, everything on screen', back.grid === 'grid'
            && ['art', 'progress', 'transport'].every(k => inside(back[k], back)) && back.dock.d === 'none', back);
        check('C errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // D: not for portrait phones or the desktop
    {
        const port = await open({ width: 390, height: 844 });
        const s = await layout(port.p);
        check('D portrait phone: no split', s.grid !== 'grid', { grid: s.grid });
        await port.ctx.close();

        // A very small phone on its side (under 600px wide) keeps the portrait layout, tabs and all
        const tiny = await open({ width: 568, height: 320 });
        await tiny.p.evaluate(() => showPlaylistPicker()); await tiny.p.waitForTimeout(500);
        const t = await tiny.p.evaluate(() => { const r = document.getElementById('mTabs').getBoundingClientRect(); return { tabs: r.height > 0 && r.bottom <= innerHeight + 1, home: !!document.documentElement.dataset.mTab, dv2: document.documentElement.classList.contains('dv2') }; });
        check('D a very small phone (568x320) keeps the tabs on its side', t.tabs && t.home && !t.dv2, t);
        await tiny.ctx.close();

        const desk = await open({ width: 1440, height: 900 }, { touch: false });
        const d = await layout(desk.p);
        check('D desktop: no split, no phone transport', d.grid !== 'grid' && (!d.transport || d.transport.d === 'none'), { grid: d.grid, transport: d.transport });
        // The desktop bar: no length to seek in for a live stream, by its keys or Shift+→
        await desk.p.evaluate(() => { window.__calls = []; ytPlayer.getDuration = () => Infinity; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
        await desk.p.keyboard.press('Shift+ArrowRight');
        const hasBar = await desk.p.evaluate(() => { const s = document.getElementById('dvBarSeek'); if (!s) return false; s.focus(); return document.activeElement === s; });
        if (hasBar) await desk.p.keyboard.press('ArrowRight');
        await desk.p.waitForTimeout(300);
        const deskSeeks = await desk.p.evaluate(() => window.__calls.filter(c => c.startsWith('seek')));
        check('D desktop: a live stream (no length to seek in) is sought nowhere by the bar\'s keys or Shift+→', hasBar && deskSeeks.length === 0, { hasBar, deskSeeks });
        check('D errors', port.p.__errs.length === 0 && desk.p.__errs.length === 0, [...port.p.__errs, ...desk.p.__errs]);
        await desk.ctx.close();
    }

    await b.close();
    const passed = results.filter(r => r.ok).length;
    for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info).slice(0, 900)));
    console.log(`${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
