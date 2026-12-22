// The Song Scanner (resources/js/song-scanner.js, its own file since it came
// out of script.js) still works end to end, with the cover service and
// YouTube faked:
//  A it is in the app's script (/js/script.js) before script.js, not loaded
//    on its own, and its functions are global
//  B desktop: a cover and an audio file go in; the cover's songs (from
//    /scan-cover) and the file's name-derived song are matched on YouTube
//    and listed; another match can be picked; adding them saves each to
//    the playing list and shows them
//  C the audio upload in script.js still reads names through the
//    scanner's cleanFilename
//  D phone: back closes it (script.js wraps its open/close for the back
//    button as it runs, which only works if the scanner ran first)
//  E phone: Add songs → Snap a record cover names a playlist that isn't
//    playing: the songs go there, its count and a toast say so, and the
//    scanner closes itself without leaving a back step behind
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
        // One match per song; "Track Two" gets a second one to pick
        await p.route('**/search-youtube', r => {
            const q = JSON.parse(r.request().postData() || '{}').query || '';
            p.__queries.push(q);
            const id = ('v' + p.__queries.length + 'aaaaaaaaaaaa').slice(0, 11);
            const results = [{ videoId: id, title: 'Match for ' + q, channel: 'Some Channel', thumbnail: '' }];
            if (/Track Two/.test(q)) results.push({ videoId: 'w2bbbbbbbbb', title: 'Other match for ' + q, channel: 'Other Channel', thumbnail: '' });
            return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, results }) });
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
    // The files the app's script joins, in order, from the lines naming them
    const app = await p.evaluate(async () => {
        const tag = Array.from(document.scripts).find(s => /\/js\/script\.js\?/.test(s.src));
        const text = tag ? await (await fetch(tag.src)).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: Array.from(document.scripts).some(s => /\/js\/song-scanner\.js/.test(s.src)),
        };
    });
    const at = f => app.parts.indexOf(f);
    check('A1 song-scanner.js is in the app\'s script, before script.js, and not loaded on its own',
        at('resources/js/song-scanner.js') > -1 && at('resources/js/song-scanner.js') < at('resources/js/script.js') && !app.alone, JSON.stringify(app));
    // Every scanner function the page calls by name (its markup, and the
    // rows the scanner draws), and the two script.js's upload uses
    const NAMES = ['showScanModal', 'hideScanModal', 'handleScanFiles', 'toggleScanSelectAll', 'resetScanModal', 'scanAddSelected',
        'updateScanAddCount', 'changeScanYoutube', 'cleanFilename', 'readTagsFromFile'];
    const missing = await p.evaluate(names => names.filter(n => typeof window[n] !== 'function'), NAMES);
    check('A2 its functions are global', missing.length === 0, missing.join(', '));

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

    // Track Two's row offers its two matches: pick the other one (changeScanYoutube)
    const pick = await p.evaluate(() => {
        const row = Array.from(document.querySelectorAll('#scanResultsList .scan-result-item'))
            .findIndex(el => el.querySelector('.scan-result-title').textContent === 'Track Two');
        const select = row > -1 ? document.querySelectorAll('#scanResultsList .scan-result-item')[row].querySelector('.scan-result-yt-select') : null;
        return { row, options: select ? select.options.length : 0 };
    });
    if (pick.options === 2) await p.selectOption(`#scanResultsList .scan-result-item:nth-child(${pick.row + 1}) .scan-result-yt-select`, '1');
    check('B5 a song with two matches offers both, and the other can be picked', pick.options === 2, JSON.stringify(pick));

    await p.evaluate(() => scanAddSelected());
    await p.waitForFunction(() => !document.getElementById('scanModal').classList.contains('active'), null, { timeout: 10000 }).catch(() => {});
    const adds = p.__adds.map(a => [a.song.title, a.song.youtube_id, a.playlist]);
    const ids = Object.fromEntries(adds.map(a => [a[0], a[1]]));
    const playing = await p.evaluate(() => String(activePlaylistId));
    check('B6 adding saves each song to the playing list, with the match picked', adds.length === 3 && ids['Track Two'] === 'w2bbbbbbbbb'
        && /^v[123]a+$/.test(ids['Track One']) && /^v[123]a+$/.test(ids['File Song']) && adds.every(a => a[2] === playing), JSON.stringify({ adds, playing }));
    check('B7 and the playing list takes them', await p.evaluate(n => songsData.length === n + 3 && songsData.slice(-3).map(s => s.title).join('|') === 'Track One|Track Two|File Song', before), await p.evaluate(() => songsData.slice(-3).map(s => s.title).join('|')));
    check('B8 the scanner closes', await p.evaluate(() => !document.getElementById('scanModal').classList.contains('active')));

    const parsed = await p.evaluate(() => cleanFilename('07. Upload Artist - Upload Song.flac'));
    check('C1 cleanFilename still splits artist and title', parsed.artist === 'Upload Artist' && parsed.title === 'Upload Song', JSON.stringify(parsed));
    check('B9 no errors or alerts', p.__errs.length === 0, p.__errs.join(' | '));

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

    // ---- E: phone, Snap a record cover into a playlist that isn't playing
    const target = await m.evaluate(() => Object.keys(playlistsMeta).find(id => id !== String(activePlaylistId) && id !== 'favorites') || null);
    const was = await m.evaluate(t => ({ count: (playlistsMeta[t] || {}).songCount || 0, name: (playlistsMeta[t] || {}).name, songs: songsData.length,
        depth: (history.state || {}).mDepth || 0 }), target);
    await m.evaluate(t => { window.mScanTarget = t; showScanModal(); }, target); await m.waitForTimeout(400);
    await m.setInputFiles('#scanFilesInput', [
        { name: 'cover.png', mimeType: 'image/png', buffer: fs.readFileSync(COVER) },
        { name: '01 - File Artist - File Song.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not really an mp3') },
    ]);
    await m.waitForFunction(() => document.querySelectorAll('#scanResultsList .scan-result-item').length === 3, null, { timeout: 20000 }).catch(() => {});
    await m.evaluate(() => scanAddSelected());
    await m.waitForFunction(() => !document.getElementById('scanModal').classList.contains('active'), null, { timeout: 10000 }).catch(() => {});
    await m.waitForTimeout(600);
    const now = await m.evaluate(t => ({ count: (playlistsMeta[t] || {}).songCount || 0, songs: songsData.length,
        toast: (document.querySelector('.m-toast') || {}).textContent || '', depth: (history.state || {}).mDepth || 0,
        open: document.getElementById('scanModal').classList.contains('active') }), target);
    check('E1 the songs go to the named playlist, not the playing one', target && m.__adds.length === 3 && m.__adds.every(a => a.playlist === target) && now.songs === was.songs,
        JSON.stringify({ target, adds: m.__adds.map(a => a.playlist), was, now }));
    check('E2 its count goes up by three, and a toast says where they went', now.count === was.count + 3 && now.toast === `Added 3 to ${was.name}`, JSON.stringify({ was, now }));
    check('E3 the scanner closes itself, leaving no back step behind', !now.open && now.depth === was.depth, JSON.stringify({ was, now }));
    check('E4 no errors on the phone', m.__errs.length === 0, m.__errs.join(' | '));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
