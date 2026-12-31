// The playlist import (resources/js/playlist-import.js, its own file since it
// came out of script.js) still works end to end, with YouTube's search, the
// playlist reads and the saves faked (importing a whole Spotify library is in
// spotify-playback-check, and the ways into the window in phone-add-songs-check,
// onboarding-check and setup-wizard-check):
//  A it is in the app's script (/js/script.js) after queue.js and before
//    script.js, not loaded on its own, and its functions are global; the
//    page loads with no errors
//  B desktop: a pasted list is matched line by line and listed; a line with
//    no match can't be ticked; adding saves the ticked songs to the playing
//    list, which shows them, and the window closes
//  C desktop: a YouTube playlist's link becomes a new playlist, sent in
//    chunks of 200: the first makes it, the rest follow it by id; the page
//    reloads and says what came in
//  D desktop: a Spotify playlist cut short says so over its songs
//  E phone: back closes the window (script.js wraps its open/close for the
//    back button as it runs), and stops the matching still going in it
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const json = (route, body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });

(async () => {
    const b = await L.launch();

    async function open(vp, phone) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        const p = await ctx.newPage();
        p.__errs = []; p.__batches = []; p.__switches = []; p.__queries = []; p.__hold = null; p.__saved = [];
        p.on('pageerror', e => p.__errs.push(e.message));
        p.on('dialog', d => { p.__errs.push('dialog: ' + d.message()); d.dismiss(); });
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        // One match per line, but none for "Nobody"; p.__hold keeps answers back
        await p.route('**/search-youtube', async (r) => {
            const q = JSON.parse(r.request().postData() || '{}').query || '';
            p.__queries.push(q);
            const id = ('m' + p.__queries.length + 'aaaaaaaaaaaa').slice(0, 11);
            if (p.__hold) await p.__hold;
            return json(r, { success: true, results: /Nobody/.test(q) ? [] : [{ videoId: id, title: 'Match for ' + q, channel: 'Some Channel', thumbnail: '' }] }).catch(() => {});
        });
        await p.route('**/youtube-playlist', r => json(r, { success: true, name: 'Road Songs', truncated: false,
            songs: Array.from({ length: 250 }, (_, i) => ({ title: 'Road ' + (i + 1), artist: 'Driver', cover: '', youtube_id: ('r' + (i + 1) + 'bbbbbbbbbbb').slice(0, 11) })) }));
        await p.route(/\/spotify$/, r => json(r, { success: true, incomplete: true, playlistTotal: 9,
            songs: [{ title: 'Short One', artist: 'Cut', album: '', cover: '', spotify_id: 'aaaaaaaaaaaaaaaaaaaaaa' }, { title: 'Short Two', artist: 'Cut', album: '', cover: '', spotify_id: 'bbbbbbbbbbbbbbbbbbbbbb' }] }));
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (body.action === 'addBatch') {
                p.__batches.push(body);
                if (!body.newPlaylist) p.__saved.push(...body.songs);
                return json(route, { success: true, added: body.songs.length, skipped: 0, playlistId: body.newPlaylist ? 'fake-new' : body.playlist });
            }
            if (body.action === 'switchPlaylist') { p.__switches.push(body.playlist); return json(route, { success: true }); }
            // The server's copy of the playlist, with what was "saved" to it
            if (body.action === 'getPlaylist' && p.__saved.length) {
                const resp = await route.fetch();
                const data = await resp.json();
                if (data.playlist && Array.isArray(data.playlist.songs)) data.playlist.songs.push(...p.__saved);
                return json(route, data);
            }
            return route.continue();
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }
    const isOpen = p => p.evaluate(() => document.getElementById('spotifyImportModal').classList.contains('active'));
    const listed = (p, n) => p.waitForFunction(c => document.getElementById('spotifyImportPreview').style.display !== 'none'
        && document.querySelectorAll('#spotifyImportTracks .import-check-row').length === c, n, { timeout: 10000 }).then(() => true, () => false);
    const target = p => p.evaluate(() => ({ to: document.querySelector('input[name="importTarget"]:checked').value, name: document.getElementById('importTargetName').value }));

    // ---- A: the file in the app's script
    const p = await open({ width: 1440, height: 900 }, false);
    // The files the app's script joins, in order, from the lines naming them
    const app = await p.evaluate(async () => {
        const tag = Array.from(document.scripts).find(s => /\/js\/script\.js\?/.test(s.src));
        const text = tag ? await (await fetch(tag.src)).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: Array.from(document.scripts).some(s => /\/js\/playlist-import\.js/.test(s.src)),
        };
    });
    const at = f => app.parts.indexOf(f);
    check('A1 playlist-import.js is in the app\'s script after queue.js and before script.js, and not loaded on its own',
        at('resources/js/queue.js') > -1 && at('resources/js/queue.js') < at('resources/js/playlist-import.js') && at('resources/js/playlist-import.js') < at('resources/js/script.js') && !app.alone, JSON.stringify(app));
    // Every import function the page calls by name (its markup and the rows
    // it draws), and those script.js opens it with
    const NAMES = ['showSpotifyImportModal', 'hideSpotifyImportModal', 'setImportTab', 'resolvePasteList', 'fetchYoutubePlaylist', 'fetchSpotifyPlaylistUrl',
        'importSpotifyProfile', 'importEntireSpotifyLibrary', 'updateImportTarget', 'updateImportAddBtn', 'resetImportPreview', 'confirmImportSelection'];
    const missing = await p.evaluate(names => names.filter(n => typeof window[n] !== 'function'), NAMES);
    check('A2 its functions are global', missing.length === 0, missing.join(', '));
    check('A3 the page loads with no errors', p.__errs.length === 0, p.__errs.join(' | '));

    // ---- B: a pasted list into the playing playlist
    await p.evaluate(() => showSpotifyImportModal()); await p.waitForTimeout(300);
    check('B1 the window opens on Paste a list', await isOpen(p) && await p.evaluate(() => activeImportTab() === 'paste' && document.getElementById('importPastePane').style.display !== 'none'));
    await p.fill('#pasteImportInput', 'Paste Artist - Paste Song\nNobody - No Such Song\n1979\t4:26\tThe Smashing Pumpkins\tMellon Collie');
    await p.click('#importPastePane .add-song-btn-save');
    const gotList = await listed(p, 3);
    const rows = await p.evaluate(() => Array.from(document.querySelectorAll('#spotifyImportTracks .import-check-row')).map(r => {
        const box = r.querySelector('input');
        return r.querySelector('.import-track-title').textContent + (box.disabled ? ' off' : box.checked ? ' ticked' : ' unticked');
    }));
    check('B2 each line is matched and listed, the one with no match switched off', gotList && rows.join('|') === 'Paste Song ticked|No Such Song off|1979 ticked', rows.join(' | '));
    check('B3 each was searched as "Artist - Title"', p.__queries.slice().sort().join('|') === 'Nobody - No Such Song|Paste Artist - Paste Song|The Smashing Pumpkins - 1979', p.__queries.join(' | '));
    const toB = await target(p);
    check('B4 a short list goes to the playing playlist unless told otherwise', toB.to === 'current', JSON.stringify(toB));
    const was = await p.evaluate(() => { window.__first = songsData[0]; return { n: songsData.length, id: String(activePlaylistId) }; });
    const label = await p.textContent('#importAddBtn');
    await p.click('#importAddBtn');
    await p.waitForFunction(() => !document.getElementById('spotifyImportModal').classList.contains('active'), null, { timeout: 10000 }).catch(() => {});
    const sentB = p.__batches.map(x => [x.playlist, x.newPlaylist, x.songs.map(s => `${s.artist}/${s.title}/${/^m\d/.test(s.youtube_id)}`).join(',')]);
    check('B5 "Add 2 songs" saves the two in one request, with their matches', label === 'Add 2 songs' && sentB.length === 1 && sentB[0][0] === was.id && !sentB[0][1]
        && sentB[0][2] === 'Paste Artist/Paste Song/true,The Smashing Pumpkins/1979/true', JSON.stringify({ label, sentB, was }));
    const now = await p.evaluate(() => ({ n: songsData.length, last: songsData.slice(-2).map(s => s.title).join('|'), same: songsData[0] === window.__first,
        rows: document.querySelectorAll('#songList .song-item').length }));
    check('B6 the playing list takes them, and its other songs stay as they were', now.n === was.n + 2 && now.last === 'Paste Song|1979' && now.same, JSON.stringify({ was, now }));
    check('B7 the window closes', !(await isOpen(p)));

    // ---- C: a YouTube playlist's link into a new playlist
    p.__batches.length = 0; p.__saved.length = 0;
    await p.evaluate(() => { showSpotifyImportModal(); setImportTab('youtube'); }); await p.waitForTimeout(200);
    await p.fill('#youtubeImportUrl', 'https://www.youtube.com/playlist?list=PLroadsongs');
    await p.click('#importYoutubePane .add-song-btn-save');
    const gotRoad = await listed(p, 250);
    const toC = await target(p);
    check('C1 its songs are listed, to go into a new playlist of its name', gotRoad && toC.to === 'new' && toC.name === 'Road Songs', JSON.stringify({ gotRoad, toC }));
    await p.fill('#importTargetName', 'Road Trip');
    await p.evaluate(() => { window.__before = true; });
    await p.click('#importAddBtn');
    const reloaded = await p.waitForFunction(() => window.__before !== true && typeof songsData !== 'undefined', null, { timeout: 15000 }).then(() => true, () => false);
    const sentC = p.__batches.map(x => [x.newPlaylist || '', x.playlist || '', x.songs.length, x.songs[0].title]);
    check('C2 it is sent in chunks: the first makes the playlist, the next follows it by id', JSON.stringify(sentC) === '[["Road Trip","",200,"Road 1"],["","fake-new",50,"Road 201"]]', JSON.stringify(sentC));
    check('C3 the page moves to the new playlist and reloads', reloaded && p.__switches.join() === 'fake-new', JSON.stringify({ reloaded, switches: p.__switches }));
    const said = await p.waitForFunction(() => { const t = Array.from(document.querySelectorAll('.m-toast, .bulk-toast')).find(x => /Imported/.test(x.textContent)); return t && t.textContent; }, null, { timeout: 5000 })
        .then(h => h.jsonValue(), () => null);
    check('C4 and says what came in', said === 'Imported “Road Trip” · 250 songs', said);

    // ---- D: a Spotify playlist cut short
    await p.waitForTimeout(800);
    await p.evaluate(() => { showSpotifyImportModal(); fetchSpotifyPlaylistById('anyid', 'Short List'); });
    const gotShort = await listed(p, 2);
    const note = await p.evaluate(() => (document.querySelector('#spotifyImportInfo .import-note') || {}).textContent || '');
    check('D1 a Spotify playlist cut short says so over its songs', gotShort && note === 'Spotify stopped answering after 2 of 9 songs. Go back and try again to get them all.', note);
    await p.evaluate(() => hideSpotifyImportModal());
    check('D2 no errors or alerts on the desktop', p.__errs.length === 0, p.__errs.join(' | '));

    // ---- E: phone back button, with a match still going
    const m = await open({ width: 390, height: 844 }, true);
    let release; m.__hold = new Promise(r => { release = r; });
    await m.evaluate(() => showSpotifyImportModal()); await m.waitForTimeout(400);
    check('E1 it opens on the phone', await isOpen(m));
    await m.fill('#pasteImportInput', Array.from({ length: 8 }, (_, i) => `Slow Artist - Slow ${i}`).join('\n'));
    await m.click('#importPastePane .add-song-btn-save');
    for (let i = 0; i < 40 && m.__queries.length < 4; i++) await m.waitForTimeout(50);
    const asked = m.__queries.length;
    // Without the back layer, back leaves the page (to about:blank here)
    await m.evaluate(() => history.back()).catch(() => {}); await m.waitForTimeout(600);
    const after = await m.evaluate(() => ({ closed: !document.getElementById('spotifyImportModal').classList.contains('active'),
        path: location.pathname, player: typeof songsData !== 'undefined' })).catch(() => ({ left: m.url() }));
    check('E2 back closes it, and the player is still there', !after.left && after.closed && after.path === '/' && after.player, JSON.stringify(after));
    release(); await m.waitForTimeout(500);
    const left = await m.evaluate(() => importSelection.length).catch(() => -1);
    check('E3 the matching stops with it: no more searches, no list left behind', asked === 4 && m.__queries.length === 4 && left === 0, JSON.stringify({ asked, searches: m.__queries.length, left }));
    check('E4 no errors on the phone', m.__errs.length === 0, m.__errs.join(' | '));

    await b.close();
    report();
    process.exitCode = results.every(r => r.ok) ? 0 : 1;
})().catch(e => {
    // What was checked before it stopped, and what stopped it
    console.error(e);
    results.push({ name: 'the suite stopped: ' + String((e && e.message) || e).split('\n')[0], ok: false });
    report(() => process.exit(1));
});

// One write, so nothing is cut short when the process ends
function report(done) {
    const lines = results.map(r => (r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info));
    process.stdout.write(lines.join('\n') + `\n\n${results.filter(r => r.ok).length}/${results.length} passed\n`, done);
}
