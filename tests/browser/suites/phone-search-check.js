// The phone's Search tab.
//   H. The empty field: your playlists.
//   S. Library hits first, then YouTube's; a tap acts on the row it shows
//      even with a newer search on its way; focus stays put; looks.
//   P. A library hit plays in place; its chip opens the playlist.
//   Y. YouTube hits: preview, + (Add to playlist), preview and + in either
//      order, shuffle, an empty playlist, a busy YouTube.
//   K. Links: YouTube, Spotify, mixes, live, YouTube Music.
//   R. Recent searches.
//   T. The playlist tiles.
//   N. What screen readers are told.
//   W. A song added to an empty playlist while an older track still plays:
//      it waits, and Play, Next, a tap or the old track's end start it.
const L = require('../lib');
const APP = L.APP;
const results = [];
const check = (name, ok, info) => results.push({ name, ok: !!ok, info });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const YT = [
    { videoId: 'aaaaaaaaaa1', title: 'Band One - Great Song (Official Video)', channel: 'Band One', thumbnail: 'https://i.ytimg.com/vi/aaaaaaaaaa1/hqdefault.jpg' },
    { videoId: 'bbbbbbbbbb2', title: 'Another Tune', channel: 'Someone', thumbnail: 'https://i.ytimg.com/vi/bbbbbbbbbb2/hqdefault.jpg' },
];
const ytFor = (q) => [0, 1].map(i => ({ videoId: (q.replace(/\W/g, '') + i + 'xxxxxxxxxxx').slice(0, 11), title: `${q} ${i ? 'Two' : 'One'}`, channel: 'Chan', thumbnail: '' }));

(async () => {
    const b = await L.launch();
    // YouTube answers with ytResults, or two songs named after the search
    async function open(opts = {}) {
        const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: L.state(opts.acct || 'many') });
        const p = await ctx.newPage();
        p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
        p.__posts = []; p.__yt = []; p.__opts = opts;
        await p.route(/youtube\.com|sdk\.scdn|spotify\.com/, r => r.abort());
        await p.route('**/search-youtube', async (route) => {
            const o = p.__opts;
            const q = JSON.parse(route.request().postData() || '{}').query;
            p.__yt.push(q);
            if (o.offline) return route.abort();
            if (o.ytDelay) await sleep(o.ytDelay);
            if (o.yt === 'limited') return route.fulfill({ contentType: 'application/json', body: '{"success":false,"rateLimited":true}' });
            if (o.yt === 'error') return route.fulfill({ contentType: 'application/json', body: '{"success":false,"error":"Failed to fetch YouTube results"}' });
            if (o.yt === 'none') return route.fulfill({ contentType: 'application/json', body: '{"success":true,"results":[]}' });
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, results: o.ytResults || ytFor(q) }) });
        });
        await p.route('**/save-music', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            p.__posts.push(body);
            if (body.action === 'searchLibrary' && p.__opts.offline) return route.abort();
            if (body.action === 'searchLibrary' && p.__opts.libDelayFor === body.q) {
                await sleep(p.__opts.libDelayMs || 1200);
                return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, results: [{ title: body.q + ' (library)', artist: 'Artist', cover: '', youtube_id: 'libhitxxxxx', playlistSlug: 'favorites', playlistName: 'Favorites', playlistColor: '#d4a574', position: 0 }] }) });
            }
            if (body.action === 'addBatch') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, added: 1, skipped: 0 }) });
            if (['recordPlay', 'switch', 'delete'].includes(body.action)) return route.fulfill({ contentType: 'application/json', body: '{"success":true,"newIndex":0}' });
            return route.continue();
        });
        await p.addInitScript((recent) => { try { if (recent) localStorage.setItem('mRecentSearches', JSON.stringify(recent)); else localStorage.removeItem('mRecentSearches'); sessionStorage.removeItem('mSearchQuery'); } catch (e) {} }, opts.recent || null);
        await p.goto(APP); await p.waitForTimeout(1200);
        await p.evaluate((stub) => {
            window.__radio = []; window.__played = []; window.__cued = [];
            if (stub) window.playRadioSong = function (s) { window.__radio.push(s && s.title); };
            window.playSongSource = function (s, cue) { noteSongRequest(s, !cue); (cue ? window.__cued : window.__played).push(s && s.title); };
        }, opts.stubRadio !== false);
        await p.tap('#mTabs .m-tab[data-tab="search"]'); await p.waitForTimeout(400);
        return { ctx, p };
    }
    const look = (p) => p.evaluate(() => ({ tab: document.documentElement.dataset.mTab, layer: history.state && history.state.mLayer, player: document.getElementById('musicPlayerView').classList.contains('active'), modals: [...document.querySelectorAll('.add-song-modal.active')].map(m => m.id) }));
    const toast = (p) => p.evaluate(() => (document.querySelector('.m-toast') || {}).textContent || null);
    const type = async (p, q, wait = 1200) => { await p.fill('#mSearchInput', q); await p.dispatchEvent('#mSearchInput', 'input'); await p.waitForTimeout(wait); };
    const status = (p) => p.evaluate(() => document.getElementById('mSearchStatus').textContent);
    const pickActive = async (p) => { await p.tap(`#mAddToSheet [data-addto="${await p.evaluate(() => String(activePlaylistId))}"]`); await p.waitForTimeout(900); };

    {
        const { ctx, p } = await open({ ytResults: YT });
        const home = await p.evaluate(() => ({ recent: !!document.querySelector('.m-recent-list'), tiles: document.querySelectorAll('#mSearchResults .m-rp-tile').length, heads: [...document.querySelectorAll('#mSearchResults .m-search-heading')].map(h => h.textContent) }));
        check('H1 empty field: your playlists (no recents yet)', !home.recent && home.tiles > 0 && home.heads.includes('Your playlists'), home);
        // library + YouTube sections
        await type(p, 'Song 1');
        const secs = await p.evaluate(() => ({ heads: [...document.querySelectorAll('#mSearchResults .m-search-heading')].map(h => h.textContent), lib: document.querySelectorAll('#mSearchResults [data-lib]').length, yt: document.querySelectorAll('#mSearchResults [data-yt]').length, crop: getComputedStyle(document.querySelector('#mSearchResults [data-yt] img')).transform !== 'none' }));
        check('S1 library first, then From YouTube (cropped thumbs)', secs.heads[0] === 'In your library' && secs.heads.includes('From YouTube') && secs.lib > 0 && secs.yt === 2 && secs.crop && p.__yt.length === 1, { secs, yt: p.__yt });
        // play in place
        const target = await p.evaluate(() => { const i = [...document.querySelectorAll('#mSearchResults [data-open] .search-result-pl')].findIndex(e => e.textContent === playlistsMeta[activePlaylistId].name); return i; });
        await p.tap(`#mSearchResults [data-lib="${target}"]`); await p.waitForTimeout(700);
        let s = await look(p);
        const played = await p.evaluate(() => ({ played: window.__played, radio: window.__radio }));
        check('P1 a library hit plays right here (no playlist opened)', s.tab === 'search' && !s.player && s.layer === 'tab' && (played.played.length + played.radio.length) === 1, { s, played });
        // chip opens the playlist
        await p.tap(`#mSearchResults [data-open="${target}"]`); await p.waitForTimeout(1200);
        s = await look(p);
        check('P2 the playlist chip opens its playlist', s.player && s.layer === 'playlist', s);
        await p.evaluate(() => history.back()); await p.waitForTimeout(700);
        // YouTube preview and add
        await p.tap('#mSearchResults [data-yt="0"]'); await p.waitForTimeout(500);
        const radio = await p.evaluate(() => window.__radio.slice());
        check('Y1 a YouTube hit previews in place', radio.includes('Great Song'), radio);
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        s = await look(p);
        const rows = await p.evaluate(() => [...document.querySelectorAll('#mAddToSheet [data-addto]')].map(r => r.dataset.addto));
        check('Y2 + opens "Add to playlist" (a back step) with every playlist', s.modals.includes('mAddToSheet') && s.layer === 'modal:addTo' && rows.length > 3, { s, rows });
        const n0 = await p.evaluate(() => songsData.length);
        await p.tap(`#mAddToSheet [data-addto="${await p.evaluate(() => String(activePlaylistId))}"]`); await p.waitForTimeout(900);
        const add = p.__posts.filter(x => x.action === 'addBatch');
        const n1 = await p.evaluate(() => songsData.length);
        const t = await toast(p);
        s = await look(p);
        check('Y3 picking a playlist adds the song there (and to the list on screen)', add.length === 1 && add[0].songs[0].youtube_id === 'aaaaaaaaaa1' && add[0].songs[0].title === 'Great Song' && add[0].playlist && n1 === n0 + 1 && t && t.startsWith('Added to') && !s.modals.length, { add, n0, n1, t });
        // recent searches
        await p.focus('#mSearchInput'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
        await type(p, '');
        const rec = await p.evaluate(() => [...document.querySelectorAll('.m-recent-q span')].map(e => e.textContent));
        check('R1 the search is remembered', rec[0] === 'Song 1', rec);
        await p.tap('.m-recent-q'); await p.waitForTimeout(1200);
        const v = await p.evaluate(() => document.getElementById('mSearchInput').value);
        check('R2 tapping a recent search runs it', v === 'Song 1', v);
        await type(p, '');
        await p.tap('.m-recent-x'); await p.waitForTimeout(300);
        const rec2 = await p.evaluate(() => document.querySelectorAll('.m-recent-q').length);
        check('R3 × removes a recent search', rec2 === 0, rec2);
        // tiles
        await p.tap('#mSearchResults .m-rp-tile[data-playlist="favorites"]').catch(() => {}); await p.waitForTimeout(1200);
        s = await look(p);
        check('T1 a playlist tile opens it over Search', s.player && s.layer === 'playlist' && s.tab === 'search', s);
        await p.evaluate(() => history.back()); await p.waitForTimeout(700);
        check('S errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // a tap acts on the row it shows, even with a newer query in flight
    {
        const { ctx, p } = await open({ libDelayFor: 'bravo', libDelayMs: 4000 });
        await type(p, 'alpha', 1500);
        await type(p, 'bravo', 900); // YouTube for bravo is in, the library isn't
        const shown = await p.evaluate(() => document.querySelector('#mSearchResults [data-yt="0"] .search-result-title').textContent);
        await p.tap('#mSearchResults [data-yt="0"]'); await p.waitForTimeout(300);
        const radio = await p.evaluate(() => window.__radio.slice());
        check('S2 the tapped row plays what it shows', shown === 'alpha One' && radio[0] === 'alpha One', { shown, radio });
        await p.waitForFunction(() => /bravo/.test((document.querySelector('#mSearchResults [data-yt="0"] .search-result-title') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
        const now = await p.evaluate(() => document.querySelector('#mSearchResults [data-yt="0"] .search-result-title').textContent);
        check('S3 then the new query shows', now === 'bravo One', now);
        await ctx.close();
    }
    // focus on a library row survives YouTube's loading and answer
    {
        const { ctx, p } = await open({ ytDelay: 1500 });
        await type(p, 'Song 1', 0);
        await p.waitForSelector('#mSearchResults [data-lib="0"]');
        await p.evaluate(() => { const el = document.querySelector('#mSearchResults [data-lib="0"]'); el.dataset.mark = 'x'; el.focus(); });
        await p.waitForTimeout(2300);
        const f = await p.evaluate(() => ({ mark: document.activeElement.dataset && document.activeElement.dataset.mark, yt: document.querySelectorAll('#mSearchResults [data-yt]').length, st: document.getElementById('mSearchStatus').textContent }));
        check('S4 focus stays on the library row while YouTube loads and answers', f.mark === 'x' && f.yt === 2, f);
        check('S5 then "2 more from YouTube" is announced', f.st === '2 more from YouTube', f.st);
        // the add sheet hands focus back to its +
        await p.focus('#mSearchResults [data-add="1"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
        const inSheet = await p.evaluate(() => !!document.activeElement.closest('#mAddToSheet'));
        await p.click('#mAddToSheet .add-song-modal-close'); await p.waitForTimeout(500);
        const back = await p.evaluate(() => document.activeElement.dataset && document.activeElement.dataset.add);
        await p.focus('#mSearchResults [data-add="0"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
        await p.keyboard.press('Enter'); await p.waitForTimeout(900); // picks the first playlist
        const back2 = await p.evaluate(() => ({ add: document.activeElement.dataset && document.activeElement.dataset.add, layer: history.state && history.state.mLayer }));
        check('Y8 closing Add to playlist returns focus to its +', inSheet && back === '1' && back2.add === '0' && back2.layer === 'tab', { inSheet, back, back2 });
        await ctx.close();
    }
    // No connection: neither search answers
    {
        const { ctx, p } = await open({ offline: true });
        await type(p, 'Song 2', 2500);
        const s = { text: await p.evaluate(() => document.getElementById('mSearchResults').innerText), said: await status(p) };
        p.__opts.offline = false;
        await type(p, 'Song 1', 1500);
        const later = await p.evaluate(() => document.querySelectorAll('#mSearchResults .m-sr-lib [data-lib], #mSearchResults .m-sr-lib button').length);
        check('N5 with no connection Search says it failed and keeps nothing waiting; with one again it works', /Search failed\. Check your connection/.test(s.text) && !/Searching/.test(s.text) && s.said === 'Search failed' && later > 0, { s, later });
        await ctx.close();
    }
    // YouTube rate-limited
    {
        const { ctx, p } = await open({ yt: 'limited' });
        await type(p, 'Song 2');
        await p.waitForFunction(() => !/Searching YouTube/.test(document.getElementById('mSearchResults').textContent), null, { timeout: 8000 }).catch(() => {});
        const txt = await p.evaluate(() => document.getElementById('mSearchResults').textContent);
        check('Y4 a rate-limited YouTube search says so', /too fast/.test(txt), txt.slice(-80));
        await ctx.close();
    }
    // preview, then add to the open playlist: no live + left on the preview
    {
        const { ctx, p } = await open({ stubRadio: false });
        await type(p, 'Refute Tune');
        await p.tap('#mSearchResults [data-yt="0"]'); await p.waitForTimeout(600);
        const before = await p.evaluate(() => ({ radio: currentRadioSong && currentRadioSong.youtube_id, saved: currentRadioSongSaved }));
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        await pickActive(p);
        const after = await p.evaluate(() => { const btn = document.querySelector('#songList .radio-song-item .song-save-btn'); return { saved: currentRadioSongSaved, btnDisabled: btn ? btn.disabled : null, copies: songsData.filter(s => s.youtube_id === currentRadioSong.youtube_id).length }; });
        check('Y5 preview then add: the preview counts as saved (✓, no second +)', before.radio && before.saved === false && after.saved === true && after.btnDisabled === true && after.copies === 1, { before, after });
        check('Y5 errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // + first, then preview: plays the listed copy, no radio row with a +
    {
        const { ctx, p } = await open();
        await type(p, 'Order Test');
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        await pickActive(p);
        await p.tap('#mSearchResults [data-yt="0"]'); await p.waitForTimeout(900);
        const g = await p.evaluate(() => ({ radio: window.__radio.slice(), played: window.__played.slice(), idx: currentSongIndex, last: songsData.length - 1 }));
        check('Y10 add, then tap the same YouTube row: it plays from the playlist (no preview copy)', g.radio.length === 0 && g.played.includes('Order Test One') && g.idx === g.last, g);
        await ctx.close();
    }
    // shuffle picks up the added song
    {
        const { ctx, p } = await open();
        await p.evaluate(() => { shuffleMode = 'on'; buildShuffleQueue(); });
        await type(p, 'Shuffle Add');
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        await pickActive(p);
        const q = await p.evaluate(() => ({ idx: songsData.length - 1, inQueue: shuffleQueue.includes(songsData.length - 1) || currentSongIndex === songsData.length - 1 }));
        check('Y6 with shuffle on, the added song joins the shuffle queue', q.inQueue, q);
        await p.evaluate(() => { shuffleMode = 'off'; });
        await ctx.close();
    }
    // an empty active playlist cues the added song
    {
        const { ctx, p } = await open({ acct: 'demo' });
        const pre = await p.evaluate(() => ({ n: songsData.length, active: activePlaylistId }));
        await type(p, 'First Song');
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        await pickActive(p);
        const post = await p.evaluate(() => ({ n: songsData.length, idx: currentSongIndex, cued: window.__cued.slice() }));
        check('Y7 adding to an empty active playlist cues the song', pre.n === 0 && post.n === 1 && post.idx === 0 && post.cued.includes('First Song One'), { pre, post });
        await ctx.close();
    }
    // a long unbroken title wraps in the add sheet
    {
        const { ctx, p } = await open();
        await p.evaluate(() => window.mShowAddToSheet({ title: '#music#viral#trending#fyp#song#love#explore#foryou#newmusic#hits', artist: '', youtube_id: 'aaaaaaaaaa1' }));
        await p.waitForTimeout(400);
        const w = await p.evaluate(() => { const el = document.querySelector('#mAddToSheet .m-addto-song'); const panel = el.closest('.add-song-modal-panel'); return { sw: el.scrollWidth, cw: el.clientWidth, psw: panel.scrollWidth, pcw: panel.clientWidth }; });
        check('Y9 a long unbroken title wraps inside the add sheet', w.sw <= w.cw + 1 && w.psw <= w.pcw + 1, w);
        check('Y9 errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // links
    {
        const { ctx, p } = await open();
        await p.evaluate(() => { window.__fetchYt = 0; window.fetchYoutubePlaylist = () => { window.__fetchYt++; }; window.__fetchSp = 0; window.fetchSpotifyPlaylistUrl = () => { window.__fetchSp++; }; });
        const url = 'https://www.youtube.com/playlist?list=PLabc123';
        await type(p, url);
        const lrows = await p.evaluate(() => [...document.querySelectorAll('.m-search-link')].map(r => r.dataset.link));
        await p.tap('.m-search-link[data-link="import-yt"]'); await p.waitForTimeout(600);
        const imp = await p.evaluate(() => ({ modal: document.getElementById('spotifyImportModal').classList.contains('active'), tab: document.querySelector('#importTabs .import-tab.active').dataset.tab, url: document.getElementById('youtubeImportUrl').value, fetched: window.__fetchYt }));
        check('K1 a YouTube playlist link imports (sheet filled and fetching)', JSON.stringify(lrows) === '["import-yt"]' && imp.modal && imp.tab === 'youtube' && imp.url === url && imp.fetched === 1 && p.__yt.length === 0, { lrows, imp });
        await p.evaluate(() => history.back()); await p.waitForTimeout(600);
        const vid = 'https://youtu.be/aaaaaaaaaa1';
        await type(p, vid);
        await p.tap('.m-search-link[data-link="add-song"]'); await p.waitForTimeout(700);
        const addv = await p.evaluate(() => ({ modal: document.getElementById('addSongModal').classList.contains('active'), v: document.getElementById('addSongSearch').value }));
        check('K2 a YouTube video link opens Add song with it filled in', addv.modal && addv.v === vid, addv);
        await p.evaluate(() => history.back()); await p.waitForTimeout(600);
        await type(p, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
        if (await p.evaluate(() => spotifyOn)) {
            await p.tap('.m-search-link[data-link="import-sp"]'); await p.waitForTimeout(600);
            const sp = await p.evaluate(() => ({ tab: document.querySelector('#importTabs .import-tab.active').dataset.tab, fetched: window.__fetchSp }));
            check('K3 a Spotify playlist link imports via the Spotify tab', sp.tab === 'spotify' && sp.fetched === 1, sp);
            await p.evaluate(() => history.back()); await p.waitForTimeout(600);
        } else {
            const sp = await p.evaluate(() => ({ rows: document.querySelectorAll('.m-search-link').length, text: document.getElementById('mSearchResults').textContent }));
            check('K3 a Spotify playlist link (no Spotify on this server) says to paste the songs', sp.rows === 0 && /can’t be imported here/.test(sp.text), sp);
        }
        const kinds = {};
        for (const [name, u] of Object.entries({
            spTrack: 'https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=xyz',
            spAlbum: 'https://open.spotify.com/intl-de/album/4aawyAB9vmqN3uQ7FjRGTy?si=abc',
            spArtist: 'https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF',
            live: 'https://www.youtube.com/live/jfKfPfyJRdk?si=abc',
            mixVideo: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ&start_radio=1',
            mixOnly: 'https://www.youtube.com/playlist?list=RDdQw4w9WgXcQ',
            both: 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123',
            short: 'https://youtube.com/shorts/dQw4w9WgXcQ?feature=share',
        })) {
            await p.fill('#mSearchInput', u); await p.dispatchEvent('#mSearchInput', 'input'); await p.waitForTimeout(150);
            kinds[name] = await p.evaluate(() => ({ rows: [...document.querySelectorAll('.m-search-link')].map(r => r.dataset.link).join(','), hint: (document.querySelector('#mSearchResults .m-search-hint') || {}).textContent || '' }));
        }
        check('K4 a Spotify song link offers Add this song', kinds.spTrack.rows === 'add-song', kinds.spTrack);
        check('K5 a Spotify album link says albums can’t be imported (no import row)', kinds.spAlbum.rows === '' && /albums can.t be imported/.test(kinds.spAlbum.hint), kinds.spAlbum);
        check('K6 other Spotify links explain what works', kinds.spArtist.rows === '' && /playlist or song link/.test(kinds.spArtist.hint), kinds.spArtist);
        check('K7 YouTube live and shorts links add the song', kinds.live.rows === 'add-song' && kinds.short.rows === 'add-song', { live: kinds.live, short: kinds.short });
        check('K8 a Mix link only offers the song; a bare Mix explains', kinds.mixVideo.rows === 'add-song' && kinds.mixOnly.rows === '' && /Mixes can.t be imported/.test(kinds.mixOnly.hint), { a: kinds.mixVideo, b: kinds.mixOnly });
        check('K9 a video in a playlist offers both', kinds.both.rows === 'import-yt,add-song', kinds.both);
        const ids = await p.evaluate(() => ({ live: extractYoutubeId('https://www.youtube.com/live/jfKfPfyJRdk?si=abc'), sp: extractSpotifyId('https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=xyz') }));
        check('K10 Add song reads live and intl links', ids.live === 'jfKfPfyJRdk' && ids.sp === '4uLU6hMCjMI75M1A2tKUQC', ids);
        await ctx.close();
    }
    // a radio pick already in the list; more kinds of links
    {
        const { ctx, p } = await open({ stubRadio: false });
        const saved = await p.evaluate(async () => { await playRadioSong(Object.assign({}, songsData[1])); return { saved: currentRadioSongSaved, btn: (document.querySelector('#songList .radio-song-item .song-save-btn') || {}).disabled }; });
        check('Y11 a radio pick that is already in the list shows ✓, not +', saved.saved === true && saved.btn === true, saved);
        const ids = await p.evaluate(() => ({ mp3: extractYoutubeId('https://media.example.org/live/sundayservice_2024.mp3'), live: extractYoutubeId('https://www.youtube.com/live/jfKfPfyJRdk?si=abc'), olive: extractYoutubeId('https://cdn.example.com/olive/abcdefghijklmnop.mp3') }));
        check('K11 /live/ in an audio link is not a YouTube id; YouTube live still is', ids.mp3 === '' && ids.olive === '' && ids.live === 'jfKfPfyJRdk', ids);
        await p.fill('#mSearchInput', 'https://music.youtube.com/playlist?list=RDCLAK5uy_k5DxhF_abcdefg&si=x'); await p.dispatchEvent('#mSearchInput', 'input'); await p.waitForTimeout(200);
        const rows = await p.evaluate(() => [...document.querySelectorAll('.m-search-link')].map(r => r.dataset.link).join(','));
        await p.fill('#mSearchInput', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDCLAK5uy_k5DxhF_abcdefg'); await p.dispatchEvent('#mSearchInput', 'input'); await p.waitForTimeout(200);
        const rows2 = await p.evaluate(() => [...document.querySelectorAll('.m-search-link')].map(r => r.dataset.link).join(','));
        check('K12 YouTube Music curated playlists (RDCLAK…) can be imported', rows === 'import-yt' && rows2 === 'import-yt,add-song', { rows, rows2 });
        await ctx.close();
    }
    // clearing recents doesn't pop the keyboard
    {
        const { ctx, p } = await open({ recent: ['queen', 'daft punk'] });
        await p.tap('.m-recent-x'); await p.waitForTimeout(300);
        const one = await p.evaluate(() => ({ left: document.querySelectorAll('.m-recent-q').length, active: document.activeElement.className }));
        await p.tap('#mSearchResults [data-clear-recent]'); await p.waitForTimeout(400);
        const f = await p.evaluate(() => ({ active: document.activeElement.id, kb: document.body.classList.contains('m-kb'), left: document.querySelectorAll('.m-recent-q').length }));
        check('R4 × moves to the next ×; Clear parks focus in the results (no keyboard)', one.left === 1 && one.active === 'm-recent-x' && f.active === 'mSearchResults' && !f.kb && f.left === 0, { one, f });
        // tiles follow a rename
        const renamed = await p.evaluate(() => { const id = String(activePlaylistId); const old = playlistsMeta[id].name; playlistsMeta[id].name = 'Renamed RV8'; updateCrateRecords(); const t = document.querySelector(`#mSearchResults .m-rp-tile[data-playlist="${id}"]`).textContent.trim(); playlistsMeta[id].name = old; updateCrateRecords(); return t; });
        check('T2 the playlist tiles follow a rename', renamed === 'Renamed RV8', renamed);
        await ctx.close();
    }
    // removing a recent search moves to the next ×
    {
        const { ctx, p } = await open({ recent: ['alpha one', 'bravo two', 'charlie three'] });
        await p.tap('.m-recent-x[data-recent-x="1"]'); await p.waitForTimeout(300);
        const f = await p.evaluate(() => ({ x: document.activeElement.dataset.recentX, label: document.activeElement.getAttribute('aria-label') }));
        check('R5 removing the 2nd recent search focuses the next ×', f.x === '1' && /charlie three/.test(f.label), f);
        check('R errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }
    // announcements
    {
        const { ctx, p } = await open({ yt: 'none' });
        await type(p, 'zzqqxx');
        const none = await status(p);
        p.__opts = { yt: 'limited' };
        await type(p, 'Song 2');
        const lim = await status(p);
        const limText = await p.evaluate(() => document.querySelector('#mSearchResults .m-sr-yt').textContent);
        p.__opts = { yt: 'error' };
        await type(p, 'Song 3');
        const err = await status(p);
        p.__opts = {};
        await type(p, 'Song 4');
        await type(p, 'Song 5');
        await type(p, 'Song 4'); // from the cache
        const cached = await status(p);
        check('N1 nothing anywhere: "No songs found"', none === 'No songs found', none);
        check('N2 rate-limited and failed YouTube searches are announced', /busy/.test(lim) && /too fast/.test(limText) && err === 'YouTube search failed', { lim, err });
        check('N3 cached YouTube results are announced too', cached === '2 more from YouTube', cached);
        // fonts and spacing
        const css = await p.evaluate(() => ({ chip: getComputedStyle(document.querySelector('#mSearchResults .m-sr-open')).fontFamily, ytGap: parseFloat(getComputedStyle(document.querySelector('#mSearchResults .m-sr-yt .m-search-section')).marginTop), chipW: document.querySelector('#mSearchResults .m-sr-open').getBoundingClientRect().width }));
        check('S6 the playlist chip uses the app font, YouTube heading spaced, chip ≥ 44px', /Inter/.test(css.chip) && css.ytGap >= 18 && css.chipW >= 44, css);
        await ctx.close();
    }
    // YouTube from the cache before a slow library: one line with both counts
    {
        const { ctx, p } = await open();
        await type(p, 'Song 1');
        await type(p, 'Song 2');
        p.__opts = { libDelayFor: 'Song 1' };
        await type(p, 'Song 1', 0);
        await p.waitForFunction(() => /in your library/.test(document.getElementById('mSearchStatus').textContent), null, { timeout: 8000 }).catch(() => {});
        const st = await status(p);
        check('N4 YouTube first, then the library: both counts are announced', /songs? in your library\. 2 more from YouTube$/.test(st), st);
        await ctx.close();
    }
    // an add into an empty playlist doesn't cut off music still playing,
    // and the added song still starts (tap, Next, the old track ending)
    const leftover = async (p, title, mutate) => {
        await p.evaluate(() => { document.getElementById('vinyl').classList.add('playing'); lastRequestedSong = { youtube_id: 'oldtrackxxx', title: 'Old Track' }; });
        await type(p, title);
        if (mutate) await p.evaluate(mutate);
        await p.tap('#mSearchResults [data-add="0"]'); await p.waitForTimeout(500);
        await pickActive(p);
    };
    {
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Keep Playing');
        const g = await p.evaluate(() => ({ n: songsData.length, cued: window.__cued.slice(), idx: currentSongIndex, started: currentRowStarted() }));
        check('W1 adding to an empty playlist while music plays: no cue (the music goes on)', g.n === 1 && g.cued.length === 0 && g.idx === 0 && g.started === false, g);
        const next = await p.evaluate(async () => { nextSong(); await new Promise(r => setTimeout(r, 1500)); return { played: window.__played.slice(), idx: currentSongIndex }; });
        check('W2 then Next starts the added song', next.played.includes('Keep Playing One') && next.idx === 0, next);
        await ctx.close();
    }
    {
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Row Tap');
        const tap = await p.evaluate(async () => { switchSong(0); await new Promise(r => setTimeout(r, 1500)); return { played: window.__played.slice() }; });
        check('W3 ...and so does tapping its row', tap.played.includes('Row Tap One'), tap);
        await ctx.close();
    }
    {
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Paused Old');
        const t = await p.evaluate(async () => {
            const calls = [];
            const stub = { _s: 2, loadVideoById(id) { calls.push('load ' + id); }, playVideo() { calls.push('play'); }, pauseVideo() { calls.push('pause'); }, cueVideoById() {}, seekTo() {}, setVolume() {}, getPlayerState() { return this._s; }, getCurrentTime() { return 0; }, getDuration() { return 200; } };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
            toggleMusic();
            await new Promise(r => setTimeout(r, 1800));
            const first = { calls: calls.slice(), played: window.__played.slice(), title: (document.querySelector('.song-title') || {}).textContent, unloaded: currentRowUnloaded };
            stub._s = 2; toggleMusic(); // its own song now: a pause/play resumes
            return { first, then: calls.slice(first.calls.length) };
        });
        check('W4 the old track paused: Play starts the added song (screen updated); after that, Play resumes', t.first.played.includes('Paused Old One') && !t.first.calls.includes('play') && t.first.title === 'Paused Old One' && t.first.unloaded === false && t.then[0] === 'play', t);
        await ctx.close();
    }
    {
        // several songs added under the old track: its end, Next and Previous start the first
        for (const how of ['end', 'next', 'prev']) {
            const { ctx, p } = await open({ acct: 'demo' });
            await leftover(p, 'Multi ' + how);
            await p.tap('#mSearchResults [data-add="1"]'); await p.waitForTimeout(500);
            await pickActive(p);
            const r = await p.evaluate(async (how) => { loopMode = 'off'; shuffleMode = 'off'; if (how === 'end') playNextByLoop(); else if (how === 'next') nextSong(); else prevSong(); await new Promise(r => setTimeout(r, 1500)); return { n: songsData.length, played: window.__played.slice(), idx: currentSongIndex }; }, how);
            check(`W5 two songs added under the old track: ${how} starts the first`, r.n === 2 && r.played[0] === `Multi ${how} One` && r.idx === 0, r);
            await ctx.close();
        }
    }
    {
        // hearing the added song from Search: the full switch (screen updated)
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Hear It');
        await p.tap('#mSearchResults [data-yt="0"]'); await p.waitForTimeout(1800);
        const h = await p.evaluate(() => ({ played: window.__played.slice(), radio: window.__radio.slice(), title: (document.querySelector('.song-title') || {}).textContent, unloaded: currentRowUnloaded }));
        check('W6 tapping the added song in Search plays it with the screen updated', h.played.includes('Hear It One') && h.radio.length === 0 && h.title === 'Hear It One' && h.unloaded === false, h);
        await ctx.close();
    }
    {
        // removing the waiting song leaves the old track alone; Pause pauses the old track
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Undo Me');
        const d = await p.evaluate(async () => {
            const calls = [];
            const stub = { _s: 1, loadVideoById(id) { calls.push('load ' + id); }, playVideo() { calls.push('play'); }, pauseVideo() { calls.push('pause'); }, cueVideoById(id) { calls.push('cue ' + id); }, seekTo() {}, setVolume() {}, getPlayerState() { return this._s; }, getCurrentTime() { return 0; }, getDuration() { return 200; } };
            ytPlayer = ytPlayerReal = stub; ytPlayerReady = true;
            let activated = 0; const origAct = window.activatePlayerForSong; window.activatePlayerForSong = function () { activated++; return origAct.apply(this, arguments); };
            toggleMusic(); // the old track is PLAYING: Pause pauses it, nothing else
            const pause = { calls: calls.slice(), played: window.__played.slice(), activated };
            stub._s = 1;
            await deleteSong(0, { skipConfirm: true });
            return { pause, afterDelete: calls.slice(pause.calls.length), n: songsData.length, unloaded: currentRowUnloaded };
        });
        check('W7 Pause with the added song waiting pauses the old track (same engine, no new song)', d.pause.calls.length === 1 && d.pause.calls[0] === 'pause' && d.pause.played.length === 0 && d.pause.activated === 0, d.pause);
        check('W8 removing the waiting song leaves the old track playing', d.n === 0 && d.afterDelete.length === 0 && d.unloaded === false, d);
        await ctx.close();
    }
    {
        // add A (waits), then the playing track itself, then remove A: the track is current and started
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Remove A');
        const k = await p.evaluate(async () => {
            songsData.push({ youtube_id: 'oldtrackxxx', title: 'Old Track', artist: '' }); rebuildSongList();
            const before = currentRowUnloaded;
            await deleteSong(0, { skipConfirm: true });
            return { before, after: currentRowUnloaded, cur: songsData[currentSongIndex] && songsData[currentSongIndex].title };
        });
        check('W9 removing the waiting row so the playing track becomes current: it counts as started', k.before === true && k.after === false && k.cur === 'Old Track', k);
        await ctx.close();
    }
    for (const loop of ['off', 'playlist']) {
        const { ctx, p } = await open({ acct: 'demo' });
        await leftover(p, 'Ends ' + loop);
        const end = await p.evaluate(async (lm) => { loopMode = lm; let restarted = 0; window.restartSong = () => { restarted++; }; playNextByLoop(); await new Promise(r => setTimeout(r, 1500)); return { played: window.__played.slice(), restarted }; }, loop);
        check(`W10 the old track ending (loop ${loop}) starts the added song`, end.played.includes(`Ends ${loop} One`) && end.restarted === 0, end);
        await ctx.close();
    }
    {
        const { ctx, p } = await open({ acct: 'demo' });
        // the playing track is the one being added ("save what I'm hearing")
        await leftover(p, 'Same Song', () => { lastRequestedSong = { youtube_id: 'SameSong0xx', title: 'Same Song One' }; });
        const same = await p.evaluate(async () => { loopMode = 'playlist'; let restarted = 0; window.restartSong = () => { restarted++; }; const started = currentRowStarted(); const tapBefore = window.__played.length; switchSong(0); await new Promise(r => setTimeout(r, 300)); const tapPlayed = window.__played.length - tapBefore; playNextByLoop(); await new Promise(r => setTimeout(r, 800)); return { started, tapPlayed, played: window.__played.slice(), restarted }; });
        check('W11 adding the song that is playing: it counts as current (a tap is a no-op, its end loops it once)', same.started === true && same.tapPlayed === 0 && same.restarted === 1 && same.played.length === 0, same);
        check('W errors', p.__errs.length === 0, p.__errs);
        await ctx.close();
    }

    await b.close();
    const failed = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.info))));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
