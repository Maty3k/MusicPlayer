// The phone's Library: the playlist cards and the + menu.
//   S1–S4   cards with captions (no pencil, badge or overlay title), the
//           playing one marked, the chips only with Spotify playlists.
//   S5–S8   ⋯ and a long press open Edit playlist; a tap opens the playlist.
//   S9–S13  the + menu: New playlist, Import, close.
//   S14–S15 the captions follow a new count and a rename.
//   S16–S17 the desktop and landscape keep their own cards.
//   S18–S19 a long press that ends without a click doesn't swallow the next
//           tap.
//   S20     a Spotify filter chosen in landscape doesn't empty the Library.
//   S21     an empty playlist isn't marked as playing.
//   S22     long names keep two equal columns on small phones.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });

(async () => {
    const b = await L.launch();
    async function open(acct = 'mid', opts = {}) {
        const ctx = await b.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: L.state(acct) });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.__writes = [];
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        // Fake every write: nothing here may change the test accounts.
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['getPlaylist', 'searchLibrary', 'stats', 'getAll'].includes(body.action)) return route.continue();
            p.__writes.push(body.action);
            return route.fulfill({ contentType: 'application/json', body: '{"success":true}' });
        });
        // The page itself, changed on its way in
        if (opts.html) {
            await p.route(APP, async (route) => {
                const resp = await route.fetch(); const html = opts.html(await resp.text());
                route.fulfill({ response: resp, body: html, headers: { ...resp.headers(), 'content-type': 'text/html; charset=utf-8' } });
            });
        }
        await p.goto('about:blank'); await p.goto(APP); await p.waitForTimeout(1300);
        return { ctx, p };
    }
    const look = (p) => p.evaluate(() => ({
        depth: history.state && history.state.mDepth || 0,
        layer: history.state && history.state.mLayer,
        player: document.getElementById('musicPlayerView').classList.contains('active'),
        modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id),
    }));
    const back = async (p) => { await p.evaluate(() => history.back()); await p.waitForTimeout(600); return look(p); };
    async function longPress(p, sel, ms = 700) {
        const box = await (await p.$(sel)).boundingBox();
        const cdp = await p.context().newCDPSession(p);
        const pt = { x: box.x + box.width / 2, y: box.y + box.height / 3 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await p.waitForTimeout(ms);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.waitForTimeout(500);
    }

    {
        const { ctx, p } = await open('mid');
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const ui = await p.evaluate(() => {
            const cards = [...document.querySelectorAll('#roomCenter .conveyor-track > .record-card')];
            const vis = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
            const card = cards[0];
            return {
                n: cards.length,
                pencil: cards.some(c => vis(c.querySelector('.playlist-edit-btn'))),
                badge: cards.some(c => vis(c.querySelector('.cover-badge'))),
                overlayTitle: cards.some(c => vis(c.querySelector('.cover-info'))),
                captions: cards.every(c => vis(c.querySelector('.card-caption'))),
                counts: cards.map(c => [c.dataset.playlist, c.querySelector('.card-caption-count').textContent, playlistsMeta[c.dataset.playlist].songCount]),
                nowPlayingTitleColor: getComputedStyle(document.querySelector('.record-card.now-playing .card-caption-title')).color,
                eq: vis(document.querySelector('.record-card.now-playing .card-eq')),
                chips: vis(document.querySelector('#roomCenter .collection-toolbar')),
                hasSpotify: document.documentElement.classList.contains('m-has-spotify'),
            };
        });
        check('S1 no pencil / badge / overlay title on Library cards', !ui.pencil && !ui.badge && !ui.overlayTitle && ui.captions, ui);
        check('S2 caption counts match', ui.counts.every(([id, text, n]) => text === n + (n === 1 ? ' song' : ' songs')), ui.counts);
        check('S3 now playing: amber title + bars', ui.eq && ui.nowPlayingTitleColor !== 'rgb(251, 245, 234)', ui);
        check('S4 chips hidden without Spotify playlists', ui.hasSpotify ? ui.chips : !ui.chips, ui);

        // ⋯ opens the editor as a layer; the playlist does not open
        const target = await p.evaluate(() => document.querySelector('#roomCenter .conveyor-track > .record-card:nth-child(2)').dataset.playlist);
        await p.tap(`#roomCenter .record-card[data-playlist="${target}"] .card-more`); await p.waitForTimeout(500);
        let s = await look(p);
        check('S5 ⋯ opens Edit playlist, not the playlist', s.modals.includes('playlistEditModal') && !s.player && s.layer === 'modal:playlistEdit', s);
        s = await back(p);
        check('S6 back closes it → Library', s.modals.length === 0 && s.depth === 1, s);

        // long-press: edit opens, the release doesn't open the playlist
        await longPress(p, `#roomCenter .record-card[data-playlist="${target}"] .record-card-cover`);
        s = await look(p);
        check('S7 long-press opens Edit playlist, release swallowed', s.modals.includes('playlistEditModal') && !s.player, s);
        s = await back(p);
        // a normal tap afterwards still opens the playlist (the swallow flag is spent)
        await p.tap(`#roomCenter .record-card[data-playlist="${await p.evaluate(() => String(activePlaylistId))}"] .record-card-cover`); await p.waitForTimeout(900);
        s = await look(p);
        check('S8 a normal tap still opens the playlist', s.player && s.layer === 'playlist', s);
        s = await back(p);

        // + menu
        await p.tap('#mLibraryNew'); await p.waitForTimeout(400);
        s = await look(p);
        const focused = await p.evaluate(() => document.activeElement && document.activeElement.dataset.mAdd);
        check('S9 + opens the add menu, focus on its first row', s.modals.includes('mAddSheet') && s.layer === 'modal:libraryAdd' && focused === 'playlist', { s, focused });
        await p.tap('#mAddSheet [data-m-add="playlist"]'); await p.waitForTimeout(700);
        s = await look(p);
        check('S10 New playlist replaces the menu', s.modals.includes('playlistEditModal') && !s.modals.includes('mAddSheet') && s.depth === 2 && s.layer === 'modal:playlistEdit', s);
        s = await back(p);
        await p.tap('#mLibraryNew'); await p.waitForTimeout(400);
        await p.tap('#mAddSheet [data-m-add="import"]'); await p.waitForTimeout(700);
        s = await look(p);
        check('S11 Import opens the import sheet', s.modals.includes('spotifyImportModal') && !s.modals.includes('mAddSheet') && s.depth === 2, s);
        s = await back(p);
        check('S12 back → Library root', s.modals.length === 0 && s.depth === 1, s);
        await p.tap('#mLibraryNew'); await p.waitForTimeout(400);
        await p.tap('#mAddSheet .add-song-modal-close'); await p.waitForTimeout(600);
        s = await look(p);
        const f2 = await p.evaluate(() => document.activeElement && document.activeElement.id);
        check('S13 × closes the menu, focus back on +', s.modals.length === 0 && s.depth === 1 && f2 === 'mLibraryNew', { s, f2 });

        // caption follows a count change and a rename
        const cap = await p.evaluate((id) => {
            setCrateCardCount(id, 1);
            const a = document.querySelector(`.record-card[data-playlist="${id}"] .card-caption-count`).textContent;
            setCrateCardCount(id, playlistsMeta[id].songCount);
            return a;
        }, target);
        check('S14 count change updates the caption', cap === '1 song', cap);
        await p.tap(`#roomCenter .record-card[data-playlist="${target}"] .card-more`); await p.waitForTimeout(500);
        await p.fill('#playlistEditName', 'Renamed <b>x</b>');
        await p.evaluate(() => savePlaylistEdit()); await p.waitForTimeout(800);
        const renamed = await p.evaluate((id) => ({ t: document.querySelector(`.record-card[data-playlist="${id}"] .card-caption-title`).innerHTML, a: document.querySelector(`.record-card[data-playlist="${id}"] .card-more`).getAttribute('aria-label') }), target);
        check('S15 rename updates the caption (as text)', renamed.t === 'Renamed &lt;b&gt;x&lt;/b&gt;' && renamed.a === 'Edit Renamed <b>x</b>', { renamed, writes: p.__writes });
        check('S errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // desktop + landscape keep their cards
    {
        const desk = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: L.state('mid') });
        const p = await desk.newPage(); await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.goto(APP); await p.waitForTimeout(1000);
        const d = await p.evaluate(() => ({ caption: getComputedStyle(document.querySelector('.record-card .card-caption')).display, badge: getComputedStyle(document.querySelector('.record-card .cover-badge')).display, sheet: getComputedStyle(document.getElementById('mAddSheet')).display }));
        // Desktop step 4 (desktop-home-check): the desktop Home's cards use the
        // caption under the cover (name, count, ⋯) and drop the count badge.
        // This used to check "no captions, badges stay".
        check('S16 desktop: captions under the covers, no badges, no sheet', d.caption !== 'none' && d.badge === 'none' && d.sheet === 'none', d);
        await desk.close();
        const land = await open('mid', { viewport: { width: 844, height: 390 } });
        const l = await land.p.evaluate(() => ({ caption: getComputedStyle(document.querySelector('.record-card .card-caption')).display, pencil: getComputedStyle(document.querySelector('.record-card .playlist-edit-btn')).display }));
        check('S17 landscape: pencil stays, no captions', l.caption === 'none' && l.pencil !== 'none', l);
        await land.ctx.close();
    }
    // A long press whose release produces no click: the next tap elsewhere works first time
    {
        const { ctx, p } = await open('few');
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const box = await (await p.$('#roomCenter .conveyor-track > .record-card:nth-child(2) .record-card-cover')).boundingBox();
        const cdp = await ctx.newCDPSession(p);
        const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await p.waitForTimeout(700);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        await p.waitForTimeout(400);
        const opened = await p.evaluate(() => document.getElementById('playlistEditModal').classList.contains('active'));
        await p.tap('#playlistEditModal .add-song-modal-close'); await p.waitForTimeout(700);
        const closed = await p.evaluate(() => !document.getElementById('playlistEditModal').classList.contains('active'));
        check('S18 after a clickless long press, the first tap on the editor works', opened && closed, { opened, closed });
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(500);
        const tab = await p.evaluate(() => document.documentElement.dataset.mTab);
        check('S19 and the next tab tap works too', tab === 'search', tab);
        await ctx.close();
    }
    // A Spotify filter chosen in landscape: portrait Library still shows the cards
    {
        const { ctx, p } = await open('many', { viewport: { width: 844, height: 390 } });
        await p.evaluate(() => setSourceFilter('spotify'));
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(700);
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const r = await p.evaluate(() => ({ src: document.getElementById('roomCenter').dataset.activeSource, vis: [...document.querySelectorAll('#roomCenter .conveyor-track > .record-card')].filter(c => getComputedStyle(c).display !== 'none').length }));
        check('S20 landscape Spotify filter is dropped in portrait', r.src === 'all' && r.vis > 0, r);
        await ctx.close();
    }
    // An empty active playlist: no ring, amber title or bars
    {
        const { ctx, p } = await open('demo');
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const r = await p.evaluate(() => {
            const c = document.querySelector('#roomCenter .record-card.now-playing');
            return { cls: c.className, eq: getComputedStyle(c.querySelector('.card-eq')).display, title: getComputedStyle(c.querySelector('.card-caption-title')).color, ring: getComputedStyle(c.querySelector('.record-card-cover')).boxShadow };
        });
        check('S21 empty active playlist is not marked as playing', r.cls.includes('is-empty') && r.eq === 'none' && !r.title.includes('242, 180, 92') && !r.ring.includes('242, 180, 92'), r);
        await ctx.close();
    }
    // Long names keep two equal columns on screen at 320 / 360 / 390
    for (const w of [320, 360, 390]) {
        const { ctx, p } = await open('few', {
            viewport: { width: w, height: 800 },
            html: (h) => h.replace(/(<span class="card-caption-title">)[^<]*(<\/span>)/, '$1Songs for the long drive home tonight$2'),
        });
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const r = await p.evaluate(() => {
            const cards = [...document.querySelectorAll('#roomCenter .conveyor-track > .record-card')];
            const widths = [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().width)))];
            const off = cards.filter(c => c.getBoundingClientRect().right > innerWidth + 1).length;
            const t = document.querySelector('#roomCenter .card-caption-title');
            return { widths, off, ellipsis: t.scrollWidth > t.clientWidth };
        });
        check(`S22 long name @${w}: equal columns, none off-screen, title ellipsized`, r.widths.length === 1 && r.off === 0 && r.ellipsis, r);
        await ctx.close();
    }

    await b.close();
    const failed = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
