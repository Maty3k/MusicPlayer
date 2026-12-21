// The vinyl GIF maker (public/js/gif-maker.js, its own file since it came
// out of script.js) still works end to end:
//  A it loads before script.js, and its functions are on window
//  B desktop: the Make GIF button opens it, an uploaded picture is cropped,
//    a small GIF is made (gif.js and its worker) and offered for download
//  C phone: back closes it (script.js wraps its open/close for the back
//    button as it runs, which only works if the file loaded first)
const path = require('path');
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const PICTURE = path.join(__dirname, '..', '..', '..', 'public', 'icons', 'icon-512.png');

(async () => {
    const b = await L.launch();

    async function open(vp, phone) {
        const ctx = await b.newContext({ viewport: vp, isMobile: phone, hasTouch: phone, storageState: L.state('mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.on('dialog', d => { p.__errs.push('dialog: ' + d.message()); d.dismiss(); });
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com|lrclib\.net/, r => r.abort());
        await p.goto(APP); await p.waitForTimeout(1200);
        return p;
    }

    // ---- A + B: desktop
    const p = await open({ width: 1440, height: 900 }, false);
    const order = await p.evaluate(() => Array.from(document.scripts).map(s => (s.src.match(/\/js\/([\w-]+)\.js/) || [])[1]).filter(Boolean));
    check('A1 gif-maker.js loads before script.js', order.indexOf('gif-maker') > -1 && order.indexOf('gif-maker') < order.indexOf('script'), order.join(','));
    check('A2 its functions are on window', await p.evaluate(() => ['openVinylGifModal', 'closeVinylGifModal', 'vgmHandleUpload', 'vgmApplyCrop', 'vgmGenerateGif', 'vgmSelectQuality']
        .every(n => typeof window[n] === 'function')));

    await p.evaluate(() => { const btn = document.getElementById('makeGifBtn'); if (btn && btn.offsetParent) btn.click(); else openVinylGifModal(); });
    await p.waitForTimeout(300);
    check('B1 it opens', await p.evaluate(() => document.getElementById('vinylGifModal').classList.contains('active')));

    await p.evaluate(() => vgmSwitchSourceTab('upload'));
    await p.setInputFiles('#vgmUploadInput', PICTURE);
    await p.waitForFunction(() => getComputedStyle(document.getElementById('vgmCropper')).display !== 'none', null, { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => vgmApplyCrop());
    check('B2 an uploaded picture is cropped and the Generate button turns on', await p.evaluate(() => !document.getElementById('vgmGenerateBtn').disabled));

    await p.evaluate(() => { vgmSelectQuality('small'); vgmGenerateGif(); });
    const made = await p.waitForFunction(() => /KB/.test(document.getElementById('vgmResultMeta').textContent) && document.getElementById('vgmResultMeta').style.display !== 'none',
        null, { timeout: 60000 }).then(() => true, () => false);
    const result = await p.evaluate(() => ({
        meta: document.getElementById('vgmResultMeta').textContent,
        href: document.getElementById('vgmDownloadLink').href,
        name: document.getElementById('vgmDownloadLink').download,
    }));
    check('B3 a GIF is made', made, JSON.stringify(result));
    check('B4 and offered for download', /^blob:/.test(result.href) && /^vinyl-.*\.gif$/.test(result.name), JSON.stringify(result));
    const gifBytes = made && await p.evaluate(async (href) => {
        const buf = new Uint8Array(await (await fetch(href)).arrayBuffer());
        return { size: buf.length, magic: String.fromCharCode(...buf.slice(0, 6)) };
    }, result.href);
    check('B5 the file is a real GIF', gifBytes && gifBytes.magic === 'GIF89a' && gifBytes.size > 1000, JSON.stringify(gifBytes));

    await p.evaluate(() => closeVinylGifModal()); await p.waitForTimeout(200);
    check('B6 it closes', await p.evaluate(() => !document.getElementById('vinylGifModal').classList.contains('active')));
    check('B7 no errors or alerts', p.__errs.length === 0, p.__errs.join(' | '));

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
