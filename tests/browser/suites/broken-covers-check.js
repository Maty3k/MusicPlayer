// A cover that fails to load: the record label and the sleeve show the ♪
// placeholder (not a broken-image icon and the words "Album Cover"), other
// covers hide their icon, and a later good picture shows again.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();

    async function open() {
        const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route(/broken-cover\.invalid|\/broken-cover\.jpg/, r => r.abort());
        await p.route(/lrclib\.net/, r => r.fulfill({ contentType: 'application/json', body: '[]' }));
        await p.route('**/save-music', (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['getPlaylist', 'searchLibrary', 'stats', 'getAll'].includes(body.action)) return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        await p.goto(APP); await p.waitForTimeout(1200);
        return { ctx, p };
    }

    {
        const { ctx, p } = await open();
        await p.evaluate(() => {
            const song = Object.assign({}, songsData[currentSongIndex], { cover: 'https://broken-cover.invalid/a.jpg' });
            updateSongDisplay(song);
        });
        await p.waitForTimeout(800);
        const s = await p.evaluate(() => {
            const label = document.querySelector('.record-label');
            const img = document.getElementById('sleeveArtImg');
            const ph = document.getElementById('sleeveArtPlaceholder');
            return {
                labelImg: !!label.querySelector('img'), labelPh: !!label.querySelector('.record-label-placeholder'),
                labelText: label.textContent.trim(),
                sleeveImg: img.style.display, sleevePh: ph ? ph.style.display : 'missing',
                altCover: document.querySelectorAll('img[alt="Album Cover"]').length,
            };
        });
        check('a failed cover: the record label shows the ♪, no broken image and no "Album Cover"',
            !s.labelImg && s.labelPh && s.labelText === '♪' && s.altCover === 0, s);
        check('a failed cover: the sleeve shows its ♪', s.sleeveImg === 'none' && s.sleevePh === '', s);

        const t = await p.evaluate(async () => {
            const img = document.querySelector('img.song-list-cover');
            if (!img) return null;
            const good = img.src;
            img.src = '/broken-cover.jpg';
            await new Promise(r => setTimeout(r, 400));
            const failed = img.style.visibility;
            img.src = good;
            await new Promise(r => setTimeout(r, 600));
            return { failed, after: img.style.visibility, good };
        });
        check('a failed row cover hides its broken icon, and shows again once a good picture loads',
            t && t.failed === 'hidden' && t.after === '', t);
        check('errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    await b.close();
    const passed = results.filter(r => r.ok).length;
    for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info).slice(0, 900)));
    console.log(`${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
