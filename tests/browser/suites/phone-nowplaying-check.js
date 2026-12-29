// The phone's Now Playing: its tools row (♥, sleep, Up next, volume).
//   N. The row itself; on short phones the lyrics button stays reachable.
//   V. The volume slider: on demand, stays under a finger or with focus.
//   H. The ♥: in and outside Favorites, for radio songs, during a song
//      change, a failed like, a double tap.
//   T. Toasts show near the top and never cover the close button.
//   S. The sleep timer and its sheet.
//   Q. Up next opens the queue.
//   I. An iPhone has no volume button (its volume can't be set).
//   O. Landscape and the desktop have no tools row.
const L = require('../lib');
const APP = L.APP;
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();
    async function open(acct = 'many', opts = {}) {
        const ctx = await b.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: opts.isMobile !== false, hasTouch: opts.hasTouch !== false, userAgent: opts.ua, storageState: L.state(acct) });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.__posts = [];
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            p.__posts.push(body);
            if (opts.fail && opts.fail.includes(body.action)) return route.abort();
            if (opts.slow && opts.slow.includes(body.action)) await new Promise(r => setTimeout(r, opts.slowMs || 2000));
            if (body.action === 'favorite') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, favorited: true, key: 'k-' + p.__posts.length }) });
            if (['recordPlay', 'switch'].includes(body.action)) return route.fulfill({ contentType: 'application/json', body: '{"success":true}' });
            return route.continue();
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return { ctx, p };
    }
    const vis = (p, sel) => p.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }, sel);
    const look = (p) => p.evaluate(() => ({ layer: history.state && history.state.mLayer, modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id), np: document.body.classList.contains('m-np-open') }));
    const toast = (p) => p.evaluate(() => (document.querySelector('.m-toast') || {}).textContent || null);
    const like = (p) => p.evaluate(() => ({ on: document.getElementById('mNpLike').classList.contains('is-on'), title: document.querySelector('.sleeve-mobile-nowplaying .song-title, #mDock .song-title').textContent }));

    {
        const { ctx, p } = await open('many');
        await p.evaluate(() => { queueAdd(1); queueAdd(2); });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        const ui = { tools: await vis(p, '#mNpTools'), vol: await vis(p, '#mVolume'), n: await p.evaluate(() => [...document.querySelectorAll('#mNpTools button')].filter(b => getComputedStyle(b).display !== 'none').length), badge: await p.evaluate(() => document.getElementById('mNpQueueCount').textContent) };
        check('N1 the tools row shows; the volume slider waits for its button', ui.tools && !ui.vol && ui.n === 4 && ui.badge === '2', ui);
        // volume on demand
        await p.tap('#mNpVolume'); await p.waitForTimeout(300);
        const v1 = { vol: await vis(p, '#mVolume'), exp: await p.evaluate(() => document.getElementById('mNpVolume').getAttribute('aria-expanded')) };
        await p.waitForTimeout(5400);
        const v2 = await vis(p, '#mVolume');
        check('V1 🔊 opens the slider, which tucks away after a few seconds', v1.vol && v1.exp === 'true' && !v2, { v1, v2 });
        // ♥ in Favorites: liked, and it says how to unlike
        const l0 = await p.evaluate(() => ({ on: document.getElementById('mNpLike').classList.contains('is-on'), label: document.getElementById('mNpLike').getAttribute('aria-label'), pressed: document.getElementById('mNpLike').getAttribute('aria-pressed'), locked: document.getElementById('mNpLike').getAttribute('aria-disabled') }));
        await p.tap('#mNpLike', { force: true }); await p.waitForTimeout(400);
        const t0 = await toast(p);
        check('H1 in Favorites the ♥ is filled (pressed, locked) and explains removal', l0.on && l0.label === 'Favorite' && l0.pressed === 'true' && l0.locked === 'true' && t0 && t0.includes('song menu') && !p.__posts.some(x => x.action === 'favorite'), { l0, t0 });
        // toasts drop from the top while Now Playing is open
        const tt = await p.evaluate(() => { const t = document.querySelector('.m-toast'); return t ? t.getBoundingClientRect().top : null; });
        check('T1 toasts sit near the top over Now Playing, below its header', tt !== null && tt >= 72 && tt < 140, tt);
        // sleep timer
        await p.tap('#mNpSleep'); await p.waitForTimeout(450);
        let s = await look(p);
        const off0 = await p.evaluate(() => document.getElementById('mSleepOff').hidden);
        check('S1 sleep opens its sheet (a back step); no "Turn off" while off', s.modals.includes('mSleepSheet') && s.layer === 'modal:sleep' && off0, { s, off0 });
        await p.tap('.m-sleep-opt[data-m-sleep="30"]'); await p.waitForTimeout(700);
        s = await look(p);
        const lbl = await p.evaluate(() => ({ text: document.getElementById('mNpSleepLabel').textContent, on: document.getElementById('mNpSleep').classList.contains('is-on'), deadline: sleepDeadline > Date.now() }));
        check('S2 picking 30 minutes sets the timer and labels the button', !s.modals.length && s.layer === 'np' && lbl.text === '30m' && lbl.on && lbl.deadline, { s, lbl });
        await p.tap('#mNpSleep'); await p.waitForTimeout(450);
        const off1 = await p.evaluate(() => ({ hidden: document.getElementById('mSleepOff').hidden, status: document.getElementById('mSleepStatus').textContent }));
        await p.tap('#mSleepOff'); await p.waitForTimeout(700);
        const lbl2 = await p.evaluate(() => ({ text: document.getElementById('mNpSleepLabel').textContent, on: document.getElementById('mNpSleep').classList.contains('is-on'), deadline: sleepDeadline }));
        check('S3 "Turn off" shows while it runs and switches it off', !off1.hidden && off1.status.includes('30 min') && lbl2.text === '' && !lbl2.on && lbl2.deadline === 0, { off1, lbl2 });
        await p.tap('#mNpSleep'); await p.waitForTimeout(450);
        await p.tap('.m-sleep-opt[data-m-sleep="end"]'); await p.waitForTimeout(600);
        const endL = await p.evaluate(() => document.getElementById('mNpSleepLabel').textContent);
        check('S4 End of this song labels "End"', endL === 'End', endL);
        await p.evaluate(() => setSleepTimer(0));
        // up next
        await p.tap('#mNpQueue'); await p.waitForTimeout(500);
        s = await look(p);
        check('Q1 Up next opens the queue', s.modals.includes('queueModal') && s.layer === 'modal:queue', s);
        await p.evaluate(() => history.back()); await p.waitForTimeout(500);
        await p.evaluate(() => clearQueue());
        check('N errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // short phone: the expand-lyrics button stays reachable
    for (const vp of [{ width: 360, height: 640 }, { width: 375, height: 667 }]) {
        const { ctx, p } = await open('many', { viewport: vp });
        await p.tap('#mDockInfo'); await p.waitForTimeout(900);
        const r = await p.evaluate(() => { const b = document.getElementById('mLyricsExpand').getBoundingClientRect(); const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); const disc = document.querySelector('.record-player').getBoundingClientRect(); const head = document.getElementById('mNpHeader').getBoundingClientRect(); return { hit: !!el && (el.id === 'mLyricsExpand' || !!el.closest('#mLyricsExpand')), discTop: disc.top, headBottom: head.bottom }; });
        check(`N2 ${vp.width}x${vp.height}: the lyrics expand button is visible; the record clears the header`, r.hit && r.discTop >= r.headBottom - 2, r);
        await ctx.close();
    }
    // volume: stays under a finger / focus, second tap closes, reopen is clean
    {
        const { ctx, p } = await open('many');
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        const vb = await (await p.$('#mNpVolume')).boundingBox();
        await p.tap('#mNpVolume'); await p.waitForTimeout(300);
        const vb2 = await (await p.$('#mNpVolume')).boundingBox();
        const vol0 = await p.evaluate(() => currentVolume);
        await p.touchscreen.tap(vb.x + vb.width / 2, vb.y + vb.height / 2); await p.waitForTimeout(300);
        const r1 = await p.evaluate(() => ({ open: document.body.classList.contains('m-vol-open'), vol: currentVolume }));
        check('V2 🔊 stays put; a second tap there closes the slider, volume untouched', Math.abs(vb2.y - vb.y) < 2 && !r1.open && r1.vol === vol0, { vb, vb2, r1, vol0 });
        await p.tap('#mNpVolume'); await p.waitForTimeout(300);
        await p.focus('#mVolumeRange'); await p.waitForTimeout(5600);
        const r2 = await p.evaluate(() => ({ open: document.body.classList.contains('m-vol-open'), focus: document.activeElement.id }));
        check('V3 the slider stays while it has focus', r2.open && r2.focus === 'mVolumeRange', r2);
        await p.evaluate(() => document.activeElement.blur());
        await p.evaluate(() => history.back()); await p.waitForTimeout(600);
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        const r3 = await p.evaluate(() => ({ open: document.body.classList.contains('m-vol-open'), exp: document.getElementById('mNpVolume').getAttribute('aria-expanded') }));
        check('V4 reopening Now Playing starts with the slider closed', !r3.open && r3.exp === 'false', r3);
        // toast doesn't block the chevron
        await p.evaluate(() => mToast('A message to read here'));
        const hit = await p.evaluate(() => { const r = document.getElementById('mNpCollapse').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el && (el.id === 'mNpCollapse' || !!el.closest('#mNpCollapse')); });
        check('T2 a toast never covers Now Playing\'s close chevron', hit, hit);
        check('V errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // ♥ outside Favorites: likes, and a failure says so
    {
        const { ctx, p } = await open('many');
        await p.evaluate(() => { activePlaylistId = 'pl-1'; favoriteKeys.delete(songPlayKey(songsData[currentSongIndex])); });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        await p.evaluate(() => setNowPlayingText(songsData[currentSongIndex].title, songsData[currentSongIndex].artist, ''));
        const before = await p.evaluate(() => document.getElementById('mNpLike').classList.contains('is-on'));
        await p.tap('#mNpLike'); await p.waitForTimeout(700);
        const after = await p.evaluate(() => document.getElementById('mNpLike').classList.contains('is-on'));
        const t = await toast(p);
        check('H2 outside Favorites the ♥ likes the song', !before && after && t === 'Added to Favorites' && p.__posts.filter(x => x.action === 'favorite').length === 1, { before, after, t });
        await p.evaluate(() => { activePlaylistId = 'favorites'; });
        await ctx.close();
    }
    {
        const { ctx, p } = await open('many', { fail: ['favorite'] });
        await p.evaluate(() => { currentRadioSong = Object.assign({}, recentSongs[0], { youtube_id: 'radioXYZ1234' }); });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        await p.evaluate(() => setNowPlayingText('x', 'y', ''));
        const before = await p.evaluate(() => document.getElementById('mNpLike').classList.contains('is-on'));
        await p.tap('#mNpLike'); await p.waitForTimeout(700);
        const after = await p.evaluate(() => document.getElementById('mNpLike').classList.contains('is-on'));
        const t = await toast(p);
        const sent = p.__posts.filter(x => x.action === 'favorite').map(x => x.song && x.song.youtube_id);
        check('H3 a radio song can be liked; a failed save rolls back and says so', !before && !after && t && t.startsWith('Couldn') && sent[0] === 'radioXYZ1234', { before, after, t, sent });
        await p.evaluate(() => { currentRadioSong = null; });
        await ctx.close();
    }
    // ♥ follows the song on screen, also mid-switch
    {
        const { ctx, p } = await open('many', { slow: ['switch'], slowMs: 2000 });
        await p.evaluate(() => {
            activePlaylistId = 'pl-1';
            currentSongIndex = 0;
            shuffleMode = 'off'; shuffleQueue = []; loopMode = 'playlist';
            favoriteKeys.add(songPlayKey(songsData[0]));
            favoriteKeys.delete(songPlayKey(songsData[1]));
        });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        await p.evaluate(() => { window.YT = window.YT || { PlayerState: { PLAYING: 1 } }; window.ytPlayer = window.ytPlayerReal = { loadVideoById() {}, cueVideoById() {}, playVideo() {}, pauseVideo() {}, seekTo() {}, setVolume() {}, getPlayerState() { return 1; }, getCurrentTime() { return 0; }, getDuration() { return 200; } }; ytPlayerReady = true; });
        await p.evaluate(() => switchSong(0).catch(() => {})); await p.waitForTimeout(300);
        await p.evaluate(() => { songsData[0] && updateSongDisplay(songsData[0]); });
        await p.waitForTimeout(2300);
        const a = await like(p);
        await p.tap('#mNextBtn'); await p.waitForTimeout(400);  // the switch save is still in flight
        const mid = await like(p);
        await p.tap('#mNpLike'); await p.waitForTimeout(500);
        const posted = p.__posts.filter(x => x.action === 'favorite').map(x => x.song.title);
        check('H4 during and after a track change the ♥ follows the song shown', a.on && !mid.on && mid.title.includes('2') && posted[0] === mid.title, { a, mid, posted });
        await p.waitForTimeout(2200);
        await p.evaluate(() => { activePlaylistId = 'favorites'; });
        await ctx.close();
    }
    // Favorites: a listed song played as a one-off stays locked; double taps send one request
    {
        const { ctx, p } = await open('many');
        await p.evaluate(() => { currentRadioSong = Object.assign({}, songsData[2]); });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        await p.evaluate(() => setNowPlayingText(currentRadioSong.title, currentRadioSong.artist, ''));
        await p.tap('#mNpLike', { force: true }); await p.waitForTimeout(400);
        const f = await p.evaluate(() => ({ locked: document.getElementById('mNpLike').getAttribute('aria-disabled'), n: songsData.length }));
        check('H5 in Favorites a listed song played as a one-off can\'t be unliked from ♥', f.locked === 'true' && !p.__posts.some(x => x.action === 'favorite'), f);
        // a radio pick that's not in Favorites: liking it adds it to the list too
        const n0 = await p.evaluate(() => songsData.length);
        await p.evaluate(() => { currentRadioSong = { title: 'Radio pick', artist: 'Someone', youtube_id: 'radioABC1234', cover: '' }; setNowPlayingText('Radio pick', 'Someone', ''); });
        await p.tap('#mNpLike', { force: true }); await p.tap('#mNpLike', { force: true }); await p.waitForTimeout(700);
        const r = await p.evaluate(() => ({ n: songsData.length, last: songsData[songsData.length - 1].title }));
        const favs = p.__posts.filter(x => x.action === 'favorite').length;
        check('H6 liking a radio pick in Favorites lists it; a double tap sends one request', r.n === n0 + 1 && r.last === 'Radio pick' && favs === 1, { r, n0, favs });
        await p.evaluate(() => { currentRadioSong = null; });
        await ctx.close();
    }
    // sleep sheet follows the timer while open
    {
        const { ctx, p } = await open('many');
        await p.evaluate(() => setSleepTimer(30));
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        await p.tap('#mNpSleep'); await p.waitForTimeout(400);
        const a = await p.evaluate(() => ({ off: document.getElementById('mSleepOff').hidden, st: document.getElementById('mSleepStatus').textContent }));
        await p.evaluate(() => clearSleepTimer());
        await p.waitForTimeout(200);
        const bb = await p.evaluate(() => ({ off: document.getElementById('mSleepOff').hidden, st: document.getElementById('mSleepStatus').textContent }));
        check('S5 the open sleep sheet follows the timer', !a.off && a.st.includes('30') && bb.off && !bb.st.includes('min'), { a, bb });
        await ctx.close();
    }
    // iPhone: no volume button; landscape/desktop: no tools row
    {
        const { ctx, p } = await open('many', { ua: IOS });
        await p.tap('#mDockInfo'); await p.waitForTimeout(800);
        const r = { vol: await vis(p, '#mNpVolume'), tools: await vis(p, '#mNpTools') };
        check('I1 iPhone: the row shows without 🔊', r.tools && !r.vol, r);
        await ctx.close();
    }
    {
        const { ctx, p } = await open('many', { viewport: { width: 844, height: 390 } });
        await p.evaluate(() => openPlayerView()); await p.waitForTimeout(500);
        const r = { tools: await vis(p, '#mNpTools') };
        check('O1 landscape: no tools row', !r.tools, r);
        await ctx.close();
    }
    {
        const { ctx, p } = await open('many', { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
        await p.evaluate(() => openPlayerView()); await p.waitForTimeout(500);
        // Desktop step 3: the crate's console rail (with the sleep coaster)
        // is gone; the player bar's sleep button (desktop step 2) replaces it.
        // This used to check the coaster was still shown.
        const r = { tools: await vis(p, '#mNpTools'), sleepCoaster: await vis(p, '#sleepBtn'), barSleep: await vis(p, '#dvBarSleep') };
        check('O2 desktop: no tools row; sleep is on the player bar (the rail coaster is gone)', !r.tools && !r.sleepCoaster && r.barSleep, r);
        await ctx.close();
    }

    await b.close();
    const failed = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
