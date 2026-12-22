// The player page reports its own browser errors to /client-error (the
// catcher at the top of player.blade.php; the server side has PHP tests):
//  A an error in one of the site's own scripts is sent, with where it happened
//  B an unhandled promise rejection is sent
//  C the same error twice is sent once
//  D noise is not sent: another site's script, a failed image, an aborted
//    request, a ResizeObserver warning
//  E at most 5 reports per page load
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();
    // The app's service worker would fetch the fake scripts itself, past p.route
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, storageState: L.state('mid'), serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const sent = [];
    await p.route(/youtube\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
    await p.route('**/client-error', r => {
        sent.push({ body: JSON.parse(r.request().postData() || '{}'), csrf: r.request().headers()['x-csrf-token'] || '' });
        return r.fulfill({ status: 204 });
    });
    await p.route('**/js/__boom.js', r => r.fulfill({ contentType: 'text/javascript', body: 'function explode() { throw new TypeError("own script exploded"); }\nexplode();' }));
    await p.route('https://cdn.other.invalid/x.js', r => r.fulfill({ contentType: 'text/javascript', body: 'throw new Error("their problem")' }));
    await p.goto(APP); await p.waitForTimeout(1500);
    const baseline = sent.length;
    check('A0 a normal page load reports nothing', baseline === 0, JSON.stringify(sent.map(s => s.body.message)));

    const addScript = src => p.evaluate(src => new Promise(res => {
        const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => setTimeout(res, 100); document.head.appendChild(s);
    }), src);
    const settle = () => p.waitForTimeout(400);

    await addScript('/js/__boom.js'); await settle();
    const a = sent.find(s => /own script exploded/.test(s.body.message));
    check('A1 an own-script error is sent', a, JSON.stringify(sent.map(s => s.body.message)));
    check('A2 with its file, line and column', a && /\/js\/__boom\.js$/.test(a.body.source) && a.body.line === 1 && a.body.column > 0, a && JSON.stringify(a.body));
    check('A3 with its stack and page', a && /explode/.test(a.body.stack) && a.body.page === '/', a && JSON.stringify(a.body));
    check('A4 with the CSRF token', a && a.csrf.length > 10);

    await p.evaluate(() => { Promise.reject(new Error('nobody caught me')); }); await settle();
    check('B1 an unhandled rejection is sent', sent.some(s => s.body.message === 'Unhandled promise rejection: nobody caught me'), JSON.stringify(sent.map(s => s.body.message)));

    const before = sent.length;
    await addScript('/js/__boom.js'); await settle();
    check('C1 the same error again is not sent again', sent.length === before, sent.length - before);

    await addScript('https://cdn.other.invalid/x.js');
    await p.evaluate(() => new Promise(res => { const i = new Image(); i.onerror = () => res(); i.src = '/no-such-cover.jpg'; document.body.appendChild(i); }));
    await p.evaluate(() => { Promise.reject(new DOMException('The user aborted a request.', 'AbortError')); });
    await p.evaluate(() => { setTimeout(() => { throw new Error('ResizeObserver loop completed with undelivered notifications.'); }); });
    await settle();
    check('D1 another site\'s script, a failed image, an abort and ResizeObserver are not sent', sent.length === before, JSON.stringify(sent.slice(before).map(s => s.body.message)));

    for (let i = 0; i < 8; i++) await p.evaluate(i => { setTimeout(() => { throw new Error('distinct error ' + i); }); }, i);
    await settle();
    check('E1 at most 5 reports per page load', sent.length === 5, sent.length);
    check('E2 the page still works', await p.evaluate(() => typeof songsData !== 'undefined' && document.querySelector('#musicPlayerView, .vinyl-sleeve') !== null));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
