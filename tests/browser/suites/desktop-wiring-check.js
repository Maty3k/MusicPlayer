// The desktop layout (resources/js/desktop.js, its own file since it came out
// of script.js) is still wired to script.js. The other desktop suites cover
// what it does; this covers what moving it could break: it is one function,
// desktopLayout(), that script.js calls with what it uses of the phone shell.
//  A it is in the app's script (/js/script.js) after lyrics.js and before
//    script.js, not loaded on its own; script.js hands over the names it
//    takes, all of them there; and the page loads with no errors on a
//    desktop, a small one, a phone and a phone on its side
//  B a phone's page that becomes a desktop's (an unfold, a window made wider)
//    and back: each has its own layout, with no errors
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();
    const CALL = 'desktopLayout({';

    async function open(vp, phone) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        // The app's script as it is, but keeping what the call hands over
        await p.route(/\/js\/script\.js\?/, async (route) => {
            const resp = await route.fetch();
            const text = await resp.text();
            p.__script = text;
            return route.fulfill({ response: resp, body: text.replace(CALL, 'desktopLayout(window.__handed = {') });
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }
    // Which layout is on, and that each part of the desktop's was set up
    const look = p => p.evaluate(() => {
        const shown = id => { const el = document.getElementById(id); return !!el && el.getClientRects().length > 0; };
        return {
            dv2: document.documentElement.classList.contains('dv2'), side: shown('dvSide'), tabs: shown('mTabs'),
            made: ['dvSidePanel', 'dvNowPlaying', 'dvSearch', 'dvSyncLyricsBtn'].filter(n => typeof window[n] === 'undefined'),
        };
    });

    // ---- A: the file in the app's script
    const [d, small, m, side] = await Promise.all([
        open({ width: 1440, height: 900 }, false), open({ width: 800, height: 600 }, false),
        open({ width: 390, height: 844 }, true), open({ width: 844, height: 390 }, true)]);
    const script = d.__script || '';
    const parts = [...script.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(x => x[1]);
    const at = f => parts.indexOf('resources/js/' + f);
    const alone = await d.evaluate(() => Array.from(document.scripts).some(s => /\/js\/desktop\.js/.test(s.src)));
    check('A1 desktop.js is in the app\'s script after lyrics.js and before script.js, and not loaded on its own',
        at('lyrics.js') > -1 && at('lyrics.js') < at('desktop.js') && at('desktop.js') < at('script.js') && !alone, { parts, alone });
    check('A2 script.js calls it once', script.split(CALL).length === 2, script.split(CALL).length - 1);
    // What the function takes, from its first lines, and what it was given
    const takes = ((script.match(/function desktopLayout\(shell\) \{\s*const \{([^}]*)\} = shell;/) || [])[1] || '').split(',').map(s => s.trim()).filter(Boolean).sort();
    for (const [name, p] of [['a desktop', d], ['a phone', m]]) {
        const given = await p.evaluate(() => Object.entries(window.__handed || {}).map(([k, v]) => [k, v === undefined || v === null]));
        const names = given.map(x => x[0]).sort(), missing = given.filter(x => x[1]).map(x => x[0]);
        check(`A3 on ${name}, script.js hands over the names it takes, all of them there`, takes.length > 0 && names.join() === takes.join() && !missing.length,
            { missing, notGiven: takes.filter(n => !names.includes(n)), notTaken: names.filter(n => !takes.includes(n)) });
    }
    const seen = { d: await look(d), small: await look(small), m: await look(m), side: await look(side) };
    check('A4 a desktop, large or small, has its sidebar and no tab bar', [seen.d, seen.small].every(s => s.dv2 && s.side && !s.tabs), { d: seen.d, small: seen.small });
    check('A5 a phone, upright or on its side, has no desktop layout', [seen.m, seen.side].every(s => !s.dv2 && !s.side) && seen.m.tabs, { m: seen.m, side: seen.side });
    check('A6 every part of it was set up, on each of them (a phone\'s page can become a desktop\'s)', Object.values(seen).every(s => !s.made.length), Object.fromEntries(Object.entries(seen).map(([k, s]) => [k, s.made])));
    check('A7 the page loads with no errors on each of them', [d, small, m, side].every(p => !p.__errs.length), { d: d.__errs, small: small.__errs, m: m.__errs, side: side.__errs });

    // ---- B: from one layout to the other
    const w = await open({ width: 500, height: 900 }, false);
    const narrow = await look(w);
    await w.setViewportSize({ width: 1280, height: 800 }); await w.waitForTimeout(500);
    const wide = await look(w);
    await w.click('#dvAcctBtn', { timeout: 5000 }).catch(e => w.__errs.push(e.message.split('\n')[0])); await w.waitForTimeout(250);
    const menu = await w.evaluate(() => document.getElementById('dvAcctBtn').getAttribute('aria-expanded'));
    await w.keyboard.press('Escape'); await w.waitForTimeout(150);
    check('B1 a narrow window made wide gets the desktop layout, and it works (the avatar\'s menu opens)', !narrow.dv2 && narrow.tabs && wide.dv2 && wide.side && !wide.tabs && menu === 'true', { narrow, wide, menu });
    await w.setViewportSize({ width: 500, height: 900 }); await w.waitForTimeout(500);
    const back = await look(w);
    check('B2 made narrow again, it is the phone\'s', !back.dv2 && !back.side && back.tabs, back);
    check('B3 no errors on the way', w.__errs.length === 0, w.__errs);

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
