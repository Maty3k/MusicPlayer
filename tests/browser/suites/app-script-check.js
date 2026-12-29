// The app's script, /js/script.js (AppScriptController): the files it is
// kept in, joined in AppBuild::SCRIPT's order, so the browser always runs
// one build of all of them.
//  A the page loads it once, for its own build, and none of its files on
//    their own; it is those files, whole and in order; the app runs
//  B with the service worker: this build's script is kept for offline; an
//    answer meant for nobody to keep (another build's address, as while a
//    deploy rolls over) is not, whether the page fetches it or asks the
//    worker to keep it; the worker keeps what the stored page names even
//    when the page asking names something else (the stored page is what an
//    offline start runs), and keeps it last, so of each file the stored
//    page's copy is the one that stays; the stylesheet (/css/styles.css,
//    AppStylesController), joined and answered the same way, is kept the
//    same way; offline, the app starts from the copies
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const L = require('../lib');
const APP = L.APP;
const REPO = path.resolve(__dirname, '../../..');
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

// AppBuild::SCRIPT, from the class itself
const SCRIPT = JSON.parse(execFileSync('php', ['-r', 'require "vendor/autoload.php"; echo json_encode(App\\Support\\AppBuild::SCRIPT);'],
    { cwd: REPO, encoding: 'utf8' }));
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
        const at = (s) => new URL(s).pathname;
        const apps = page.srcs.filter((s) => at(s) === '/js/script.js');
        // A file of it by its own name, wherever it would be served
        const own = page.srcs.filter((s) => at(s) !== '/js/script.js' && SCRIPT.some((f) => at(s).endsWith('/' + path.basename(f))));
        check('A1 the page loads the app\'s script once, for its own build, and none of its files on their own',
            SCRIPT.length > 0 && apps.length === 1 && new URL(apps[0]).searchParams.get('v') === page.build && own.length === 0,
            { SCRIPT, apps, own, build: page.build });

        const text = apps.length ? await p.evaluate((u) => fetch(u).then((r) => r.text()), apps[0]) : '';
        let from = 0;
        const missing = [];
        for (const file of SCRIPT) {
            const body = fs.readFileSync(path.join(REPO, file), 'utf8').replace(/\n+$/, '');
            const i = text.indexOf(`/* ==== ${file} ==== */\n${body}\n;\n`, from);
            if (i < 0) missing.push(file); else from = i + 1;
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
        // The worker's caches by their kind, whatever its version calls them
        const kept = () => p.evaluate(async () => {
            const names = await caches.keys();
            const runtime = names.find((n) => n.startsWith('runtime-'));
            const shell = names.find((n) => n.startsWith('shell-'));
            return {
                names,
                app: runtime ? (await (await caches.open(runtime)).keys()).map((k) => new URL(k.url)).filter((u) => u.pathname === '/js/script.js').map((u) => u.search) : [],
                shell: !!shell && !!(await (await caches.open(shell)).match('/')),
            };
        });
        const until = async (ok) => {
            let k = await kept();
            for (let i = 0; i < 40 && !ok(k); i++) {
                await p.waitForTimeout(250);
                k = await kept();
            }
            return k;
        };
        let k = await until((x) => x.app.includes('?v=' + build) && x.shell);
        check('B1 with the service worker in control, this build\'s script is kept for offline (and the page with it)',
            controlled && k.app.includes('?v=' + build) && k.shell, { controlled, build, k });

        if (!controlled) {
            // The rest is about the worker
            for (const n of [2, 3, 4, 5, 6, 7]) check(`B${n} (not run: no service worker took control)`, false);
        } else {
            // Another build's address, as a page from before or after a deploy
            // meets this server: answered, never kept
            const other = await p.evaluate(async () => {
                const r = await fetch('/js/script.js?v=1');
                return { ok: r.ok, cache: r.headers.get('Cache-Control'), length: (await r.text()).length };
            });
            await p.waitForTimeout(800);
            k = await kept();
            check('B2 an answer for another build\'s address comes back, marked no-store, and is not kept',
                other.ok && /no-store/.test(other.cache || '') && other.length > 0 && !k.app.includes('?v=1') && k.app.includes('?v=' + build),
                { other, k });

            // As if B2's answer had never come: this build's copy alone, kept
            // through the worker, so that B3 checks keepApp on its own
            await p.evaluate(async (v) => {
                const runtime = await caches.open((await caches.keys()).find((n) => n.startsWith('runtime-')));
                for (const key of await runtime.keys()) {
                    if (new URL(key.url).pathname === '/js/script.js') await runtime.delete(key);
                }
                await (await fetch('/js/script.js?v=' + v)).text();
            }, build);
            await until((x) => x.app.length === 1 && x.app[0] === '?v=' + build);

            // Asked to keep it for offline (keepAppForOffline) by a page from
            // before a deploy, whose build the stored page is too: the server
            // answering is past it now
            const stand = await p.evaluate(async () => {
                const shell = await caches.open((await caches.keys()).find((n) => n.startsWith('shell-')));
                window.__realShell = await shell.match('/');
                await shell.put('/', new Response('<!doctype html><script src="/js/script.js?v=1"></script>', { headers: { 'Content-Type': 'text/html' } }));
                navigator.serviceWorker.controller.postMessage({ type: 'keep-app', urls: [location.origin + '/js/script.js?v=1'] });
                return !!window.__realShell;
            });
            await p.waitForTimeout(1500);
            k = await kept();
            await p.evaluate(async () => {
                const shell = await caches.open((await caches.keys()).find((n) => n.startsWith('shell-')));
                await shell.put('/', window.__realShell);
            });
            check('B3 asked to keep it for offline, the worker doesn\'t either, and this build\'s copy stays',
                stand && !k.app.includes('?v=1') && k.app.includes('?v=' + build), { stand, k });

            // An offline start runs the stored page, which can be another build
            // than the page asking: what that page names is kept, even when the
            // page asking names nothing
            await p.evaluate(async () => {
                const runtime = await caches.open((await caches.keys()).find((n) => n.startsWith('runtime-')));
                for (const key of await runtime.keys()) {
                    if (new URL(key.url).pathname === '/js/script.js') await runtime.delete(key);
                }
                navigator.serviceWorker.controller.postMessage({ type: 'keep-app', urls: [] });
            });
            k = await until((x) => x.app.includes('?v=' + build));
            check('B4 the worker keeps the script the stored page names, though the page asking didn\'t name it',
                k.app.length === 1 && k.app[0] === '?v=' + build, k);

            // Asked by another build's page to keep its files, the worker keeps
            // them, then the stored page's, so of each file the stored page's
            // copy stays: here a stand-in for one of them (a file in public/,
            // which the server gives for any ?v=), which only a fresh copy
            // after the other build's can replace
            const debug = await p.evaluate(async () => {
                const runtime = await caches.open((await caches.keys()).find((n) => n.startsWith('runtime-')));
                const key = (await runtime.keys()).find((k) => new URL(k.url).pathname === '/js/player-debug.js');
                if (!key) return null;
                await runtime.put(key, new Response('/* stand-in */', { headers: { 'Content-Type': 'text/javascript', 'X-Stand-In': '1' } }));
                navigator.serviceWorker.controller.postMessage({ type: 'keep-app', urls: [location.origin + '/js/player-debug.js?v=1'] });
                return new URL(key.url).search;
            });
            const copies = () => p.evaluate(async () => {
                const runtime = await caches.open((await caches.keys()).find((n) => n.startsWith('runtime-')));
                const out = [];
                for (const key of await runtime.keys()) {
                    const u = new URL(key.url);
                    if (u.pathname === '/js/player-debug.js') out.push({ v: u.search, standIn: (await runtime.match(key)).headers.get('X-Stand-In') === '1' });
                }
                return out;
            });
            const stored = (x) => x.length === 1 && x[0].v === debug && !x[0].standIn;
            let st = await copies();
            for (let i = 0; i < 40 && !stored(st); i++) {
                await p.waitForTimeout(250);
                st = await copies();
            }
            check('B5 asked by another build\'s page, the worker keeps the stored page\'s files last: of each, the stored page\'s copy stays',
                !!debug && debug !== '?v=1' && stored(st), { debug, copies: st });

            // The stylesheet is joined and answered like the script: another
            // build's address is answered, and neither a fetch nor a page
            // asking for it to be kept leaves a copy under it
            const sheet = await p.evaluate(async () => {
                const r = await fetch('/css/styles.css?v=1');
                const got = { ok: r.ok, cache: r.headers.get('Cache-Control'), length: (await r.text()).length };
                navigator.serviceWorker.controller.postMessage({ type: 'keep-app', urls: [location.origin + '/css/styles.css?v=1'] });
                return got;
            });
            await p.waitForTimeout(1500);
            const sheets = await p.evaluate(async () => {
                const runtime = await caches.open((await caches.keys()).find((n) => n.startsWith('runtime-')));
                return (await runtime.keys()).map((k) => new URL(k.url)).filter((u) => u.pathname === '/css/styles.css').map((u) => u.search);
            });
            check('B6 the stylesheet the same: another build\'s address is answered, marked no-store, and only this build\'s copy is kept',
                sheet.ok && sheet.length > 100000 && /no-store/.test(sheet.cache || '') && sheets.length === 1 && sheets[0] === '?v=' + build, { sheet, sheets, build });

            // Offline: the page, its script and its styles come from the
            // worker's copies
            p.__errs.length = 0;
            await ctx.setOffline(true);
            await p.reload().catch(() => {}); await p.waitForLoadState('load').catch(() => {});
            await p.waitForTimeout(1000);
            const offline = await p.evaluate(() => ({
                online: navigator.onLine,
                build: (document.querySelector('meta[name="app-build"]') || {}).content,
                songs: typeof songsData !== 'undefined' && Array.isArray(songsData) ? songsData.length : -1,
                rules: Array.from(document.styleSheets).filter((s) => /\/css\/styles\.css/.test(s.href || '')).map((s) => s.cssRules.length).join(),
            })).catch((e) => ({ error: e.message }));
            const runs = await ran(p).catch(() => false);
            check('B7 offline, the app starts from the kept copies: this build\'s page and styles, its script run, no errors',
                offline.online === false && offline.build === build && offline.songs > 0 && Number(offline.rules) > 1000 && runs && p.__errs.length === 0,
                { offline, build, runs, errs: [...p.__errs] });
        }
        await ctx.setOffline(false);
        await ctx.close();
    }

    await b.close();
    results.forEach((r) => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + JSON.stringify(r.info))));
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch((e) => {
    // What was checked before it stopped, and what stopped it
    console.error(e);
    results.forEach((r) => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + JSON.stringify(r.info))));
    console.log('FAIL the suite stopped: ' + String((e && e.message) || e).split('\n')[0]);
    console.log(`\n${results.filter((r) => r.ok).length}/${results.length + 1} passed`);
    process.exit(1);
});
