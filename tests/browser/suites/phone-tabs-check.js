// The phone's tabs (Home, Library, Search) and its back button: every screen
// is a history layer.
//   A. Home → Library → a playlist → back → back → leaves the app.
//   B. Switching tabs relabels the tab's layer; back goes to Home.
//   C/D. A search hit opens its playlist, and Now Playing opens, over Search;
//      back finds the results as they were. The crate doesn't show in
//      between, and a hit plays its own song after the list changed.
//   E/F. Switching tabs with a playlist open; tapping the tab again.
//   G. A reload restores the tab, the playlist and the search (in landscape
//      too).
//   H. A playlist that is still loading while you open something else, go
//      back or turn the phone.
//   I/J. Jump back in plays in place; the You page, Settings and Stats.
//   K. Turning the phone.
//   L. The welcome card of a new member: back and turning don't freeze it.
//   M. Landscape, the desktop, the app shell and a narrow mouse window; the
//      bars step aside for the phone's keyboard.
//   N. The titles and Search's field stay clear of the status bar.
//   O. The keyboard, focus and announcements.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => { results.push({ name, ok: !!ok, info }); };

(async () => {
    const b = await L.launch();
    async function open(opts = {}) {
        const ctx = await b.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: opts.isMobile !== false, hasTouch: opts.hasTouch !== false, storageState: L.state(opts.acct || 'mid') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        await p.route(/youtube\.com\/(iframe_api|embed|s\/player)|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route('**/search-youtube', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, results: [] }) }));
        // Keep server data untouched: fake writes. With holdLoads a playlist's
        // songs wait for p.__load(), so until then its load is in flight.
        p.__held = 0; const loads = new Promise(r => { p.__load = r; });
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if (['recordPlay', 'delete'].includes(body.action)) return route.fulfill({ contentType: 'application/json', body: '{"success":true,"newIndex":0}' });
            if (body.action === 'getPlaylist' && opts.holdLoads) { p.__held++; await loads; }
            return route.continue();
        });
        if (opts.before) await opts.before(p, ctx);
        await p.goto('about:blank'); await p.goto(APP + (opts.query || '')); await p.waitForTimeout(1300);
        return { ctx, p };
    }
    const look = (p) => p.evaluate(() => ({
        url: location.href,
        tab: document.documentElement.dataset.mTab,
        layer: history.state && history.state.mLayer || null,
        depth: history.state && history.state.mDepth || 0,
        stack: history.state && history.state.mStack ? history.state.mStack.map(x => x.n + (x.t ? ':' + x.t : '') + (x.p ? ':' + x.p : '')).join(',') : '',
        player: document.getElementById('musicPlayerView').classList.contains('active'),
        np: document.body.classList.contains('m-np-open'),
        kb: document.body.classList.contains('m-kb'),
        searchVisible: (() => { const s = document.getElementById('mSearchPage'); const cs = getComputedStyle(s); return cs.display !== 'none' && cs.visibility !== 'hidden'; })(),
        tabsVisible: (() => { const t = document.getElementById('mTabs'); const cs = getComputedStyle(t); return cs.display !== 'none' && cs.visibility !== 'hidden'; })(),
        tabsVis: getComputedStyle(document.getElementById('mTabs')).visibility,
        current: (document.querySelector('#mTabs .m-tab[aria-current="page"]') || {}).dataset?.tab || null,
        active: document.activeElement && (document.activeElement.id || document.activeElement.className),
        modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id),
        youVisible: (() => { const y = document.getElementById('mYouPage'); const cs = getComputedStyle(y); return cs.display !== 'none' && cs.visibility !== 'hidden'; })(),
        settingsTab: (document.querySelector('#settingsTabs .settings-tab.active') || {}).dataset?.tab || null,
    })).catch(() => ({ url: p.url(), left: true }));
    const back = async (p, ms = 600) => { await p.evaluate(() => history.back()).catch(() => {}); await p.waitForTimeout(ms); return look(p); };
    const tapTab = async (p, t, ms = 500) => { await p.tap(`#mTabs .m-tab[data-tab="${t}"]`); await p.waitForTimeout(ms); return look(p); };

    // A. Home → Library → card (active playlist) → back → back → leaves
    {
        const { ctx, p } = await open();
        let s = await look(p);
        check('A0 boots on Home with tab bar', s.tab === 'home' && s.current === 'home' && s.tabsVisible && s.depth === 0, s);
        s = await tapTab(p, 'library');
        check('A1 Library pushes one tab layer', s.tab === 'library' && s.depth === 1 && s.stack === 'tab:library', s);
        const active = await p.evaluate(() => String(activePlaylistId));
        await p.evaluate((id) => document.querySelector(`.record-card[data-playlist="${id}"]`).scrollIntoView({ block: 'center' }), active);
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        s = await look(p);
        check('A2 card opens playlist over Library, tabs stay', s.player && s.depth === 2 && s.stack === `tab:library,playlist:${active}` && s.tabsVisible && s.current === 'library', s);
        s = await back(p);
        check('A3 back → Library root', !s.player && s.tab === 'library' && s.depth === 1, s);
        s = await back(p);
        check('A4 back → Home', s.tab === 'home' && s.depth === 0 && !s.left, s);
        s = await back(p);
        check('A5 back on Home leaves the app', s.left || s.url === 'about:blank', s);
        check('A errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // B. Library → Search (relabel, no new entry) → back → Home
    {
        const { ctx, p } = await open();
        await tapTab(p, 'library');
        const len1 = await p.evaluate(() => history.length);
        let s = await tapTab(p, 'search');
        const len2 = await p.evaluate(() => history.length);
        check('B1 Library→Search relabels (no new entry)', s.tab === 'search' && s.depth === 1 && s.stack === 'tab:search' && len1 === len2 && s.searchVisible, { s, len1, len2 });
        s = await back(p);
        check('B2 back from Search → Home', s.tab === 'home' && s.depth === 0 && !s.searchVisible, s);
        // Many switches keep history bounded
        for (let i = 0; i < 6; i++) { await tapTab(p, 'library', 150); await tapTab(p, 'search', 150); await tapTab(p, 'home', 250); }
        s = await look(p);
        check('B3 many switches end on Home at depth 0', s.tab === 'home' && s.depth === 0, s);
        s = await back(p);
        check('B4 then back leaves', s.left || s.url === 'about:blank', s);
        await ctx.close();
    }

    // C. Search hit → playlist over Search → back → Search with results intact; D. NP over Search
    {
        const { ctx, p } = await open();
        await tapTab(p, 'search');
        const q = await p.evaluate(() => { const s = [...songsData, ...recentSongs].find(s => s.title && s.title.length >= 4); return s.title.slice(0, 4); });
        await p.tap('#mSearchInput'); await p.keyboard.type(q); await p.waitForTimeout(900);
        await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(300);
        const n1 = await p.evaluate(() => document.querySelectorAll('#mSearchResults [data-lib]').length);
        // pick a hit in the ACTIVE playlist so the server's active playlist doesn't change
        const idx = await p.evaluate(() => [...document.querySelectorAll('#mSearchResults [data-open]')].findIndex(r => r.querySelector('.search-result-pl').textContent === playlistsMeta[activePlaylistId].name));
        await p.evaluate((i) => document.querySelectorAll('#mSearchResults [data-open]')[i].scrollIntoView({ block: 'center' }), Math.max(0, idx));
        await p.tap(`#mSearchResults [data-open="${Math.max(0, idx)}"]`); await p.waitForTimeout(1200);
        let s = await look(p);
        check('C1 hit opens playlist over Search', s.player && s.depth === 2 && s.stack.startsWith('tab:search,playlist') && !s.searchVisible && s.current === 'search', { s, n1, idx });
        s = await back(p);
        const after = await p.evaluate(() => ({ n: document.querySelectorAll('#mSearchResults [data-lib]').length, v: document.getElementById('mSearchInput').value }));
        check('C2 back → Search with results intact', s.searchVisible && !s.player && s.depth === 1 && after.n === n1 && after.v === q, { s, after, n1 });
        await p.tap('#mDockInfo'); await p.waitForTimeout(700);
        s = await look(p);
        check('D1 NP opens over Search, tabs hide', s.np && s.depth === 2 && !s.tabsVisible && s.stack === 'tab:search,np', s);
        const npHit = await p.evaluate(() => { const r = document.getElementById('mPlayBtn').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el && (el.id === 'mPlayBtn' || !!el.closest('#mPlayBtn')); });
        check('D2 NP play button is the tap target', npHit, npHit);
        s = await back(p);
        check('D3 back closes NP → Search', !s.np && s.searchVisible && s.depth === 1 && s.tabsVisible, s);
        check('C/D errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // C. No old crate while a search hit opens; a hit's position gone stale after a delete
    {
        const { ctx, p } = await open({ acct: 'many' });
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(400);
        await p.tap('#mSearchInput'); await p.keyboard.type('of ' + await p.evaluate(() => playlistsMeta[activePlaylistId].name)); await p.waitForTimeout(900);
        await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(300);
        const idx = await p.evaluate(() => [...document.querySelectorAll('#mSearchResults [data-open]')].findIndex(r => r.querySelector('.search-result-pl').textContent === playlistsMeta[activePlaylistId].name));
        await p.evaluate(() => { window.__crateVis = []; new MutationObserver(() => window.__crateVis.push(getComputedStyle(document.getElementById('vinylCrateView')).visibility)).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); });
        await p.tap(`#mSearchResults [data-open="${idx}"]`); await p.waitForTimeout(150);
        const vis = await p.evaluate(() => ({ now: getComputedStyle(document.getElementById('vinylCrateView')).visibility, seen: window.__crateVis }));
        check('C3 crate stays hidden while a search hit opens', vis.now === 'hidden' && !vis.seen.includes('visible'), vis);
        await p.waitForTimeout(900);
        // delete song 0 locally (server faked), back to Search, tap the 10th hit: must play that exact song
        await p.evaluate(() => deleteSong(0, { skipConfirm: true })); await p.waitForTimeout(400);
        await back(p);
        const pick = await p.evaluate(() => { const rows = [...document.querySelectorAll('#mSearchResults .m-sr-row')].filter(r => r.querySelector('[data-open]')); const i = rows.findIndex((r, k) => k > 3 && r.querySelector('.search-result-pl').textContent === playlistsMeta[activePlaylistId].name); return { i, title: rows[i].querySelector('.search-result-title').textContent }; });
        await p.evaluate(() => { window.__played = []; window.playSongSource = function (s) { window.__played.push(s && s.title); }; });
        await p.evaluate((i) => document.querySelector(`#mSearchResults [data-open="${i}"]`).scrollIntoView({ block: 'center' }), pick.i);
        await p.tap(`#mSearchResults [data-open="${pick.i}"]`); await p.waitForTimeout(1200);
        const cur = await p.evaluate(() => ({ played: window.__played, cur: songsData[currentSongIndex] && songsData[currentSongIndex].title }));
        check('C4 stale search position still plays the tapped song', cur.cur === pick.title, { pick, cur });
        check('C3/C4 errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // E. switching tabs while a playlist is open; F. re-tap pops to root
    {
        const { ctx, p } = await open();
        const active = await p.evaluate(() => String(activePlaylistId));
        await tapTab(p, 'library');
        await p.evaluate((id) => document.querySelector(`.record-card[data-playlist="${id}"]`).scrollIntoView({ block: 'center' }), active);
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        let s = await tapTab(p, 'search', 900);
        check('E1 Search while playlist open: playlist closes, Search shows', s.tab === 'search' && !s.player && s.depth === 1 && s.stack === 'tab:search' && s.searchVisible, s);
        await tapTab(p, 'library');
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        s = await tapTab(p, 'library', 800);
        check('F1 re-tap Library pops the playlist', s.tab === 'library' && !s.player && s.depth === 1, s);
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        s = await tapTab(p, 'home', 900);
        check('E2 Home while playlist open over Library → Home root', s.tab === 'home' && !s.player && s.depth === 0, s);
        // Home tile → playlist over Home → Library tab → Library root (not playlist)
        await p.tap(`.m-rp-tile[data-playlist="${active}"]`); await p.waitForTimeout(900);
        s = await look(p);
        check('E3 Home tile opens playlist over Home', s.player && s.depth === 1 && s.stack === `playlist:${active}` && s.current === 'home', s);
        s = await tapTab(p, 'library', 900);
        check('E4 then Library: playlist closed, Library root', s.tab === 'library' && !s.player && s.depth === 1 && s.stack === 'tab:library', s);
        // rapid taps converge on the last one
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.tap('#mTabs .m-tab[data-tab="home"]'); await p.tap('#mTabs .m-tab[data-tab="library"]');
        await p.waitForTimeout(1200);
        s = await look(p);
        check('E5 rapid taps end on the last tab', s.tab === 'library' && s.depth === 1 && s.current === 'library', s);
        check('E/F errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // G. Reload restore
    {
        const { ctx, p } = await open();
        const active = await p.evaluate(() => String(activePlaylistId));
        await tapTab(p, 'library');
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        await p.tap('#mDockInfo'); await p.waitForTimeout(600);
        let s = await look(p);
        check('G0 stack before reload', s.stack === `tab:library,playlist:${active},np`, s);
        await p.reload(); await p.waitForTimeout(1500);
        s = await look(p);
        check('G1 reload restores Library + playlist, drops NP entry', s.tab === 'library' && s.player && !s.np && s.depth === 2 && s.current === 'library', s);
        s = await back(p);
        check('G2 back → Library root (no dead press)', s.tab === 'library' && !s.player && s.depth === 1, s);
        s = await back(p);
        check('G3 back → Home', s.tab === 'home' && s.depth === 0 && !s.left, s);
        s = await back(p);
        check('G4 back leaves', s.left || s.url === 'about:blank', s);
        // Reload on Search keeps the query
        const r2 = await open();
        await tapTab(r2.p, 'search');
        await r2.p.tap('#mSearchInput'); await r2.p.keyboard.type('Song'); await r2.p.waitForTimeout(800);
        await r2.p.reload(); await r2.p.waitForTimeout(1500);
        s = await look(r2.p);
        const v = await r2.p.evaluate(() => ({ v: document.getElementById('mSearchInput').value, n: document.querySelectorAll('#mSearchResults [data-lib]').length }));
        check('G5 reload on Search keeps tab and query', s.tab === 'search' && s.searchVisible && v.v === 'Song' && v.n > 0, { s, v });
        check('G errors', p.__errs.length === 0 && r2.p.__errs.length === 0, [p.__errs, r2.p.__errs]);
        await r2.ctx.close();
        await ctx.close();
    }

    // G. A reload in landscape keeps [tab, playlist]
    {
        const { ctx, p } = await open({ acct: 'many' });
        const active = await p.evaluate(() => String(activePlaylistId));
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        await p.evaluate((id) => document.querySelector(`.record-card[data-playlist="${id}"]`).scrollIntoView({ block: 'center' }), active);
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(700);
        await p.reload(); await p.waitForTimeout(1500);
        let s = await look(p);
        check('G6 landscape reload restores the playlist over a tab', s.player && s.stack === `tab:library,playlist:${active}`, s);
        s = await back(p, 1200);
        check('G7 then back → crate at depth 0 (bare tab folded)', !s.player && s.depth === 0, s);
        await ctx.close();
    }

    // H. A tile's playlist that loads after Now Playing opened doesn't land on top
    {
        const { ctx, p } = await open({ acct: 'many', holdLoads: true });
        const target = await p.evaluate(() => Object.keys(playlistsMeta).find(id => id !== String(activePlaylistId)));
        await p.tap(`.m-rp-tile[data-playlist="${target}"]`); await p.waitForTimeout(150);
        await p.tap('#mDockInfo'); await p.waitForTimeout(700);
        const held = p.__held;
        p.__load(); await p.waitForTimeout(900);
        let s = await look(p);
        // A tile shows its playlist screen at once (it loads there), so Now
        // Playing opened during the load lands on top of that screen.
        check('H1 load after NP opened: NP stays top, over the playlist screen', held === 1 && s.np && s.stack === `playlist:${target},np` && s.player, { s, held });
        await p.tap('#mNpCollapse'); await p.waitForTimeout(700);
        s = await look(p);
        const loaded = await p.evaluate(() => ({ viewedId, loading: listLoading() }));
        check('H2 NP chevron closes it → the playlist, loaded meanwhile', !s.np && s.depth === 1 && s.player && loaded.viewedId === target && !loaded.loading, { s, loaded });
        await ctx.close();
    }

    // H. Back, then the You page, during the load
    {
        const { ctx, p } = await open({ acct: 'many', holdLoads: true });
        const target = await p.evaluate(() => Object.keys(playlistsMeta).find(id => id !== String(activePlaylistId)));
        await p.tap(`.m-rp-tile[data-playlist="${target}"]`); await p.waitForTimeout(150);
        // The screen covers Home (and the avatar) at once; back off it during
        // the load, then open the You page: the load must not bring the
        // playlist back on top.
        await back(p, 200);
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(700);
        const held = p.__held;
        p.__load(); await p.waitForTimeout(900);
        let s = await look(p);
        check('H3 load after back + the You page opened: page on top, no playlist layer', held === 1 && s.stack === 'you' && !s.player, { s, held });
        s = await back(p);
        check('H4 one back closes the page → Home', s.modals.length === 0 && s.depth === 0, s);
        await ctx.close();
    }

    // H. Turning the phone while a Library card loads still opens it
    {
        const { ctx, p } = await open({ acct: 'many', holdLoads: true });
        const target = await p.evaluate(() => Object.keys(playlistsMeta).find(id => id !== String(activePlaylistId)));
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        await p.evaluate((id) => document.querySelector(`.record-card[data-playlist="${id}"]`).scrollIntoView({ block: 'center' }), target);
        await p.tap(`.record-card[data-playlist="${target}"]`); await p.waitForTimeout(150);
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(900);
        const held = p.__held;
        p.__load(); await p.waitForTimeout(900);
        const s = await look(p);
        const loaded = await p.evaluate(() => ({ viewedId, loading: listLoading() }));
        check('H5 rotation during the load: the playlist still opens', held === 1 && s.player && s.stack.includes('playlist:' + target) && loaded.viewedId === target && !loaded.loading, { s, held, loaded });
        await ctx.close();
    }

    // I. Jump back in plays in place; J. account sheet → settings
    {
        const { ctx, p } = await open();
        const before = await p.evaluate(() => ({ idx: currentSongIndex, radio: !!currentRadioSong }));
        await p.evaluate(() => document.querySelector('.recent-song').scrollIntoView({ block: 'center' }));
        await p.evaluate(() => { window.__played = []; const o = window.playSongSource; window.playSongSource = function (s, cue) { window.__played.push([s && s.title, cue]); }; });
        await p.tap('.recent-song:nth-child(2)'); await p.waitForTimeout(600);
        let s = await look(p);
        const played = await p.evaluate(() => window.__played);
        check('I1 Jump back in plays in place (stays on Home)', s.tab === 'home' && !s.player && s.depth === 0, { s, played, before });
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(400);
        s = await look(p);
        check('J1 avatar opens the You page as a layer', s.layer === 'you' && s.depth === 1 && s.modals.length === 0 && s.youVisible, s);
        await p.tap('#mYouPage [data-m-you="account"]'); await p.waitForTimeout(700);
        s = await look(p);
        check('J2 the Account row opens Settings on Account, over the page', s.modals.includes('settingsModal') && s.depth === 2 && s.layer === 'modal:settings' && s.settingsTab === 'account', s);
        s = await back(p);
        check('J3 back closes Settings → the You page', s.modals.length === 0 && s.depth === 1 && s.layer === 'you' && s.youVisible, s);
        await p.waitForTimeout(600);
        await p.tap('#mYouSeeAll'); await p.waitForTimeout(700);
        s = await look(p);
        check('J4 See all opens Stats over the page', s.modals.includes('statsModal') && s.depth === 2, s);
        s = await back(p);
        check('J5 back closes Stats, then the page → Home', s.modals.length === 0 && s.depth === 1 && s.youVisible, s);
        s = await back(p);
        check('J5 ...and back again → Home', s.depth === 0 && !s.youVisible && s.tab === 'home', s);
        await tapTab(p, 'library');
        await p.tap('#mLibraryNew'); await p.waitForTimeout(400);
        await p.tap('#mAddSheet [data-m-add="playlist"]'); await p.waitForTimeout(700);
        s = await look(p);
        check('J6 Library + → New playlist opens it', s.modals.includes('playlistEditModal') && !s.modals.includes('mAddSheet') && s.depth === 2, s);
        s = await back(p);
        check('J7 back closes it → Library', s.modals.length === 0 && s.depth === 1 && s.tab === 'library', s);
        check('I/J errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // K. Rotation
    {
        const { ctx, p } = await open();
        await tapTab(p, 'search');
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(900);
        let s = await look(p);
        check('K1 landscape: tab layer folded, no tab bar, no search page', s.depth === 0 && !s.tabsVisible && !s.searchVisible && s.tab === 'home', s);
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(900);
        s = await look(p);
        check('K2 back to portrait: Home, tabs visible', s.tab === 'home' && s.tabsVisible && s.depth === 0, s);
        // playlist survives rotation; back in landscape returns to crate without a dead press
        const active = await p.evaluate(() => String(activePlaylistId));
        await tapTab(p, 'library');
        await p.tap(`.record-card[data-playlist="${active}"]`); await p.waitForTimeout(900);
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(900);
        s = await look(p);
        check('K3 landscape keeps the playlist', s.player && s.stack === `tab:library,playlist:${active}`, s);
        s = await back(p, 1000);
        check('K4 landscape back → crate, bare tab folded (depth 0)', !s.player && s.depth === 0, s);
        // landscape search modal → rotate to portrait → Search tab
        await p.evaluate(() => showSearchModal()); await p.waitForTimeout(400);
        s = await look(p);
        check('K5 landscape search is the modal', s.modals.includes('searchModal') && s.depth === 1, s);
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1200);
        s = await look(p);
        check('K6 portrait again: modal closed, Search tab', !s.modals.includes('searchModal') && s.tab === 'search' && s.searchVisible && s.depth === 1, s);
        check('K errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    // L. Member welcome guard: back and rotation must not freeze; continue drops the guard
    {
        const { ctx, p } = await open({
            before: async (p) => {
                await p.route(APP, async (route) => {
                    const resp = await route.fetch();
                    let html = await resp.text();
                    html = html.replace('<!-- Settings Modal', '<div class="add-song-modal" id="memberWelcomeModal"><div class="add-song-modal-panel"><input id="memberWelcomeName"><button id="memberWelcomeContinue" onclick="finishMemberWelcome()">Continue</button></div></div><!-- Settings Modal');
                    route.fulfill({ response: resp, body: html, headers: { ...resp.headers(), 'content-type': 'text/html; charset=utf-8' } });
                });
            },
        });
        let s = await look(p);
        check('L0 welcome guard up', s.modals.includes('memberWelcomeModal') && s.layer === 'memberWelcome', s);
        const t0 = Date.now();
        s = await back(p, 700);
        check('L1 back with the card up: no freeze, card stays, guard re-armed', !s.left && s.modals.includes('memberWelcomeModal') && s.layer === 'memberWelcome' && Date.now() - t0 < 4000, s);
        await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(700);
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(700);
        s = await look(p);
        check('L2 rotation with the card up: no freeze', !s.left && s.modals.includes('memberWelcomeModal'), s);
        await p.tap('#memberWelcomeContinue'); await p.waitForTimeout(900);
        s = await look(p);
        check('L3 continue drops the guard', !s.modals.includes('memberWelcomeModal') && s.depth === 0, s);
        s = await tapTab(p, 'library');
        check('L4 tabs work after', s.tab === 'library' && s.depth === 1, s);
        await ctx.close();
    }

    // M. Landscape + desktop + app shell sanity
    {
        const land = await open({ viewport: { width: 844, height: 390 } });
        let s = await look(land.p);
        const landUi = await land.p.evaluate(() => ({ toolbar: getComputedStyle(document.querySelector('.collection-toolbar')).display, greet: getComputedStyle(document.querySelector('.greeting-text')).display, home: getComputedStyle(document.getElementById('mHomeHead')).display }));
        check('M1 landscape: full crate, no tabs/home header', !s.tabsVisible && landUi.toolbar !== 'none' && landUi.greet !== 'none' && landUi.home === 'none', { s, landUi });
        await land.ctx.close();
        const desk = await open({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
        s = await look(desk.p);
        const deskUi = await desk.p.evaluate(() => ({ tabs: getComputedStyle(document.getElementById('mTabs')).display, home: getComputedStyle(document.getElementById('mHomeHead')).display, rp: getComputedStyle(document.getElementById('mRecentPlaylists')).display, search: getComputedStyle(document.getElementById('mSearchPage')).display, greet: getComputedStyle(document.querySelector('.greeting-text')).display, dock: getComputedStyle(document.getElementById('mDock')).display }));
        // Desktop step 4 (desktop-home-check): the desktop Home heads with the
        // phone's greeting header (#mHomeHead: just #mGreeting there) instead
        // of the crate's old "My Collection" (.greeting-text). The tabs, the
        // recent-playlists row, the Search page and the dock stay phone-only.
        check('M2 desktop: no phone tabs, recent playlists, Search page or dock; the greeting heads Home', deskUi.tabs === 'none' && deskUi.home !== 'none' && deskUi.rp === 'none' && deskUi.search === 'none' && deskUi.greet === 'none' && deskUi.dock === 'none', deskUi);
        await desk.p.screenshot({ path: L.shot('tabs-shots', 'desktop.png') });
        check('M2 desktop errors', desk.p.__errs.length === 0, desk.p.__errs);
        await desk.ctx.close();
        const app = await open({ query: '?app=1' });
        const appUi = await app.p.evaluate(() => ({ cls: document.documentElement.className, tab: document.documentElement.dataset.mTab || null, tabs: getComputedStyle(document.getElementById('mTabs')).display, dock: getComputedStyle(document.getElementById('mDock')).display, toolbar: getComputedStyle(document.querySelector('.collection-toolbar')).display, greet: getComputedStyle(document.querySelector('.greeting-text')).display, home: getComputedStyle(document.getElementById('mHomeHead')).display }));
        check('M3 app shell: no tabs, no dead dock, crate intact', appUi.cls.includes('app-shell') && !appUi.tab && appUi.tabs === 'none' && appUi.dock === 'none' && appUi.toolbar !== 'none' && appUi.greet !== 'none' && appUi.home === 'none', appUi);
        await app.p.screenshot({ path: L.shot('tabs-shots', 'app-shell.png') });
        check('M3 app errors', app.p.__errs.length === 0, app.p.__errs);
        await app.ctx.close();
    }

    // M. Narrow mouse window: focusing search keeps the tab bar
    {
        const { ctx, p } = await open({ acct: 'many', viewport: { width: 500, height: 900 }, isMobile: false, hasTouch: false });
        await p.click('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(300);
        await p.click('#mSearchInput'); await p.keyboard.type('Song'); await p.waitForTimeout(700);
        const s = await look(p);
        check('M4 mouse window: tab bar stays while typing', !s.kb && s.tabsVis === 'visible', s);
        await ctx.close();
    }

    // ...on a phone, whose keyboard needs the room, both bars go until it's done
    {
        const { ctx, p } = await open({ acct: 'many' });
        await tapTab(p, 'search');
        const bars = () => p.evaluate(() => { const seen = (id) => { const e = document.getElementById(id), cs = getComputedStyle(e), r = e.getBoundingClientRect(); return cs.visibility === 'visible' && cs.display !== 'none' && r.height > 0 && r.top < innerHeight; }; return { tabs: seen('mTabs'), dock: seen('mDock') }; });
        const rest = await bars();
        await p.tap('#mSearchInput'); await p.waitForTimeout(700);
        const typing = await bars();
        await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(800);
        const done = await bars();
        check('M5 phone: the tab bar and the mini player go while typing, and come back after', rest.tabs && rest.dock && !typing.tabs && !typing.dock && done.tabs && done.dock, { rest, typing, done });
        await ctx.close();
    }

    // N. The status bar (safe-area top inset)
    {
        const { ctx, p } = await open({
            acct: 'many',
            viewport: { width: 393, height: 852 },
            before: async (p, ctx) => { const c = await ctx.newCDPSession(p); await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } }).catch(e => { p.__noInset = e.message; }); },
        });
        const home = await p.evaluate(() => document.getElementById('mGreeting').getBoundingClientRect().top);
        await p.tap('#mTabs .m-tab[data-tab="library"]'); await p.waitForTimeout(400);
        const lib = await p.evaluate(() => ({ title: document.querySelector('#mLibraryHead .m-tab-title').getBoundingClientRect().top, chips: document.querySelector('.collection-toolbar').getBoundingClientRect().top, plus: document.getElementById('mLibraryNew').getBoundingClientRect().bottom }));
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(400);
        const srch = await p.evaluate(() => document.querySelector('#mSearchPage .m-tab-title').getBoundingClientRect().top);
        await p.tap('#mSearchInput'); await p.keyboard.type('Song'); await p.waitForTimeout(900);
        await p.evaluate(() => { document.activeElement.blur(); document.getElementById('mSearchPage').scrollTop = 600; }); await p.waitForTimeout(300);
        const field = await p.evaluate(() => document.querySelector('#mSearchPage .m-search-field').getBoundingClientRect().top);
        const inset = await p.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top)'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; });
        check('N1 Library title level with Home, clear of the chips', Math.abs(lib.title - home) < 2 && (lib.chips === 0 || lib.plus <= lib.chips + 1), { home, lib, inset, noInset: p.__noInset });
        check('N2 Search title level with Home', Math.abs(srch - home) < 2, { home, srch });
        check('N3 sticky field below the status bar', field >= inset, { field, inset });
        await ctx.close();
    }

    // O. Back with the find field focused leaves the tab bar visible; no focusable ghost controls
    {
        const { ctx, p } = await open({ acct: 'many' });
        const ghosts = await p.evaluate(() => [...document.querySelectorAll('#musicSidebar button, #musicSidebar input')].filter(el => getComputedStyle(el).visibility !== 'hidden').length);
        check('O1 inactive sidebar controls are hidden', ghosts === 0, ghosts);
        const active = await p.evaluate(() => String(activePlaylistId));
        await p.tap(`.m-rp-tile[data-playlist="${active}"]`); await p.waitForTimeout(900);
        await p.tap('#mPlFind'); await p.keyboard.type('a'); await p.waitForTimeout(300);
        let s = await back(p, 900);
        const findShut = await p.evaluate(() => !document.getElementById('musicSidebar').classList.contains('m-find-open') && document.getElementById('mFilterInput').value === '');
        check('O2 back closes find first (cleared, keyboard flag off)', s.player && !s.kb && findShut, { s, findShut });
        s = await back(p, 900);
        check('O3 then back closes the playlist: tab bar back', !s.player && !s.kb && s.tabsVis === 'visible', s);
        await p.evaluate(() => { document.getElementById('mFilterInput').value = ''; document.getElementById('mFilterInput').dispatchEvent(new Event('input')); });
        const pad = await p.evaluate(() => getComputedStyle(document.getElementById('roomCenter')).scrollPaddingBottom);
        check('O4 scroll-padding keeps focus clear of the bars', parseFloat(pad) >= 120, pad);
        // The You page takes focus; its back button returns it to the avatar
        await p.tap('#mAvatarBtn'); await p.waitForTimeout(400);
        s = await look(p);
        check('O5 the You page takes focus (its back button)', s.active === 'mYouBack', s);
        await p.tap('#mYouBack'); await p.waitForTimeout(700);
        s = await look(p);
        check('O6 its back button closes it, focus back on the avatar', s.modals.length === 0 && s.depth === 0 && s.active === 'mAvatarBtn', s);
        // Live status
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(300);
        await p.tap('#mSearchInput'); await p.keyboard.type('zzqqxx'); await p.waitForTimeout(900);
        const st = await p.evaluate(() => document.getElementById('mSearchStatus').textContent);
        check('O7 search status announced', st === 'No songs found', st);
        check('O errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    await b.close();
    const failed = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
