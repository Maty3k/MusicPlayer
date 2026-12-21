// The Song Scanner (public/js/song-scanner.js, its own file since it came
// out of script.js) still works end to end, with the cover service and
// YouTube faked:
//  A it loads before script.js, and its functions are global
//  B desktop: a cover and an audio file go in; the cover's songs (from
//    /scan-cover) and the file's name-derived song are matched on YouTube
//    and listed; adding them saves each to the playing list and shows them
//  C the audio upload in script.js still reads names through the
//    scanner's cleanFilename
//  D phone: back closes it (script.js wraps its open/close for the back
//    button as it runs, which only works if the file loaded first)
const fs = require('fs');
const path = require('path');
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const COVER = path.join(__dirname, '..', '..', '..', 'public', 'icons', 'icon-192.png');

(async () => {
    const b = await L.launch();

    async function open(vp, phone) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.__adds = []; p.__queries = [];
        p.on('pageerror', e => p.__errs.push(e.message));
        p.on('dialog', d => { p.__errs.push('dialog: ' + d.message()); d.dismiss(); });
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        await p.route('**/scan-cover', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(
            { success: true, artist: 'Cover Artist', album: 'Cover Album', songs: ['Track One', 'Track Two'] }) }));
        await p.route('**/search-youtube', r => {
            const q = JSON.parse(r.request().postData() || '{}').query || '';
            p.__queries.push(q);
            const id = ('v' + p.__queries.length + 'aaaaaaaaaaaa').slice(0, 11);
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, results: [
                { videoId: id, title: 'Match for ' + q, channel: 'Some Channel', thumbnail: '' }] }) });
        });
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (body.action === 'add') { p.__adds.push(body); return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) }); }
            return route.continue();
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }

    // ---- A-C: desktop
    const p = await open({ width: 1440, height: 900 }, false);
    const order = await p.evaluate(() => Array.from(document.scripts).map(s => (s.src.match(/\/js\/([\w-]+)\.js/) || [])[1]).filter(Boolean));
    check('A1 song-scanner.js loads before script.js', order.indexOf('song-scanner') > -1 && order.indexOf('song-scanner') < order.indexOf('script'), order.join(','));
    check('A2 its functions are global', await p.evaluate(() => ['showScanModal', 'hideScanModal', 'handleScanFiles', 'scanAddSelected', 'toggleScanSelectAll', 'cleanFilename', 'readTagsFromFile']
        .every(n => typeof window[n] === 'function')));

    await p.evaluate(() => showScanModal()); await p.waitForTimeout(300);
    check('B1 it opens', await p.evaluate(() => document.getElementById('scanModal').classList.contains('active')));
    const before = await p.evaluate(() => songsData.length);
    await p.setInputFiles('#scanFilesInput', [
        { name: 'cover.png', mimeType: 'image/png', buffer: fs.readFileSync(COVER) },
        { name: '01 - File Artist - File Song.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not really an mp3') },
    ]);
    const listed = await p.waitForFunction(() => document.querySelectorAll('#scanResultsList .scan-result-item').length === 3, null, { timeout: 20000 }).then(() => true, () => false);
    const rows = await p.evaluate(() => Array.from(document.querySelectorAll('#scanResultsList .scan-result-item')).map(el =>
        el.querySelector('.scan-result-title').textContent + ' / ' + el.querySelector('.scan-result-artist').textContent.split(' ·')[0]));
    check('B2 the cover\'s two songs and the file\'s song are listed', listed && rows.join('|') === 'Track One / Cover Artist|Track Two / Cover Artist|File Song / File Artist', rows.join(' | '));
    check('B3 each was searched on YouTube', p.__queries.length === 3 && p.__queries.every(q => /official audio$/.test(q)), p.__queries.join(' | '));
    check('B4 all three are ticked', await p.evaluate(() => document.getElementById('scanAddBtn').textContent === 'Add 3 Songs' && !document.getElementById('scanAddBtn').disabled));

    await p.evaluate(() => scanAddSelected());
    await p.waitForFunction(() => !document.getElementById('scanModal').classList.contains('active'), null, { timeout: 10000 }).catch(() => {});
    check('B5 adding saves each song', p.__adds.length === 3 && p.__adds.every(a => /^v[123]a+$/.test(a.song.youtube_id)), JSON.stringify(p.__adds.map(a => [a.song.title, a.song.youtube_id, a.playlist])));
    check('B6 and the playing list takes them', await p.evaluate(n => songsData.length === n + 3 && songsData.slice(-3).map(s => s.title).join('|') === 'Track One|Track Two|File Song', before), await p.evaluate(() => songsData.slice(-3).map(s => s.title).join('|')));
    check('B7 the scanner closes', await p.evaluate(() => !document.getElementById('scanModal').classList.contains('active')));

    const parsed = await p.evaluate(() => cleanFilename('07. Upload Artist - Upload Song.flac'));
    check('C1 cleanFilename still splits artist and title', parsed.artist === 'Upload Artist' && parsed.title === 'Upload Song', JSON.stringify(parsed));
    check('B8 no errors or alerts', p.__errs.length === 0, p.__errs.join(' | '));

    // ---- D: phone back button
    const m = await open({ width: 390, height: 844 }, true);
    await m.evaluate(() => showScanModal()); await m.waitForTimeout(400);
    check('D1 it opens on the phone', await m.evaluate(() => document.getElementById('scanModal').classList.contains('active')));
    // Without the back layer, back leaves the page (to about:blank here)
    await m.evaluate(() => history.back()).catch(() => {}); await m.waitForTimeout(600);
    const after = await m.evaluate(() => ({ closed: !document.getElementById('scanModal').classList.contains('active'),
        path: location.pathname, player: typeof songsData !== 'undefined' })).catch(() => ({ left: m.url() }));
    check('D2 back closes it', !after.left && after.closed, JSON.stringify(after));
    check('D3 and the player is still there', !after.left && after.path === '/' && after.player, JSON.stringify(after));
    check('D4 no errors', m.__errs.length === 0, m.__errs.join(' | '));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
