// Lyrics: which LRCLIB entry is shown, and when its lines light up. LRCLIB
// is faked (fixtures below), the player is a stub whose time and duration
// the checks set.
//  A the right language: before the duration is known the pick may guess;
//    once it is known the entries of the played version decide (romaji vs
//    Japanese), and an entry labelled as a translation never wins
//  B "Other lyrics": shown only with more than one version, steps through
//    them, is remembered per song across reloads, and back to the first
//    forgets the choice; on the phone it shows in full-screen lyrics only
//  C another artist's song with the same name: no lyrics rather than wrong
//    ones; a failed request is tried again next time, not cached as none
//  D timing: [offset:] is applied, a line with two timestamps lights at both,
//    and an empty timestamp (an instrumental break) leaves nothing lit
//  E the phone Now Playing's preview: the expand chip stays out of the text,
//    also for a long wrapped line on a small phone
//  F the phone's full-screen lyrics: the "0s" offset chip is as tall as the
//    buttons beside it
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

const JA = '[00:01.00]夢ならばどれほどよかったでしょう\n[00:05.00]未だにあなたのことを夢にみる';
const ROMAJI = '[00:01.00]Yume naraba dore hodo yokatta deshou\n[00:05.00]Imada ni anata no koto wo yume ni miru';
const entry = (id, trackName, artistName, albumName, duration, syncedLyrics) =>
    ({ id, trackName, artistName, albumName, duration, instrumental: false, plainLyrics: syncedLyrics.replace(/\[[^\]]*\]/g, ''), syncedLyrics });

// Lines 3 s apart, one of them long
const LONG = 'A much longer lyric line that has to wrap onto a second and even a third line on a small phone';
const LONG_LINE = Array.from({ length: 20 }, (_, i) => `[00:${String(i * 3).padStart(2, '0')}.00]${i === 3 ? LONG : 'Lyric line ' + (i + 1)}`).join('\n');

const FIXTURES = {
    'Lemon': [
        // Romaji first and as many as the Japanese ones, but only one has
        // the played version's length (256s)
        entry(11, 'Lemon', 'Kenshi Yonezu', 'Lemon', 256, ROMAJI),
        entry(12, 'Lemon', 'Kenshi Yonezu', 'Lemon', 110, ROMAJI),
        entry(13, 'Lemon', 'Kenshi Yonezu', 'Lemon', 80, ROMAJI),
        entry(14, 'Lemon', 'Kenshi Yonezu', 'STRAY SHEEP', 256, JA),
        entry(15, 'Lemon', 'Kenshi Yonezu', 'Lemon - Single', 256, JA),
    ],
    'Halo': [
        entry(21, 'Halo (Traducción al Español)', 'Beyoncé', 'I Am... Sasha Fierce', 261, '[00:01.00]Recuerdo esas paredes que construí\n[00:05.00]Nena, se están derrumbando'),
        entry(22, 'Halo', 'Beyoncé', 'I Am... Sasha Fierce', 261, '[00:01.00]Remember those walls I built\n[00:05.00]Well, baby, they\'re tumbling down'),
    ],
    'Same Name': [
        entry(31, 'Same Name', 'Somebody Else', 'Other', 200, '[00:01.00]Not this song at all'),
    ],
    'Flaky': [
        entry(51, 'Flaky', 'Tester', 'Test', 100, '[00:01.00]Second time lucky'),
    ],
    'Breaks': [
        entry(41, 'Breaks', 'Tester', 'Test', 120,
            '[ar:Tester]\n[offset:+500]\n[00:10.00][01:00.00]Chorus line\n[00:20.00]Verse line\n[00:30.00]\n[00:40.00]After the break'),
    ],
    // The song on screen when the page opens
    'Song 1 of Favorites': [
        entry(61, 'Song 1 of Favorites', 'Artist A', 'Test', 200, LONG_LINE),
    ],
};

(async () => {
    const b = await L.launch();

    async function open(opts = {}) {
        const phone = !!opts.phone;
        const ctx = await b.newContext({
            viewport: opts.viewport || (phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }),
            isMobile: phone, hasTouch: phone, storageState: L.state('mid'),
        });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.__lrclib = 0;
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route(/lrclib\.net\/api\/search/, (route) => {
            p.__lrclib++;
            const u = new URL(route.request().url());
            const q = u.searchParams.get('track_name') || u.searchParams.get('q') || '';
            // 'Flaky' fails once with a server error, then answers
            if (q.includes('Flaky') && !p.__flakyDone) { p.__flakyDone = true; return route.fulfill({ status: 503, body: 'busy' }); }
            const key = Object.keys(FIXTURES).find(k => q.includes(k));
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(key ? FIXTURES[key] : []) });
        });
        // Writes to the server aren't wanted here; reads go through
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['getPlaylist', 'searchLibrary', 'stats', 'getAll'].includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        // A clean slate on the first load only, so a reload keeps the choices
        await p.addInitScript(() => {
            try {
                if (sessionStorage.getItem('lyricsCheckStarted')) return;
                sessionStorage.setItem('lyricsCheckStarted', '1');
                localStorage.removeItem('lyricsChoices');
                localStorage.setItem('lyricsEnabled', '1');
            } catch (e) {}
        });
        await p.goto(APP); await p.waitForTimeout(1000);
        await stubPlayer(p);
        return { ctx, p };
    }

    async function stubPlayer(p) {
        await p.evaluate(() => {
            window.__t = 0; window.__d = 0;
            const stub = { _s: 5, loadVideoById() {}, cueVideoById() {}, playVideo() {}, pauseVideo() {}, stopVideo() {}, seekTo(t) { window.__t = t; }, setVolume() {}, getVolume() { return 100; },
                mute() {}, unMute() {}, isMuted() { return false; }, setPlaybackRate() {},
                getPlayerState() { return this._s; }, getCurrentTime() { return window.__t; }, getDuration() { return window.__d; }, getVideoData() { return {}; }, destroy() {} };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
        });
    }

    // Show a song's lyrics as a song change does (duration not known yet)
    const load = (p, title, artist) => p.evaluate(async ({ title, artist }) => {
        currentRadioSong = { title, artist, youtube_id: 'x' };
        window.__d = 0;
        await loadLyricsForSong(currentRadioSong);
    }, { title, artist });
    // Playback starts: the real duration becomes known
    const play = (p, duration) => p.evaluate(async (duration) => {
        window.__d = duration;
        maybeRefineLyricsWithDuration();
        await new Promise(r => setTimeout(r, 300));
    }, duration);
    const shown = (p) => p.evaluate(() => {
        const lines = [...document.querySelectorAll('#sleeveLyrics .lyrics-line')].map(d => d.textContent);
        const ph = document.querySelector('#sleeveLyrics .lyrics-placeholder');
        const controls = document.getElementById('lyricsControls');
        return {
            first: lines[0] || null, n: lines.length, placeholder: ph ? ph.textContent : null,
            versions: controls.classList.contains('has-versions'),
            label: document.getElementById('lyricsVersionBtn').getAttribute('aria-label'),
            choices: JSON.parse(localStorage.getItem('lyricsChoices') || '{}'),
        };
    });
    const at = (p, t) => p.evaluate((t) => {
        window.__t = t;
        updateActiveLyric();
        const a = document.querySelector('#sleeveLyrics .lyrics-line.active');
        return a ? a.textContent : null;
    }, t);

    // A: the right language
    {
        const { ctx, p } = await open();
        await load(p, 'Lemon', 'Kenshi Yonezu');
        const before = await shown(p);
        await play(p, 256);
        const after = await shown(p);
        check('A once the 256s version plays, its entries decide: Japanese, not romaji', after.first === '夢ならばどれほどよかったでしょう', { before, after });
        check('A the duration pick needed no second LRCLIB request', p.__lrclib === 1, { requests: p.__lrclib });

        await load(p, 'Halo', 'Beyoncé');
        await play(p, 261);
        const halo = await shown(p);
        check('A an entry labelled as a translation loses to the original, though listed first', halo.first === 'Remember those walls I built', halo);
        check('A errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // B: "Other lyrics"
    {
        const { ctx, p } = await open();
        await load(p, 'Lemon', 'Kenshi Yonezu');
        await play(p, 256);
        const s0 = await shown(p);
        check('B the button shows with two versions, naming the other one', s0.versions && /Latin/.test(s0.label || ''), s0);
        await p.evaluate(() => document.getElementById('lyricsVersionBtn').click()); await p.waitForTimeout(300);
        const s1 = await shown(p);
        check('B a click shows the romaji and remembers it for the song', s1.first === 'Yume naraba dore hodo yokatta deshou'
            && s1.choices['Kenshi Yonezu|||Lemon'] === 11, s1);
        const again = { ctx, p };
        await p.reload(); await p.waitForTimeout(1000);
        await stubPlayer(p);
        await load(again.p, 'Lemon', 'Kenshi Yonezu');
        await play(again.p, 256);
        const s2 = await shown(again.p);
        check('B after a reload the song keeps the chosen version', s2.first === 'Yume naraba dore hodo yokatta deshou', s2);
        await again.p.evaluate(() => document.getElementById('lyricsVersionBtn').click()); await again.p.waitForTimeout(300);
        const s3 = await shown(again.p);
        check('B back to the first version forgets the choice', s3.first === '夢ならばどれほどよかったでしょう' && !('Kenshi Yonezu|||Lemon' in s3.choices), s3);

        await load(again.p, 'Breaks', 'Tester');
        const one = await shown(again.p);
        check('B one version only: no button', !one.versions, one);
        check('B errors', again.p.__errs.length === 0, again.p.__errs);
        await again.ctx.close();
    }
    {
        const { ctx, p } = await open({ phone: true });
        await load(p, 'Lemon', 'Kenshi Yonezu');
        await play(p, 256);
        const disp = await p.evaluate(() => {
            const btn = document.getElementById('lyricsVersionBtn');
            const closed = getComputedStyle(btn).display;
            document.body.classList.add('m-lyrics-open');
            const open = getComputedStyle(btn).display;
            document.body.classList.remove('m-lyrics-open');
            return { closed, open };
        });
        check('B phone: the button only in full-screen lyrics', disp.closed === 'none' && disp.open === 'flex', disp);
        check('B phone errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // C and D
    {
        const { ctx, p } = await open();
        await load(p, 'Same Name', 'The Right Artist');
        const c = await shown(p);
        check('C another artist\'s song of the same name: no lyrics', c.n === 0 && c.placeholder === 'No lyrics available', c);

        await load(p, 'Flaky', 'Tester');
        const failed = await shown(p);
        await load(p, 'Flaky', 'Tester');
        const retried = await shown(p);
        check('C a failed LRCLIB request isn\'t remembered as "no lyrics": the next try shows them', failed.n === 0 && retried.first === 'Second time lucky', { failed, retried });

        await load(p, 'Breaks', 'Tester');
        await play(p, 120);
        const t = {
            before: await at(p, 9.0),
            chorus: await at(p, 9.6),     // 10.0 - 0.5 offset
            verse: await at(p, 19.6),
            inBreak: await at(p, 35),     // the empty stamp at 30.0 (29.5)
            after: await at(p, 39.6),
            chorus2: await at(p, 59.6),   // the chorus line's second timestamp
        };
        check('D the [offset:+500] tag shows each line half a second sooner', t.before === null && t.chorus === 'Chorus line' && t.verse === 'Verse line', t);
        check('D an instrumental break leaves nothing lit', t.inBreak === null && t.after === 'After the break', t);
        check('D a line with two timestamps lights at the second one too', t.chorus2 === 'Chorus line', t);
        check('D errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // E and F: how the phone shows them
    for (const vp of [{ width: 375, height: 667 }, { width: 390, height: 844 }]) {
        const tag = `${vp.width}x${vp.height}`;
        const { ctx, p } = await open({ phone: true, viewport: vp });
        // The song on screen, playing, with a long line among its lyrics
        await p.evaluate(async () => {
            window.__t = 10; window.__d = 200; ytPlayer._s = 1;
            await loadLyricsForSong(songsData[currentSongIndex], 200);
            updateSleeveProgress();
        });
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
        check(`E ${tag}: the lyrics preview's expand chip stays clear of the sung line's text`, s.open && s.chip && s.chip.w > 0 && s.rects.length && !hit, s);

        await p.tap('#mLyricsExpand'); await p.waitForTimeout(700);
        const c = await p.evaluate(() => {
            const h = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); return { h: Math.round(b.height), w: Math.round(b.width), d: getComputedStyle(e).display }; };
            return { full: document.body.classList.contains('m-lyrics-open'), value: h('lyricsOffsetValue'), minus: h('lyricsOffsetMinus') };
        });
        check(`F ${tag}: full-screen lyrics: the "0s" chip is as tall as the − button beside it`,
            c.full && c.value.d !== 'none' && Math.abs(c.value.h - c.minus.h) <= 2, c);
        check(`E/F ${tag}: errors`, p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    await b.close();
    const passed = results.filter(r => r.ok).length;
    for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info).slice(0, 900)));
    console.log(`${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
