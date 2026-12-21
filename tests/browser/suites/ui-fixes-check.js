// Small UI fixes found by an audit (December 2026):
//  A a cover that fails to load: the record label and the sleeve show the ♪
//    placeholder (not a broken-image icon and the words "Album Cover"), other
//    covers hide their icon, and a later good picture shows again
//  B the phone Now Playing lyrics preview: the expand chip stays out of the
//    text, also for a long wrapped line on a small phone
//  C phone full-screen lyrics: the "0s" offset chip is as tall as the
//    buttons beside it
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

const LONG = 'A much longer lyric line that has to wrap onto a second and even a third line on a small phone';
const LRC = Array.from({ length: 20 }, (_, i) => `[00:${String(i * 3).padStart(2, '0')}.00]${i === 3 ? LONG : 'Lyric line ' + (i + 1)}`).join('\n');

(async () => {
    const b = await L.launch();

    async function open(vp, phone = true) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route(/broken-cover\.invalid|\/broken-cover\.jpg/, r => r.abort());
        await p.route(/lrclib\.net/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([
            { id: 1, trackName: 'Song 1 of Favorites', artistName: 'Artist A', duration: 200, syncedLyrics: LRC, plainLyrics: 'x' }]) }));
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['getPlaylist', 'searchLibrary', 'stats', 'getAll'].includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        await p.evaluate(async () => {
            window.__t = 10;
            const stub = { _s: 1, loadVideoById() {}, cueVideoById() {}, playVideo() {}, pauseVideo() {}, stopVideo() {}, seekTo(t) { window.__t = t; }, setVolume() {}, getVolume() { return 100; },
                mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
                getPlayerState() { return 1; }, getCurrentTime() { return window.__t; }, getDuration() { return 200; }, getVideoData() { return {}; }, destroy() {} };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
            await loadLyricsForSong(songsData[currentSongIndex], 200);
            updateSleeveProgress();
        });
        return { ctx, p };
    }

    // A: broken covers
    {
        const { ctx, p } = await open({ width: 1440, height: 900 }, false);
        await p.evaluate(() => {
            const song = Object.assign({}, songsData[currentSongIndex], { cover: 'https://broken-cover.invalid/a.jpg' });
            updateSongDisplay(song);
        });
        await p.waitForTimeout(800);
        const s = await p.evaluate(() => {
            const label = document.querySelector('.record-label');
            const img = document.getElementById('sleeveArtImg');
            const ph = document.getElementById('sleeveArtPlaceholder');
            return {
                labelImg: !!label.querySelector('img'), labelPh: !!label.querySelector('.record-label-placeholder'),
                labelText: label.textContent.trim(),
                sleeveImg: img.style.display, sleevePh: ph ? ph.style.display : 'missing',
                altCover: document.querySelectorAll('img[alt="Album Cover"]').length,
            };
        });
        check('A a failed cover: the record label shows the ♪, no broken image and no "Album Cover"',
            !s.labelImg && s.labelPh && s.labelText === '♪' && s.altCover === 0, s);
        check('A a failed cover: the sleeve shows its ♪', s.sleeveImg === 'none' && s.sleevePh === '', s);

        const t = await p.evaluate(async () => {
            const img = document.querySelector('img.song-list-cover');
            if (!img) return null;
            const good = img.src;
            img.src = '/broken-cover.jpg';
            await new Promise(r => setTimeout(r, 400));
            const failed = img.style.visibility;
            img.src = good;
            await new Promise(r => setTimeout(r, 600));
            return { failed, after: img.style.visibility, good };
        });
        check('A a failed row cover hides its broken icon, and shows again once a good picture loads',
            t && t.failed === 'hidden' && t.after === '', t);
        check('A errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // B and C: phone lyrics
    for (const vp of [{ width: 375, height: 667 }, { width: 390, height: 844 }]) {
        const tag = `${vp.width}x${vp.height}`;
        const { ctx, p } = await open(vp);
        await p.tap('#mDockInfo'); await p.waitForTimeout(900);
        // The long line is the sung one
        await p.evaluate(() => { window.__t = 10; updateActiveLyric(); });
        await p.waitForTimeout(900);
        const s = await p.evaluate(() => {
            const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
            const chip = document.getElementById('mLyricsExpand');
            const active = document.querySelector('#sleeveLyrics .lyrics-line.active');
            // The text's own box, not the line's padding
            const range = document.createRange();
            if (active) range.selectNodeContents(active);
            const rects = active ? [...range.getClientRects()].map(x => ({ l: x.left, t: x.top, r: x.right, b: x.bottom })) : [];
            return { open: document.body.classList.contains('m-np-open'), chip: r(chip), active: active && active.textContent.slice(0, 20), rects };
        });
        const hit = s.chip && s.chip.w > 0 && s.rects.some(x => x.l < s.chip.r && x.r > s.chip.l && x.t < s.chip.b && x.b > s.chip.t);
        check(`B ${tag}: the lyrics preview's expand chip stays clear of the sung line's text`, s.open && s.chip && s.chip.w > 0 && s.rects.length && !hit, s);

        await p.tap('#mLyricsExpand'); await p.waitForTimeout(700);
        const c = await p.evaluate(() => {
            const h = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); return { h: Math.round(b.height), w: Math.round(b.width), d: getComputedStyle(e).display }; };
            return { full: document.body.classList.contains('m-lyrics-open'), value: h('lyricsOffsetValue'), minus: h('lyricsOffsetMinus') };
        });
        check(`C ${tag}: full-screen lyrics: the "0s" chip is as tall as the − button beside it`,
            c.full && c.value.d !== 'none' && Math.abs(c.value.h - c.minus.h) <= 2, c);
        check(`B/C ${tag}: errors`, p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    await b.close();
    const passed = results.filter(r => r.ok).length;
    for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info).slice(0, 900)));
    console.log(`${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
