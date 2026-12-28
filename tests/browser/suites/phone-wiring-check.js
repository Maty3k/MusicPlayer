// The phone shell (resources/js/phone.js, its own file since it came out of
// script.js) is still wired to the rest. The phone's other suites cover what
// it does; this covers what moving it could break: it runs as the page loads,
// so it has to come after script.js, and the other files reach it by name.
//  A it is in the app's script (/js/script.js) last, after script.js, not
//    loaded on its own; it runs to its end with no errors on a phone, a
//    phone on its side, a desktop and in the app; and what the other files
//    call of it is there
//  B it still wraps script.js's own functions: a window script.js opens is
//    closed by the phone's back button
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();

    async function open(vp, phone, query = '') {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        p.on('response', async (r) => { if (/\/js\/script\.js\?/.test(r.url())) p.__script = await r.text().catch(() => ''); });
        await p.goto(APP + query); await p.waitForTimeout(1200);
        return p;
    }

    // ---- A: the file in the app's script
    const [m, side, d, app] = await Promise.all([
        open({ width: 390, height: 844 }, true), open({ width: 844, height: 390 }, true),
        open({ width: 1440, height: 900 }, false), open({ width: 390, height: 844 }, true, '?app=1')]);
    const script = m.__script || '';
    const pieces = script.split(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/m).slice(1); // name, code, name, code…
    const parts = pieces.filter((x, i) => i % 2 === 0), code = pieces.filter((x, i) => i % 2 === 1);
    const alone = await m.evaluate(() => Array.from(document.scripts).some(s => /\/js\/phone\.js/.test(s.src)));
    check('A1 phone.js is the last file in the app\'s script, after script.js, and not loaded on its own',
        parts.length > 1 && parts.slice(-2).join() === 'resources/js/script.js,resources/js/phone.js' && !alone, { parts, alone });
    check('A2 the page loads with no errors on a phone, on its side, on a desktop and in the app',
        [m, side, d, app].every(p => !p.__errs.length), { m: m.__errs, side: side.__errs, d: d.__errs, app: app.__errs });

    // What the other files use of it: window.mName, and mName( in a row's own
    // onclick. (mScanTarget is the Song Scanner's: nothing until it is set.)
    const others = code.filter((x, i) => parts[i] !== 'resources/js/phone.js').join('\n').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    const used = [...new Set([...others.matchAll(/\bwindow\.(m[A-Z]\w+)|[`"' ;(](m[A-Z]\w+)\(/g)].map(x => x[1] || x[2]))]
        .filter(n => n !== 'mScanTarget' && !new RegExp(`function ${n}\\(|const ${n} =|^\\s+${n},|, ${n},`, 'm').test(others));
    for (const [name, p] of [['a phone', m], ['a desktop', d]]) {
        const missing = await p.evaluate(names => names.filter(n => typeof window[n] !== 'function'), used);
        check(`A3 on ${name}, what the other files call of it is there`, used.length > 5 && !missing.length, { used, missing });
    }
    const inApp = await app.evaluate(() => ({ toast: typeof window.mToast, del: typeof window.mArmDelete, rest: typeof window.mOpenNowPlaying, desk: typeof window.dvSidePanel, dv2: document.documentElement.classList.contains('dv2') }));
    check('A4 in the app only the two its song menu uses are there, and neither layout', inApp.toast === 'function' && inApp.del === 'function' && inApp.rest === 'undefined' && inApp.desk === 'undefined' && !inApp.dv2, inApp);

    // ---- B: over script.js's own functions
    // (With no step of its own, back would leave the app: "left")
    const settings = () => m.evaluate(() => {
        const el = document.getElementById('settingsModal');
        return el ? { open: el.classList.contains('active'), depth: (history.state && history.state.mDepth) || 0 } : { left: true };
    });
    const s0 = await settings();
    await m.evaluate(() => showSettingsModal()); await m.waitForTimeout(500);
    const s1 = await settings();
    await m.goBack().catch(() => {}); await m.waitForTimeout(600);
    const s2 = await settings();
    check('B1 on a phone, Settings opened by script.js takes a step in the history, and back closes it', !s0.open && s1.open && s1.depth === s0.depth + 1 && s2.open === false && s2.depth === s0.depth, { s0, s1, s2 });
    check('B2 no errors on the way', m.__errs.length === 0, m.__errs);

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
