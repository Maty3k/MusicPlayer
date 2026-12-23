// The vinyl GIF maker (resources/js/gif-maker.js, its own file since it came
// out of script.js) still works end to end:
//  A it is in the app's script (/js/script.js) before script.js, not loaded on
//    its own, and its functions are on window
//  B desktop: the sidebar's Make GIF opens it; a cover found by Search
//    (iTunes, faked here) shows and can be picked, which is where it uses
//    script.js (safeUrl); an uploaded picture is cropped, a small GIF is
//    made (gif.js and its worker) and offered for download
//  C phone: back closes it (script.js wraps its open/close for the back
//    button as it runs, which only works if the GIF maker ran first)
const fs = require('fs');
const path = require('path');
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const PICTURE = path.join(__dirname, '..', '..', '..', 'public', 'icons', 'icon-512.png');
// A Search answer: one cover, at the 600px address the GIF maker asks for
const ART = 'https://is1-ssl.mzstatic.com/image/thumb/gif-check/100x100bb.jpg';
const ART_BIG = ART.replace('100x100bb', '600x600bb');

(async () => {
    const b = await L.launch();

    async function open(vp, phone) {
        // No service worker: it fetches cover pictures itself, out of page.route's sight
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid'), serviceWorkers: 'block' });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.on('dialog', d => { p.__errs.push('dialog: ' + d.message()); d.dismiss(); });
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        await p.route('https://itunes.apple.com/search?**', r => r.fulfill({
            contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({ resultCount: 1, results: [{ trackName: 'Gif Check Song', artistName: 'Gif Check Artist', collectionName: 'Gif Check Album', artworkUrl100: ART }] }),
        }));
        await p.route(ART_BIG, r => r.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(PICTURE) }));
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }

    // ---- A + B: desktop
    const p = await open({ width: 1440, height: 900 }, false);
    // The files the app's script joins, in order, from the lines naming them
    const app = await p.evaluate(async () => {
        const tag = Array.from(document.scripts).find(s => /\/js\/script\.js\?/.test(s.src));
        const text = tag ? await (await fetch(tag.src)).text() : '';
        return {
            parts: [...text.matchAll(/^\/\* ==== ([\w\/.-]+) ==== \*\/$/gm)].map(m => m[1]),
            alone: Array.from(document.scripts).some(s => /\/js\/gif-maker\.js/.test(s.src)),
        };
    });
    const at = f => app.parts.indexOf(f);
    check('A1 gif-maker.js is in the app\'s script, before script.js, and not loaded on its own',
        at('resources/js/gif-maker.js') > -1 && at('resources/js/gif-maker.js') < at('resources/js/script.js') && !app.alone, JSON.stringify(app));
    check('A2 its functions are on window', await p.evaluate(() => ['openVinylGifModal', 'closeVinylGifModal', 'vgmHandleUpload', 'vgmApplyCrop', 'vgmGenerateGif', 'vgmSelectQuality']
        .every(n => typeof window[n] === 'function')));

    let clickErr = null;
    await p.click('#dvSideGif', { timeout: 5000 }).catch(e => { clickErr = e.message.split('\n')[0]; });
    await p.waitForTimeout(300);
    check('B1 the sidebar\'s Make GIF opens it', !clickErr && await p.evaluate(() => document.getElementById('vinylGifModal').classList.contains('active')), clickErr);

    // Search: the result's picture goes through script.js's safeUrl
    await p.evaluate(() => vgmSwitchSourceTab('search'));
    await p.fill('#vgmSearchQuery', 'gif check');
    await p.press('#vgmSearchQuery', 'Enter');
    await p.waitForSelector('#vgmSearchResults .vgm-thumb-variant img', { timeout: 8000 }).catch(() => {});
    const found = await p.evaluate(() => {
        const img = document.querySelector('#vgmSearchResults .vgm-thumb-variant img');
        return img ? { src: img.src, alt: img.alt, text: document.getElementById('vgmSearchResults').textContent.trim() } : { text: document.getElementById('vgmSearchResults').textContent.trim() };
    });
    if (found.src) await p.click('#vgmSearchResults .vgm-thumb-variant');
    await p.waitForTimeout(200);
    const picked = await p.evaluate(() => ({
        active: !!document.querySelector('#vgmSearchResults .vgm-thumb-variant.active'),
        generate: !document.getElementById('vgmGenerateBtn').disabled,
    }));
    check('B2 a cover found by Search shows and can be picked, and the Generate button turns on',
        found.src === ART_BIG && found.alt === 'Gif Check Album' && picked.active && picked.generate, JSON.stringify({ found, picked }));

    await p.evaluate(() => vgmSwitchSourceTab('upload'));
    await p.setInputFiles('#vgmUploadInput', PICTURE);
    await p.waitForFunction(() => getComputedStyle(document.getElementById('vgmCropper')).display !== 'none', null, { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => vgmApplyCrop());
    check('B3 an uploaded picture is cropped and the Generate button turns on', await p.evaluate(() => !document.getElementById('vgmGenerateBtn').disabled));

    await p.evaluate(() => { vgmSelectQuality('small'); vgmGenerateGif(); });
    const made = await p.waitForFunction(() => /KB/.test(document.getElementById('vgmResultMeta').textContent) && document.getElementById('vgmResultMeta').style.display !== 'none',
        null, { timeout: 60000 }).then(() => true, () => false);
    const result = await p.evaluate(() => ({
        meta: document.getElementById('vgmResultMeta').textContent,
        href: document.getElementById('vgmDownloadLink').href,
        name: document.getElementById('vgmDownloadLink').download,
    }));
    check('B4 a GIF is made', made, JSON.stringify(result));
    check('B5 and offered for download', /^blob:/.test(result.href) && /^vinyl-.*\.gif$/.test(result.name), JSON.stringify(result));
    const gifBytes = made && await p.evaluate(async (href) => {
        const buf = new Uint8Array(await (await fetch(href)).arrayBuffer());
        return { size: buf.length, magic: String.fromCharCode(...buf.slice(0, 6)) };
    }, result.href);
    check('B6 the file is a real GIF', gifBytes && gifBytes.magic === 'GIF89a' && gifBytes.size > 1000, JSON.stringify(gifBytes));

    await p.evaluate(() => closeVinylGifModal()); await p.waitForTimeout(200);
    check('B7 it closes', await p.evaluate(() => !document.getElementById('vinylGifModal').classList.contains('active')));
    check('B8 no errors or alerts', p.__errs.length === 0, p.__errs.join(' | '));

    // ---- C: phone back button
    const m = await open({ width: 390, height: 844 }, true);
    await m.evaluate(() => openVinylGifModal()); await m.waitForTimeout(400);
    check('C1 it opens on the phone', await m.evaluate(() => document.getElementById('vinylGifModal').classList.contains('active')));
    // Without the back layer, back leaves the page (to about:blank here)
    await m.evaluate(() => history.back()).catch(() => {}); await m.waitForTimeout(600);
    const after = await m.evaluate(() => ({ closed: !document.getElementById('vinylGifModal').classList.contains('active'),
        path: location.pathname, player: typeof songsData !== 'undefined' })).catch(() => ({ left: m.url() }));
    check('C2 back closes it', !after.left && after.closed, JSON.stringify(after));
    check('C3 and the player is still there', !after.left && after.path === '/' && after.player, JSON.stringify(after));
    check('C4 no errors', m.__errs.length === 0, m.__errs.join(' | '));

    await b.close();
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok || r.info === undefined ? '' : '  → ' + r.info)));
    const passed = results.filter(r => r.ok).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
