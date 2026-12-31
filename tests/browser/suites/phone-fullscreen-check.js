// Full screen and Install on the phone's You page (in a browser tab only).
//   F. The rows Full screen and Install: in, out, history inside full
//      screen, the how-to sheet, the browser's own prompt, an iPhone.
//   S. The switches: "Button on Home".
//   A. "Open in full screen": the first tap after opening the app, or coming
//      back to it, goes full screen.
//   R. What counts as that first tap; nothing at the desktop's width.
//   O. Switching it off.
//   K. The switches by keyboard.
//   I. The installed app has none of it.
//   P. A small phone's header fits the button.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();
    async function open(opts = {}) {
        const ctx = await b.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: opts.ua, storageState: L.state(opts.acct || 'demo') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (body.action === 'stats') return route.fulfill({ contentType: 'application/json', body: '{"success":true,"stats":{"totalPlays":0,"distinctSongs":0,"distinctArtists":0,"topSongs":[],"topArtists":[]}}' });
            return route.continue();
        });
        if (opts.prefs) {
            await p.addInitScript((prefs) => { try { if (sessionStorage.getItem('__prefsSet')) return; sessionStorage.setItem('__prefsSet', '1'); Object.entries(prefs).forEach(([k, v]) => { if (v) localStorage.setItem(k, '1'); else localStorage.removeItem(k); }); } catch (e) {} }, opts.prefs);
        }
        if (opts.standalone) {
            // Chrome can't emulate display-mode: answer the two queries as an installed app would
            await p.addInitScript(() => {
                const real = window.matchMedia.bind(window);
                window.matchMedia = (q) => {
                    if (/display-mode:\s*(browser|standalone)/.test(q)) {
                        const m = /standalone/.test(q);
                        return { matches: m, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
                    }
                    return real(q);
                };
            });
        }
        await p.goto(APP); await p.waitForTimeout(1300);
        return { ctx, p };
    }
    const look = (p) => p.evaluate(() => {
        const vis = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && el.getClientRects().length > 0; };
        return {
            layer: history.state && history.state.mLayer || null,
            depth: history.state && history.state.mDepth || 0,
            fs: document.fullscreenElement === document.documentElement,
            mfs: document.documentElement.classList.contains('m-fs'),
            you: document.documentElement.classList.contains('m-you'),
            group: !document.getElementById('mYouDevice').hidden,
            fsRow: !document.getElementById('mYouFullscreen').hidden,
            fsLabel: document.querySelector('#mYouFullscreen b').textContent,
            installRow: !document.getElementById('mYouInstall').hidden,
            auto: vis('mYouFsAuto'), autoOn: document.getElementById('mYouFsAuto').getAttribute('aria-checked'),
            btnRow: vis('mYouFsButton'), btnOn: document.getElementById('mYouFsButton').getAttribute('aria-checked'),
            homeBtn: vis('mFsBtn'), homeLabel: document.getElementById('mFsBtn').getAttribute('aria-label'),
            ls: { auto: localStorage.getItem('mFullscreenAuto'), btn: localStorage.getItem('mFullscreenButton') },
            modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id),
            active: document.activeElement && document.activeElement.id,
        };
    });
    const toYouBottom = async (p) => {
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
    };
    const bounce = (p) => p.evaluate(() => {
        // The page goes away (app switch) and comes back
        const set = (v) => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
        set('hidden'); document.dispatchEvent(new Event('visibilitychange'));
        set('visible'); document.dispatchEvent(new Event('visibilitychange'));
    });

    // The rows Full screen and Install
    {
        const { ctx, p } = await open();
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        let s = await look(p);
        const rowsVis = await p.evaluate(() => ['mYouFullscreen', 'mYouInstall'].map(id => getComputedStyle(document.getElementById(id)).display));
        check('F1 in a browser tab the You page offers Full screen and Install', s.group && s.fsRow && s.installRow && rowsVis.every(d => d !== 'none') && s.fsLabel === 'Full screen', { s, rowsVis });
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
        await p.tap('#mYouFullscreen'); await p.waitForTimeout(900);
        s = await look(p);
        check('F2 Full screen takes the whole document and lands on Home', s.fs && s.mfs && s.depth === 0 && !s.you, s);
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        s = await look(p);
        check('F3 the row now reads Exit full screen', s.fsLabel === 'Exit full screen' && s.fs, s);
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
        await p.tap('#mYouFullscreen'); await p.waitForTimeout(900);
        s = await look(p);
        check('F4 Exit full screen leaves it (the page stays open)', !s.fs && !s.mfs && s.fsLabel === 'Full screen' && s.you && s.layer === 'you', s);
        // layers still in step inside full screen: open/close Now Playing and a playlist
        await p.tap('#mYouFullscreen'); await p.waitForTimeout(900);
        await p.evaluate(() => window.mOpenNowPlaying()); await p.waitForTimeout(800);
        s = await look(p);
        const npOk = s.layer === 'np' && s.fs;
        await p.evaluate(() => history.back()); await p.waitForTimeout(800);
        s = await look(p);
        check('F5 history layers still work inside full screen (and do not end it)', npOk && s.depth === 0 && s.fs, s);
        await p.evaluate(() => document.exitFullscreen()); await p.waitForTimeout(400);
        // install without a browser prompt: the how-to sheet
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
        await p.tap('#mYouInstall'); await p.waitForTimeout(600);
        s = await look(p);
        const steps = await p.evaluate(() => ({ android: !document.getElementById('mInstallSteps').hidden, ios: !document.getElementById('mInstallStepsIos').hidden }));
        check('F6 Install with no browser prompt shows how (a back step over the page)', s.modals.includes('mInstallSheet') && s.layer === 'modal:installHelp' && s.depth === 2 && steps.android && !steps.ios, { s, steps });
        await p.tap('#mInstallSheet .add-song-modal-close'); await p.waitForTimeout(700);
        s = await look(p);
        check('F6 closing it returns to the page, focus on the Install row', s.layer === 'you' && s.modals.length === 0 && s.active === 'mYouInstall', s);
        // install with a browser prompt
        await p.evaluate(() => {
            const e = new Event('beforeinstallprompt', { cancelable: true });
            e.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; return Promise.resolve(); };
            e.userChoice = Promise.resolve({ outcome: 'accepted' });
            window.dispatchEvent(e);
        });
        await p.tap('#mYouInstall'); await p.waitForTimeout(600);
        const pr = await p.evaluate(() => ({ prompted: window.__prompted || 0, toast: (document.querySelector('.m-toast') || {}).textContent || '', modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id) }));
        check('F7 with the browser prompt, Install uses it', pr.prompted === 1 && /Installing/.test(pr.toast) && pr.modals.length === 0, pr);
        await p.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); await p.waitForTimeout(300);
        const inst = await p.evaluate(() => ({ row: !document.getElementById('mYouInstall').hidden, toast: (document.querySelector('.m-toast') || {}).textContent || '' }));
        check('F7b once installed, the Install row goes', !inst.row && /Installed/.test(inst.toast), inst);
        check('F errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // The installed app: neither row
    {
        const { ctx, p } = await open({ standalone: true });
        const mq = await p.evaluate(() => matchMedia('(display-mode: standalone)').matches);
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        const s = await look(p);
        check('F8 the installed app shows neither row', mq && !s.group && !s.fsRow && !s.installRow, { mq, s });
        await ctx.close();
    }
    // An iPhone: Safari's steps, and no Full screen row
    {
        const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
        const { ctx, p } = await open({ ua });
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
        await p.tap('#mYouInstall'); await p.waitForTimeout(600);
        const steps = await p.evaluate(() => ({ android: !document.getElementById('mInstallSteps').hidden, ios: !document.getElementById('mInstallStepsIos').hidden }));
        const fsRowShown = await p.evaluate(() => !document.getElementById('mYouFullscreen').hidden);
        check('F9 on an iPhone the steps are Safari\'s, and no Full screen row', !steps.android && steps.ios && !fsRowShown, { steps, fsRowShown });
        await ctx.close();
    }
    // The switches and the Home button
    {
        const { ctx, p } = await open({ prefs: { mFullscreenAuto: false, mFullscreenButton: false } });
        let s = await look(p);
        check('S1 Home has no full-screen button by default', !s.homeBtn, s);
        await toYouBottom(p);
        s = await look(p);
        const order = await p.evaluate(() => ['mYouFullscreen', 'mYouFsAuto', 'mYouFsButton', 'mYouInstall'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)));
        check('S2 two switches, off, under Full screen and above Install', s.auto && s.btnRow && s.autoOn === 'false' && s.btnOn === 'false' && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], { s, order });
        await p.tap('#mYouFsButton'); await p.waitForTimeout(400);
        s = await look(p);
        check('S3 Button on Home switches on, is kept, and does not go full screen by itself', s.btnOn === 'true' && s.ls.btn === '1' && !s.fs && s.you, s);
        await p.goBack(); await p.waitForTimeout(700);
        s = await look(p);
        const geo = await p.evaluate(() => {
            const r = (id) => document.getElementById(id).getBoundingClientRect();
            const head = document.getElementById('mHomeHead');
            return { title: r('mGreeting').right, btnL: r('mFsBtn').left, btnR: r('mFsBtn').right, avL: r('mAvatarBtn').left, w: r('mFsBtn').width, h: r('mFsBtn').height, over: head.scrollWidth - head.clientWidth };
        });
        check('S4 the Home button sits next to the avatar, 44px, no overflow', s.homeBtn && geo.btnR <= geo.avL + 1 && geo.btnL >= geo.title && geo.w >= 44 && geo.h >= 44 && geo.over <= 0, { s, geo });
        await p.tap('#mFsBtn'); await p.waitForTimeout(700);
        s = await look(p);
        const icons = await p.evaluate(() => [...document.querySelectorAll('#mFsBtn svg')].map(x => getComputedStyle(x).display));
        check('S5 the Home button goes full screen and turns into Exit', s.fs && s.homeLabel === 'Exit full screen' && icons[0] === 'none' && icons[1] !== 'none' && s.layer === null, { s, icons });
        await p.tap('#mFsBtn'); await p.waitForTimeout(700);
        s = await look(p);
        check('S6 ...and back out', !s.fs && s.homeLabel === 'Full screen', s);
        check('S7 no page errors (button)', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // Open in full screen
    {
        const { ctx, p } = await open({ prefs: { mFullscreenAuto: false, mFullscreenButton: false } });
        await toYouBottom(p);
        await p.tap('#mYouFsAuto'); await p.waitForTimeout(800);
        let s = await look(p);
        const toast = await p.evaluate(() => [...document.querySelectorAll('.m-toast, #mToast, [class*="toast"]')].map(t => t.textContent.trim()).filter(Boolean).join(' | '));
        check('A1 turning it on arms it (no full screen over You) and says so', s.autoOn === 'true' && s.ls.auto === '1' && !s.fs && s.you && /next tap/.test(toast), { s, toast });
        await p.tap('#mYouBack'); await p.waitForTimeout(800);
        s = await look(p);
        check('A1b the next tap (You\'s back arrow) lands on Home in full screen', s.fs && !s.you && s.layer === null, s);
        await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(500);
        await p.tap('#mGreeting'); await p.waitForTimeout(600);
        s = await look(p);
        check('A2 after leaving full screen, taps leave it left (until the app comes back)', !s.fs, s);
        await bounce(p);
        await p.tap('#mGreeting'); await p.waitForTimeout(700);
        s = await look(p);
        check('A3 back from another app, the first tap goes full screen again', s.fs, s);
        await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(500);
        // Reload: armed again; the first tap both opens a playlist and goes full screen
        await p.reload(); await p.waitForTimeout(1300);
        s = await look(p);
        check('A4 nothing happens before a tap', !s.fs, s);
        const tile = await p.$('.m-rp-tile');
        if (tile) {
            await tile.tap(); await p.waitForTimeout(1200);
            s = await look(p);
            check('A5 the first tap does its own job and goes full screen', s.fs && s.layer === 'playlist', s);
        } else {
            await p.tap('#mGreeting'); await p.waitForTimeout(700);
            s = await look(p);
            check('A5 the first tap goes full screen', s.fs, s);
        }
        check('A6 no page errors (auto)', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // Entering with the Home button spends the arming too
    {
        const { ctx, p } = await open({ prefs: { mFullscreenAuto: true, mFullscreenButton: true } });
        await p.tap('#mFsBtn'); await p.waitForTimeout(700);
        let s = await look(p);
        const inBtn = s.fs;
        await p.tap('#mFsBtn'); await p.waitForTimeout(700);
        s = await look(p);
        const outBtn = !s.fs;
        await p.tap('#mGreeting'); await p.waitForTimeout(700);
        s = await look(p);
        check('R1 Home button in, Exit, then a tap: stays out', inBtn && outBtn && !s.fs, { inBtn, outBtn, s });
        await ctx.close();
    }
    // A control that stops the click still counts as the first tap
    {
        const { ctx, p } = await open({ acct: 'many', prefs: { mFullscreenAuto: true, mFullscreenButton: false } });
        await p.tap('.m-rp-tile'); await p.waitForTimeout(1300);
        let s = await look(p);
        const first = s.fs && s.layer === 'playlist';
        await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(500);
        await bounce(p);
        const stops = await p.evaluate(() => { const b = document.querySelector('#songList .song-list-item .song-send-btn'); return b ? (b.getAttribute('onclick') || '') : null; });
        await p.tap('#songList .song-list-item:first-child .song-send-btn'); await p.waitForTimeout(800);
        s = await look(p);
        check('R2 a tile tap goes full screen; after coming back a song\'s ⋯ (which stops the click) does too', first && s.fs, { first, s, stops });
        check('R2b no page errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // Desktop width: the switch can't be seen there, so it does nothing
    {
        const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, storageState: L.state('demo') });
        const p = await ctx.newPage();
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.addInitScript(() => { try { localStorage.setItem('mFullscreenAuto', '1'); } catch (e) {} });
        await p.goto(APP); await p.waitForTimeout(1300);
        await p.mouse.click(700, 120); await p.waitForTimeout(600);
        const fs = await p.evaluate(() => !!document.fullscreenElement);
        check('R3 desktop width: no full screen on a click', !fs, { fs });
        await ctx.close();
    }
    // Turning it off
    {
        const { ctx, p } = await open({ prefs: { mFullscreenAuto: true, mFullscreenButton: false } });
        await toYouBottom(p);
        let s = await look(p);
        // That tap on the avatar already went full screen (armed on load)
        check('O1 armed on load: the avatar tap went full screen', s.fs && s.autoOn === 'true', s);
        await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(500);
        await p.tap('#mYouFsAuto'); await p.waitForTimeout(500);
        s = await look(p);
        check('O2 switching it off does not go full screen and forgets it', !s.fs && s.autoOn === 'false' && s.ls.auto === null, s);
        await bounce(p);
        await p.tap('#mYouBack'); await p.waitForTimeout(600);
        await p.tap('#mGreeting'); await p.waitForTimeout(600);
        s = await look(p);
        check('O3 off: taps after coming back stay out of full screen', !s.fs, s);
        await ctx.close();
    }
    // Keyboard: the switches are switches
    {
        const { ctx, p } = await open({ prefs: { mFullscreenAuto: false, mFullscreenButton: false } });
        await toYouBottom(p);
        await p.focus('#mYouFsButton'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
        let s = await look(p);
        const role = await p.evaluate(() => document.getElementById('mYouFsButton').getAttribute('role'));
        check('K1 Enter flips a switch (role=switch, aria-checked)', role === 'switch' && s.btnOn === 'true', { role, s });
        await p.keyboard.press('Space'); await p.waitForTimeout(300);
        s = await look(p);
        check('K2 Space flips it back', s.btnOn === 'false' && !s.fs, s);
        await ctx.close();
    }
    // Installed app: none of it
    {
        const { ctx, p } = await open({ standalone: true, prefs: { mFullscreenAuto: true, mFullscreenButton: true } });
        let s = await look(p);
        await p.tap('#mGreeting'); await p.waitForTimeout(600);
        const s2 = await look(p);
        check('I1 installed app: no Home button and no full screen on a tap', !s.homeBtn && !s2.fs, { s, s2 });
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        s = await look(p);
        check('I2 installed app: no switches', !s.auto && !s.btnRow, s);
        await ctx.close();
    }
    // Small phone: header still fits with the button
    {
        const { ctx, p } = await open({ viewport: { width: 360, height: 740 }, prefs: { mFullscreenButton: true } });
        const geo = await p.evaluate(() => {
            const head = document.getElementById('mHomeHead');
            const t = document.getElementById('mGreeting').getBoundingClientRect();
            const bt = document.getElementById('mFsBtn').getBoundingClientRect();
            return { over: head.scrollWidth - head.clientWidth, titleR: t.right, btnL: bt.left, text: document.getElementById('mGreeting').textContent };
        });
        check('P1 360px: greeting and both buttons fit', geo.over <= 0 && geo.titleR <= geo.btnL + 1, geo);
        await p.screenshot({ path: L.shot('shots', 'fullscreen-home-360.png') });
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(600);
        await p.evaluate(() => { const y = document.getElementById('mYouPage'); y.scrollTop = y.scrollHeight; }); await p.waitForTimeout(200);
        await p.tap('#mYouFsAuto'); await p.waitForTimeout(600);
        await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(500);
        await p.screenshot({ path: L.shot('shots', 'fullscreen-you-360.png') });
        await ctx.close();
    }

    await b.close();
    const failed = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
