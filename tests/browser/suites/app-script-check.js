// The app's script, /js/app.js (AppScriptController): the files it is kept
// in, joined in AppBuild::SCRIPT's order, so the browser always runs one
// build of all of them.
//  A the page loads it once, for its own build, and none of its files on
//    their own; it is those files, whole and in order; the app runs
//  B with the service worker: this build's script is kept for offline, and
//    an answer meant for nobody to keep (another build's address, as while
//    a deploy rolls over) is not; offline, the app starts from the copies
const fs = require('fs');
const path = require('path');
const L = require('../lib');
const APP = L.APP;
const REPO = path.resolve(__dirname, '../../..');
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

// AppBuild::SCRIPT, read from the class itself so the two can't drift
const SCRIPT = (() => {
    const php = fs.readFileSync(path.join(REPO, 'app/Support/AppBuild.php'), 'utf8');
    const m = php.match(/const SCRIPT = \[([^\]]*)\]/);
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
})();
// Functions of the app the page's own markup calls by name
const APP_FUNCTIONS = ['switchSong', 'toggleMusic', 'isPlayerReady', 'checkSpotifyStatus'];

(async () => {
    const b = await L.launch();

    async function open(sw) {
        const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid'), serviceWorkers: sw ? 'allow' : 'block' });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', (e) => p.__errs.push(e.message));
        // Out of the way of the network checks: the outside world is not under test
        await ctx.route(/youtube\.com|ytimg\.com|sdk\.scdn|spotify\.com|lrclib\.net|fonts\.g/, (r) => r.abort());
        await p.goto(APP); await p.waitForLoadState('load');
        return { ctx, p };
    }
    const ran = (p) => p.evaluate((names) => names.every((n) => typeof window[n] === 'function'), APP_FUNCTIONS);

    // ---- A: one script, from one build ----
    {
        const { ctx, p } = await open(false);
        const page = await p.evaluate(() => ({
            build: (document.querySelector('meta[name="app-build"]') || {}).content,
            srcs: Array.from(document.scripts).map((s) => s.src).filter(Boolean),
        }));
        const apps = page.srcs.filter((s) => new URL(s).pathname === '/js/app.js');
        const own = page.srcs.filter((s) => SCRIPT.includes(new URL(s).pathname.slice(1)));
        check('A1 the page loads the app\'s script once, for its own build, and none of its files on their own',
            SCRIPT.length > 0 && apps.length === 1 && new URL(apps[0]).searchParams.get('v') === page.build && own.length === 0,
            { SCRIPT, apps, own, build: page.build });

        const text = apps.length ? await p.evaluate((u) => fetch(u).then((r) => r.text()), apps[0]) : '';
        let at = 0;
        const missing = [];
        for (const file of SCRIPT) {
            const body = fs.readFileSync(path.join(REPO, 'public', file), 'utf8').replace(/\n+$/, '');
            const i = text.indexOf(`/* ==== ${file} ==== */\n${body}\n;\n`, at);
            if (i < 0) missing.push(file); else at = i + 1;
        }
        check('A2 it is AppBuild::SCRIPT\'s files, each whole and in its turn', text.length > 0 && missing.length === 0, { missing, length: text.length });
        check('A3 the app runs: its functions are there, with no errors', await ran(p) && p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // ---- B: under the service worker ----
    {
        const { ctx, p } = await open(true);
        const controlled = await p.evaluate(() => new Promise((done) => {
            if (!('serviceWorker' in navigator)) return done(false);
            if (navigator.serviceWorker.controller) return done(true);
            navigator.serviceWorker.addEventListener('controllerchange', () => done(true));
            setTimeout(() => done(!!navigator.serviceWorker.controller), 10000);
        }));
        // Through the worker this time: it keeps the page and its files
        await p.reload(); await p.waitForLoadState('load');
        const build = await p.evaluate(() => document.querySelector('meta[name="app-build"]').content);
        const keptScripts = () => p.evaluate(async () => {
            const runtime = await caches.open('runtime-v1');
            const shell = await caches.open('shell-v1');
            return {
                app: (await runtime.keys()).map((k) => new URL(k.url)).filter((u) => u.pathname === '/js/app.js').map((u) => u.search),
                shell: !!(await shell.match('/')),
            };
        });
        let kept = await keptScripts();
        for (let i = 0; i < 40 && !(kept.app.includes('?v=' + build) && kept.shell); i++) {
            await p.waitForTimeout(250);
            kept = await keptScripts();
        }
        check('B1 with the service worker in control, this build\'s script is kept for offline (and the page with it)',
            controlled && kept.app.includes('?v=' + build) && kept.shell, { controlled, build, kept });

        // Another build's address, as a page from before or after a deploy
        // meets this server: answered, never kept
        const other = await p.evaluate(async () => {
            const r = await fetch('/js/app.js?v=1');
            return { ok: r.ok, cache: r.headers.get('Cache-Control'), length: (await r.text()).length };
        });
        await p.waitForTimeout(800);
        kept = await keptScripts();
        check('B2 an answer for another build\'s address comes back, marked no-store, and is not kept',
            other.ok && /no-store/.test(other.cache || '') && other.length > 0 && !kept.app.includes('?v=1') && kept.app.includes('?v=' + build),
            { other, kept });

        // Offline: the page and its script come from the worker's copies
        p.__errs.length = 0;
        await ctx.setOffline(true);
        await p.reload().catch(() => {}); await p.waitForLoadState('load').catch(() => {});
        await p.waitForTimeout(1000);
        const offline = await p.evaluate(() => ({
            online: navigator.onLine,
            build: (document.querySelector('meta[name="app-build"]') || {}).content,
            songs: typeof songsData !== 'undefined' && Array.isArray(songsData) ? songsData.length : -1,
        })).catch((e) => ({ error: e.message }));
        check('B3 offline, the app starts from the kept copies: this build\'s page, its script run, no errors',
            offline.online === false && offline.build === build && offline.songs > 0 && await ran(p).catch(() => false) && p.__errs.length === 0,
            { offline, errs: p.__errs });
        await ctx.setOffline(false);
        await ctx.close();
    }

    await b.close();
    results.forEach((r) => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + JSON.stringify(r.info))));
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
