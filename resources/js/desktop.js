// ============================================================
// DESKTOP LAYOUT — what the desktop (html.dv2) adds around the player: the
// player bar, the sidebar, the search page, the playlist page, Now Playing,
// the side panel, the avatar menu, the windows, the keyboard shortcuts, and
// its motion.
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like the
// other pieces. On load this file only declares: desktopLayout() runs when
// script.js calls it, once, near the end of the phone shell (mobileV2),
// where this code used to be. By then script.js's own let and const exist.
// It isn't called in the ReactNative app, or on a page without the dock.
//
// The phone shell and the desktop share the page's pieces (the playlist
// page, the search field, the sheets), so script.js hands over what this
// file uses of the shell's, by name. All of it is set before the call and
// never changes after. Nothing in script.js uses what is declared in here:
// it goes through window (dvNowPlaying, dvSidePanel, dvSyncLyricsBtn…).
//
// Not here: which of the two layouts a window gets (html.dv2, in mobileV2),
// the bar's seek (dvBarProgress, with the sleeve's), and leaving a phone's
// width for the desktop's.
// ============================================================

function desktopLayout(shell) {
    const {
        htmlEl, playerView, playerViewActive, shellMq, isIOS, vinyl, sleeveArt,
        mSyncModes, syncNpLike, dvLeaveDeck, flashRow, playlistCover, NOTE_ICON,
        searchPage, searchInput, searchResultsEl, renderSearchHome, addToSheet,
        filterInput, applyRowFilter, leaveViewedPlaylist, sharePlaylistLink, offlineFromMenu,
    } = shell;

    // ============================================================
    // DESKTOP PLAYER BAR (#dvBar, shown under html.dv2.dv2-bar): one
    // transport under the crate and the player view. It calls the same
    // engine functions as the deck; its state comes back through the shared
    // syncs: mSyncModes (shuffle/loop), syncNpLike (♥), setVolume,
    // updateSleepLabel, updateQueueBadge, updateLyricsControls and
    // dvBarProgress (the sleeve's progress tick).
    // ============================================================
    // ---- Desktop menus (desktop step 11): one open at a time. Each menu
    // (the sleep timer, the sidebar's +, the playlist's ⋯, Now Playing's ⋯,
    // the avatar's and a song row's ⋯) registers how it closes; opening one
    // closes the others (their buttons no longer stop the click either, so
    // each one's outside-click close sees it too). Focus stays where it is.
    const dvMenuClosers = new Set();
    const dvMenuOpening = (self) => dvMenuClosers.forEach((close) => { if (close !== self) close(); });

    // ---- Desktop motion (desktop step 11): none when the system asks for
    // less. dvStagger fades the first dozen cards or rows of a page in, one
    // after another (opacity only: nothing moves, nothing reflows); the
    // pages, menus and the rest animate in CSS.
    const dvCalm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dvMotion = () => htmlEl.classList.contains('dv2') && !dvCalm.matches;
    const DV_STAGGER_MAX = 12;
    const DV_STAGGER_STEP = 24; // ms between items (matches styles.css)
    const DV_STAGGER_DUR = 220;
    function dvStagger(els) {
        if (!dvMotion()) return;
        const items = els.filter((el) => el.getClientRects().length > 0).slice(0, DV_STAGGER_MAX);
        items.forEach((el, k) => {
            el.style.setProperty('--dv-i', String(k));
            el.classList.add('dv-in');
        });
        setTimeout(() => items.forEach((el) => {
            el.classList.remove('dv-in');
            el.style.removeProperty('--dv-i');
        }), DV_STAGGER_MAX * DV_STAGGER_STEP + DV_STAGGER_DUR + 120);
    }
    // In reading order (a grid's CSS order can differ from the DOM's)
    const inReadingOrder = (els) => els
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter((x) => x.r.width > 0)
        .sort((a, b) => (Math.abs(a.r.top - b.r.top) > 4 ? a.r.top - b.r.top : a.r.left - b.r.left))
        .map((x) => x.el);
    // A heart that's just been liked pops
    function dvPop(el) {
        if (!el || !dvMotion()) return;
        el.classList.remove('dv-pop');
        void el.offsetWidth; // (restart it)
        el.classList.add('dv-pop');
        setTimeout(() => el.classList.remove('dv-pop'), 400);
    }

    (function desktopBar() {
        const bar = document.getElementById('dvBar');
        if (!bar) return;
        const $ = (id) => document.getElementById(id);
        const click = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };

        click('dvBarPlay', () => toggleMusic());
        click('dvBarPrev', () => prevSong());
        click('dvBarNext', () => nextSong());
        click('dvBarShuffle', () => { toggleShuffle(); mSyncModes(); });
        click('dvBarLoop', () => { toggleLoopMode(); mSyncModes(); });
        // ♥ pops when it likes (the like itself is syncNpLike's handler, first)
        const likeBtn = $('dvBarLike');
        if (likeBtn) {
            let wasOn = false;
            likeBtn.addEventListener('click', () => { wasOn = likeBtn.classList.contains('is-on'); }, true);
            likeBtn.addEventListener('click', () => {
                if (!wasOn && likeBtn.classList.contains('is-on')) dvPop(likeBtn);
            });
        }
        // Up next opens the side panel on its Up next tab (desktop step 8)
        click('dvBarQueue', () => {
            if (window.dvSidePanel) window.dvSidePanel.toggle('queue');
            else window.openQueueModal();
        });

        // ---- Play / pause: #vinyl.playing is the play state (see syncPlaying);
        // the icon swaps in CSS off body.m-playing, the label here.
        const playBtn = $('dvBarPlay');
        const syncPlay = () => {
            const playing = !!(vinyl && vinyl.classList.contains('playing'));
            if (playBtn) playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
        };
        if (vinyl) new MutationObserver(syncPlay).observe(vinyl, { attributes: true, attributeFilter: ['class'] });

        // ---- Cover: mirrors the sleeve art, like the phone dock's
        const art = $('dvBarArt');
        if (sleeveArt && art) {
            const syncArt = () => {
                art.src = sleeveArt.src || '';
                art.style.display = sleeveArt.style.display === 'none' || !sleeveArt.getAttribute('src') ? 'none' : '';
            };
            new MutationObserver(syncArt).observe(sleeveArt, { attributes: true, attributeFilter: ['src', 'style'] });
        }

        // ---- Seek: click, drag, or the keyboard (arrows ±5s, Page ±30s,
        // Home/End). dvBarProgress draws it; while dragging it draws the drag.
        const seek = $('dvBarSeek');
        // None to seek in for a live stream (Infinity), as with none yet
        const duration = () => {
            try {
                const d = (ytPlayer && ytPlayer.getDuration && ytPlayer.getDuration()) || 0;
                return isFinite(d) ? d : 0;
            } catch (e) { return 0; }
        };
        const position = () => {
            try { return (ytPlayer && ytPlayer.getCurrentTime && ytPlayer.getCurrentTime()) || 0; } catch (e) { return 0; }
        };
        const seekTo = (t) => {
            const d = duration();
            if (!d || !ytPlayer || !ytPlayer.seekTo) return;
            t = Math.max(0, Math.min(d, t));
            try { ytPlayer.seekTo(t, true); } catch (e) { return; }
            updateSleeveProgress(t);
            dvBarProgress(t, d);
        };
        // Shift+← / → (desktopKeys): as the seek slider's arrows
        window.dvSeekBy = (delta) => {
            const d = duration();
            if (!d) return;
            seekTo(Math.min(position() + delta, Math.max(0, d - 1)));
        };
        if (seek) {
            let dragging = false;
            const ratioAt = (e) => {
                const r = seek.getBoundingClientRect();
                return r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0;
            };
            const preview = (ratio) => {
                const d = duration();
                delete seek.dataset.scrubbing;
                dvBarProgress(ratio * d, d);
                seek.dataset.scrubbing = '1';
            };
            seek.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 || !duration()) return;
                dragging = true;
                try { seek.setPointerCapture(e.pointerId); } catch (err) {}
                seek.classList.add('is-dragging');
                preview(ratioAt(e));
            });
            seek.addEventListener('pointermove', (e) => {
                if (dragging) preview(ratioAt(e));
            });
            const finish = (e, commit) => {
                if (!dragging) return;
                dragging = false;
                seek.classList.remove('is-dragging');
                delete seek.dataset.scrubbing;
                if (commit) seekTo(ratioAt(e) * duration());
                else updateSleeveProgress();
            };
            seek.addEventListener('pointerup', (e) => finish(e, true));
            seek.addEventListener('pointercancel', (e) => finish(e, false));
            seek.addEventListener('lostpointercapture', (e) => finish(e, false));
            seek.addEventListener('keydown', (e) => {
                const d = duration();
                if (!d) return;
                const t = position();
                let to = null;
                switch (e.key) {
                    case 'ArrowLeft': case 'ArrowDown': to = t - 5; break;
                    case 'ArrowRight': case 'ArrowUp': to = t + 5; break;
                    case 'PageDown': to = t - 30; break;
                    case 'PageUp': to = t + 30; break;
                    case 'Home': to = 0; break;
                    // Not the very end: that would finish the song
                    case 'End': to = Math.max(0, d - 1); break;
                }
                if (to === null) return;
                e.preventDefault();
                seekTo(Math.min(to, Math.max(0, d - 1)));
            });
        }

        // ---- Volume: the slider drives setVolume, which moves the deck's
        // knob too and writes the slider back (so the knob drives it as well).
        const volWrap = bar.querySelector('.dv-bar-volume');
        const volRange = $('dvBarVolume');
        if (volWrap && isIOS) {
            volWrap.hidden = true; // hardware-locked there, as on phones
        } else if (volRange) {
            volRange.addEventListener('input', () => setVolume(parseInt(volRange.value, 10)));
            click('dvBarMute', () => setVolume(currentVolume > 0 ? 0 : (lastVolume || 100)));
            setVolume(currentVolume);
        }

        // ---- Sleep timer: a small menu over the button
        const sleepBtn = $('dvBarSleep');
        const sleepMenu = $('dvBarSleepMenu');
        const sleepItems = () => [...sleepMenu.querySelectorAll('[data-dv-sleep]')].filter((b) => !b.hidden);
        const closeSleepMenu = () => { if (sleepMenu && !sleepMenu.hidden) setSleepMenu(false, false); };
        dvMenuClosers.add(closeSleepMenu);
        function setSleepMenu(open, focusBtn) {
            if (!sleepMenu || !sleepBtn) return;
            if (open) dvMenuOpening(closeSleepMenu);
            sleepMenu.hidden = !open;
            sleepBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) {
                updateSleepLabel();
                const first = sleepItems()[0];
                if (first) first.focus({ preventScroll: true });
            } else if (focusBtn) {
                sleepBtn.focus({ preventScroll: true });
            }
        }
        if (sleepBtn && sleepMenu) {
            sleepBtn.addEventListener('click', () => setSleepMenu(sleepMenu.hidden, false));
            sleepMenu.addEventListener('click', (e) => {
                const opt = e.target.closest('[data-dv-sleep]');
                if (!opt) return;
                const v = opt.dataset.dvSleep;
                setSleepTimer(v === 'end' ? 'end' : parseInt(v, 10));
                setSleepMenu(false, true);
                window.mToast(v === '0' ? 'Sleep timer off'
                    : (v === 'end' ? 'Pausing when this song ends' : `Pausing in ${v === '60' ? '1 hour' : v + ' minutes'}`));
            });
            sleepMenu.addEventListener('keydown', (e) => {
                const items = sleepItems();
                const i = items.indexOf(document.activeElement);
                if (e.key === 'Escape') { e.preventDefault(); setSleepMenu(false, true); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
                else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
                else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
                else if (e.key === 'Tab') setSleepMenu(false, false);
            });
            document.addEventListener('click', (e) => {
                if (!sleepMenu.hidden && !sleepMenu.contains(e.target) && !sleepBtn.contains(e.target)) setSleepMenu(false, false);
            });
        }

        // ---- Now Playing (desktop step 6): the player view's deck mode
        // (#musicPlayerView.dv-deck) shows the turntable page instead of a
        // playlist page. The cover/title and the turntable button open it,
        // lyrics opens it with lyrics on; the turntable button again, Esc
        // and the page's back button close it, back to where it was opened
        // from. The page itself (layout, extras, ⋯) is desktopNowPlaying.
        // The deck's clock (sleeve progress, lyrics) runs whether it shows
        // or not: the bar's seek rides it.
        const playerView = $('musicPlayerView');
        const deckOpen = () => !!(playerView && playerView.classList.contains('active') && playerView.classList.contains('dv-deck'));
        const lyricsBtn = $('dvBarLyrics');
        const deckBtn = $('dvBarDeck');
        const openBtn = $('dvBarOpen');
        window.dvSyncLyricsBtn = function () {
            if (lyricsBtn) {
                // Now Playing shows its own lyrics; elsewhere the side
                // panel's Lyrics tab does (desktop step 8)
                const showing = deckOpen() ? !!lyricsEnabled : !!(window.dvSidePanel && window.dvSidePanel.showing('lyrics'));
                lyricsBtn.setAttribute('aria-pressed', showing ? 'true' : 'false');
                lyricsBtn.title = showing ? 'Hide lyrics' : 'Show lyrics';
            }
            if (typeof window.dvNpLyricsChanged === 'function') window.dvNpLyricsChanged();
        };
        const syncDeck = () => {
            if (deckBtn) {
                deckBtn.setAttribute('aria-pressed', deckOpen() ? 'true' : 'false');
                deckBtn.title = deckOpen() ? 'Close Now Playing' : 'Open Now Playing';
            }
            window.dvSyncLyricsBtn();
        };
        // Where closing goes back to: the playlist page it was opened from
        // (the playing list, or one that was only shown), else Home. And
        // the control that opened it, for focus on the way back.
        let deckReturn = null;
        let deckOpener = null;
        const usable = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && !el.disabled;
        function openDeck(opener) {
            if (deckOpen()) return;
            deckReturn = playerViewActive() ? String(listId()) : null;
            deckOpener = opener || document.activeElement;
            window.openPlayerView(); // the playing list behind it (the browse model's invariant)
            if (playerView) playerView.classList.add('dv-deck');
            if (typeof window.dvNpOpened === 'function') window.dvNpOpened();
        }
        function closeDeck() {
            const back = deckReturn;
            const opener = deckOpener;
            deckReturn = null;
            deckOpener = null;
            if (back !== null && playlistsMeta && Object.prototype.hasOwnProperty.call(playlistsMeta, back)) {
                if (back === String(activePlaylistId)) dvLeaveDeck();
                else window.selectPlaylistFromCrate(back); // shows it again (and leaves the deck)
            } else {
                window.showPlaylistPicker();
            }
            // Focus back on the control that opened it, unless a bar control
            // closed it (focus is already where the person is)
            const a = document.activeElement;
            if (a && bar.contains(a) && usable(a)) return;
            const to = usable(opener) ? opener : deckBtn;
            if (to) to.focus({ preventScroll: true });
        }
        window.dvNowPlaying = {
            isOpen: deckOpen,
            open: openDeck,
            close: () => { if (deckOpen()) closeDeck(); },
            // Left some other way (a playlist, Home, "Show in playlist")
            forget: () => { deckReturn = null; deckOpener = null; },
        };
        if (playerView) new MutationObserver(() => {
            // Home (the view closing) also leaves the deck
            if (!playerView.classList.contains('active') && playerView.classList.contains('dv-deck')) dvLeaveDeck();
            if (!playerView.classList.contains('dv-deck')) { deckReturn = null; deckOpener = null; }
            syncDeck();
        }).observe(playerView, { attributes: true, attributeFilter: ['class'] });
        if (lyricsBtn) {
            lyricsBtn.addEventListener('click', () => {
                // On Now Playing: turns its lyrics off and on (the sleeve's
                // own switch; the page stays, the turntable takes the room).
                // Elsewhere: the side panel's Lyrics tab, opened with lyrics
                // on, or closed when it shows (desktop step 8).
                if (deckOpen()) { toggleLyrics(); window.dvSyncLyricsBtn(); return; }
                if (window.dvSidePanel) { window.dvSidePanel.toggle('lyrics'); return; }
                openDeck(lyricsBtn);
                if (!lyricsEnabled) toggleLyrics();
                window.dvSyncLyricsBtn();
            });
        }
        if (deckBtn) {
            deckBtn.addEventListener('click', () => {
                if (deckOpen()) closeDeck(); else openDeck(deckBtn);
            });
        }
        if (openBtn) {
            openBtn.addEventListener('click', () => {
                if (!deckOpen()) { openDeck(openBtn); return; }
                const h = $('dvNpHeading');
                if (h) h.focus({ preventScroll: true });
            });
        }

        syncPlay();
        syncDeck();
        mSyncModes();
        syncNpLike();
        updateSleepLabel();
        if (typeof updateQueueBadge === 'function') updateQueueBadge();
    })();

    // ============================================================
    // DESKTOP SIDEBAR (#dvSide, shown under html.dv2): Home, Search, and
    // Your Library (every playlist, the playing one marked, the one on
    // screen highlighted), a + menu, and the deck extras the old crate rail
    // held (crackle, make gif). Opening a playlist only shows it (the
    // browse path: openPlaylistView); Play or a song tap makes it the
    // playing one. It follows the page's own update paths:
    // updateCrateRecords (switches, renames, recolours, covers, deletes),
    // setCrateCardCount (counts), viewChanged / rebuildSongList (which list
    // is on screen or playing), and the player view's and the Search page's
    // open state (html.dv-search, desktopSearch).
    // ============================================================
    (function desktopSidebar() {
        const side = document.getElementById('dvSide');
        const list = document.getElementById('dvSideList');
        if (!side || !list) return;
        const $ = (id) => document.getElementById(id);
        const homeBtn = $('dvSideHome');
        const searchBtn = $('dvSideSearch');
        const emptyNote = $('dvSideEmpty');

        const sourceOf = (id) => {
            let card = null;
            try { card = document.querySelector('.record-card[data-playlist="' + CSS.escape(id) + '"]'); } catch (e) {}
            return card && card.dataset.source === 'spotify' ? 'spotify' : 'user';
        };
        const countOf = (id) => {
            if (id === String(activePlaylistId) && Array.isArray(songsData)) return songsData.length;
            const meta = playlistsMeta[id];
            return meta ? (meta.songCount || 0) : 0;
        };
        const rowButtons = () => [...list.querySelectorAll('.dv-side-pl')];
        const shownRows = () => rowButtons().filter((b) => !b.parentElement.hidden);

        // ---- The rows: rebuilt only when what they show changed (focus kept)
        let lastHtml = null;
        function rowHtml(id) {
            const meta = playlistsMeta[id];
            const name = meta.name || id;
            const n = countOf(id);
            const color = /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '#d4a574';
            const cover = safeUrl(playlistCover(id));
            const art = cover
                ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy">`
                : `<span class="dv-side-art-empty">${NOTE_ICON}</span>`;
            return `<li data-source="${sourceOf(id)}"><button type="button" class="dv-side-pl" data-playlist="${escapeHtml(id)}" style="--pl-color:${color}" title="${escapeHtml(name)}" tabindex="-1">`
                + `<span class="dv-side-art">${art}</span>`
                + `<span class="dv-side-text"><span class="dv-side-name">${escapeHtml(name)}</span>`
                + `<span class="dv-side-meta"><span class="dv-side-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="dv-side-state"></span><span class="dv-side-count">${n} ${n === 1 ? 'song' : 'songs'}</span></span></span>`
                + '</button></li>';
        }
        function render() {
            const ids = typeof playlistsMeta === 'object' && playlistsMeta ? Object.keys(playlistsMeta) : [];
            const html = ids.map(rowHtml).join('');
            if (html !== lastHtml) {
                const a = document.activeElement;
                const focusId = a && list.contains(a) && a.dataset ? a.dataset.playlist : null;
                list.innerHTML = html;
                lastHtml = html;
                if (focusId) {
                    const again = rowButtons().find((b) => b.dataset.playlist === focusId);
                    if (again) again.focus({ preventScroll: true });
                }
            }
            if (emptyNote) emptyNote.hidden = ids.length > 0;
            applyFilter();
            sync();
        }

        // ---- State: the current nav item, the playlist on screen, the playing one
        function setCurrent(el, on) {
            if (!el) return;
            if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
        }
        function sync() {
            const playerOpen = playerViewActive();
            const searchOpen = !playerOpen && htmlEl.classList.contains('dv-search');
            setCurrent(homeBtn, !playerOpen && !searchOpen);
            setCurrent(searchBtn, searchOpen);
            // The turntable (the player view's deck mode) is no playlist's page
            const deck = playerOpen && playerView.classList.contains('dv-deck');
            const onScreen = playerOpen && !deck ? String(listId()) : null;
            const playingId = String(activePlaylistId);
            const rows = rowButtons();
            rows.forEach((btn) => {
                const id = btn.dataset.playlist;
                // An empty playlist can't be playing (as on the phone Library)
                const playing = id === playingId && countOf(id) > 0;
                btn.classList.toggle('is-playing', playing);
                btn.classList.toggle('is-open', id === onScreen);
                setCurrent(btn, id === onScreen);
                const state = btn.querySelector('.dv-side-state');
                if (state) state.textContent = playing ? 'Playing, ' : '';
            });
            // One row in the Tab order (a roving tabindex: arrows move between rows)
            const shown = shownRows();
            const a = document.activeElement;
            const keep = shown.find((b) => b === a)
                || shown.find((b) => b.classList.contains('is-open'))
                || shown.find((b) => b.classList.contains('is-playing'))
                || shown[0];
            rows.forEach((b) => { b.tabIndex = b === keep ? 0 : -1; });
            syncPlay();
        }
        let queued = false;
        const schedule = () => {
            if (queued) return;
            queued = true;
            // After the caller's own updates: updateTrackCount sets the card
            // count before refreshMetaCovers updates the meta read here
            Promise.resolve().then(() => { queued = false; render(); });
        };

        // ---- All / Local / Spotify: the crate's own filter (one setting)
        const chips = [...side.querySelectorAll('[data-dv-source]')];
        function applyFilter() {
            const room = $('roomCenter');
            const value = (room && room.getAttribute('data-active-source')) || 'all';
            chips.forEach((c) => c.setAttribute('aria-pressed', c.dataset.dvSource === value ? 'true' : 'false'));
            [...list.children].forEach((li) => { li.hidden = value !== 'all' && li.dataset.source !== value; });
        }
        chips.forEach((c) => c.addEventListener('click', () => window.setSourceFilter(c.dataset.dvSource)));
        const origSetSourceFilter = window.setSourceFilter;
        if (typeof origSetSourceFilter === 'function') {
            window.setSourceFilter = function () {
                const out = origSetSourceFilter.apply(this, arguments);
                applyFilter();
                sync();
                return out;
            };
        }

        // ---- A playlist opens on screen; playback stays as it is
        list.addEventListener('click', (e) => {
            const btn = e.target.closest('.dv-side-pl');
            if (btn) window.selectPlaylistFromCrate(btn.dataset.playlist);
        });
        list.addEventListener('keydown', (e) => {
            const rows = shownRows();
            const i = rows.indexOf(document.activeElement);
            if (i === -1) return;
            let to = null;
            if (e.key === 'ArrowDown') to = Math.min(rows.length - 1, i + 1);
            else if (e.key === 'ArrowUp') to = Math.max(0, i - 1);
            else if (e.key === 'Home') to = 0;
            else if (e.key === 'End') to = rows.length - 1;
            if (to === null) return;
            e.preventDefault();
            rows.forEach((b, k) => { b.tabIndex = k === to ? 0 : -1; });
            rows[to].focus();
        });

        if (homeBtn) {
            homeBtn.addEventListener('click', () => {
                if (window.dvSearch) window.dvSearch.close();
                window.showPlaylistPicker();
                sync();
            });
        }
        // The Search page (desktop step 7, desktopSearch)
        if (searchBtn) searchBtn.addEventListener('click', () => { if (window.dvSearch) window.dvSearch.open(); });

        // ---- The + menu: New playlist, Bring your music over
        const addBtn = $('dvSideAdd');
        const addMenu = $('dvSideAddMenu');
        const addItems = () => [...addMenu.querySelectorAll('[role="menuitem"]')];
        const closeAddMenu = () => { if (addMenu && !addMenu.hidden) setAddMenu(false, false); };
        dvMenuClosers.add(closeAddMenu);
        function setAddMenu(open, focusBtn) {
            if (!addBtn || !addMenu) return;
            if (open) dvMenuOpening(closeAddMenu);
            addMenu.hidden = !open;
            addBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) addItems()[0].focus({ preventScroll: true });
            else if (focusBtn) addBtn.focus({ preventScroll: true });
        }
        if (addBtn && addMenu) {
            addBtn.addEventListener('click', () => setAddMenu(addMenu.hidden, false));
            addMenu.addEventListener('click', (e) => {
                const item = e.target.closest('[data-dv-add]');
                if (!item) return;
                // Focus back on + first: the window that opens returns there
                setAddMenu(false, true);
                if (item.dataset.dvAdd === 'new') window.showPlaylistCreateModal();
                else window.showBringMusicModal();
            });
            addMenu.addEventListener('keydown', (e) => {
                const items = addItems();
                const i = items.indexOf(document.activeElement);
                if (e.key === 'Escape') { e.preventDefault(); setAddMenu(false, true); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
                else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
                else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
                else if (e.key === 'Tab') setAddMenu(false, false);
            });
            document.addEventListener('click', (e) => {
                if (!addMenu.hidden && !addMenu.contains(e.target) && !addBtn.contains(e.target)) setAddMenu(false, false);
            });
        }

        // ---- Deck extras from the old crate rail: crackle and make gif
        const crackleBtn = $('dvSideCrackle');
        const railCrackle = $('crackleBtn');
        const syncCrackle = () => {
            if (crackleBtn) crackleBtn.setAttribute('aria-pressed', crackleEnabled ? 'true' : 'false');
        };
        if (crackleBtn) crackleBtn.addEventListener('click', () => { toggleCrackle(); syncCrackle(); });
        // Settings and the rail flip it too: every way writes the rail's button
        if (railCrackle) new MutationObserver(syncCrackle).observe(railCrackle, { attributes: true, attributeFilter: ['data-crackle'] });
        const gifBtn = $('dvSideGif');
        if (gifBtn) gifBtn.addEventListener('click', () => window.openVinylGifModal());

        // ---- Play on the player view: the list on screen. One that's only
        // shown starts at its saved song (a random one with shuffle on) and
        // becomes the playing one; the playing one plays and pauses.
        const plPlay = $('dvPlPlay');
        const plPlayLabel = plPlay ? plPlay.querySelector('.dv-pl-play-label') : null;
        function syncPlay() {
            if (!plPlay) return;
            const viewing = !listIsPlaying();
            const playing = !viewing && !!vinyl && vinyl.classList.contains('playing');
            const empty = viewing ? (listLoading() || !viewedSongs.length) : songsData.length === 0;
            plPlay.classList.toggle('is-playing', playing);
            plPlay.disabled = empty;
            if (plPlayLabel) plPlayLabel.textContent = playing ? 'Pause' : 'Play';
        }
        if (plPlay) {
            plPlay.addEventListener('click', () => {
                if (!listIsPlaying()) {
                    if (listLoading() || !viewedSongs.length) return;
                    const n = viewedSongs.length;
                    const at = shuffleMode !== 'off' ? Math.floor(Math.random() * n)
                        : Math.max(0, Math.min(viewedResume, n - 1));
                    startInViewedList(at);
                    return;
                }
                if (songsData.length === 0) return;
                toggleMusic();
            });
        }
        if (vinyl) new MutationObserver(syncPlay).observe(vinyl, { attributes: true, attributeFilter: ['class'] });

        // ---- Follow the page's update paths
        const after = (name, fn) => {
            const orig = window[name];
            if (typeof orig !== 'function') return;
            window[name] = function () {
                const out = orig.apply(this, arguments);
                fn();
                return out;
            };
        };
        after('updateCrateRecords', schedule);
        after('setCrateCardCount', schedule);
        after('rebuildSongList', schedule);
        const prevViewHook = viewChangedHook;
        viewChangedHook = function (opts) {
            if (prevViewHook) prevViewHook(opts);
            sync();
        };
        if (playerView) new MutationObserver(sync).observe(playerView, { attributes: true, attributeFilter: ['class'] });
        // The Search page opening and closing (html.dv-search)
        let searchWas = htmlEl.classList.contains('dv-search');
        new MutationObserver(() => {
            const now = htmlEl.classList.contains('dv-search');
            if (now !== searchWas) { searchWas = now; sync(); }
        }).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });

        syncCrackle();
        render();
    })();

    // ============================================================
    // DESKTOP SEARCH PAGE (html.dv2, desktop step 7): the phone's Search
    // page (#mSearchPage: the same field, results and code as the Search
    // tab) shown in the main area while html.dv-search is on. The sidebar's
    // Search, "/" and Ctrl+K (⌘K) open it with focus in the field; Home and
    // any playlist page close it. Now Playing opened from it closes back to
    // it. The results act as on the phone: a library hit plays right here,
    // its playlist chip opens that playlist's page and plays the hit there,
    // a YouTube hit previews and its + opens "Add to playlist" (the phone's
    // sheet, a centred window here), a pasted link offers the import. The
    // arrow keys move through the results (up from the first goes back to
    // the field). The old search window never opens on the desktop
    // (showSearchModal comes here).
    // ============================================================
    (function desktopSearch() {
        if (!searchPage || !searchInput || !searchResultsEl) return;
        const dvOn = () => htmlEl.classList.contains('dv2');
        // Now Playing was opened from the Search page: show it again when
        // the player view closes (closeDeck's way back with no playlist)
        let resume = false;

        function open() {
            if (!dvOn()) return;
            if (playerViewActive()) {
                // A playlist page or Now Playing: Search takes the main area
                if (window.dvNowPlaying) window.dvNowPlaying.forget();
                resume = false;
                window.showPlaylistPicker();
            }
            const wasOpen = htmlEl.classList.contains('dv-search');
            htmlEl.classList.add('dv-search');
            if (!wasOpen && !searchInput.value.trim()) renderSearchHome(); // fresh recents and tiles
            searchInput.focus({ preventScroll: true });
            searchInput.select();
        }
        function close() {
            resume = false;
            htmlEl.classList.remove('dv-search');
        }
        window.dvSearch = {
            open,
            close,
            isOpen: () => dvOn() && htmlEl.classList.contains('dv-search'),
        };

        // A page over it closes it: a playlist page for good, Now Playing
        // until it closes again
        if (playerView) {
            new MutationObserver(() => {
                const active = playerView.classList.contains('active');
                const deck = playerView.classList.contains('dv-deck');
                if (active) {
                    if (htmlEl.classList.contains('dv-search')) {
                        resume = deck;
                        htmlEl.classList.remove('dv-search');
                    } else if (!deck) {
                        resume = false;
                    }
                } else if (resume) {
                    resume = false;
                    if (dvOn()) htmlEl.classList.add('dv-search');
                }
            }).observe(playerView, { attributes: true, attributeFilter: ['class'] });
        }
        // Into a phone shell (a resize, an unfold): the phone has its tabs
        new MutationObserver(() => {
            if (!dvOn() && htmlEl.classList.contains('dv-search')) close();
        }).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });

        // "/" (outside a text field) and Ctrl+K / ⌘K, never under a window
        document.addEventListener('keydown', (e) => {
            if (!dvOn() || e.defaultPrevented || e.isComposing) return;
            const k = e.key;
            const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === 'k' || k === 'K');
            const slash = k === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
            if (!ctrlK && !slash) return;
            if (document.querySelector('.add-song-modal.active, .vgm-modal.active')) return;
            const t = e.target;
            if (slash && t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
            e.preventDefault();
            open();
        });

        // ---- The arrow keys: down from the field into the results; up and
        // down from row to row (staying on the chip or + when the next row
        // has one), left and right through every button, Home / End, Esc
        // back to the field. Tab still goes through them all.
        function resultRows() {
            const rows = [];
            let box = null;
            searchResultsEl.querySelectorAll('button').forEach((b) => {
                if (b.disabled || !b.getClientRects().length) return;
                const at = b.closest('.m-sr-row, .m-recent-row') || b;
                if (at !== box) { rows.push([]); box = at; }
                rows[rows.length - 1].push(b);
            });
            return rows;
        }
        searchPage.addEventListener('keydown', (e) => {
            if (!dvOn() || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const k = e.key;
            const t = e.target;
            if (t === searchInput) {
                if (k !== 'ArrowDown') return;
                const first = resultRows()[0];
                if (!first) return;
                e.preventDefault();
                first[0].focus();
                return;
            }
            if (!searchResultsEl.contains(t)) return;
            if (k === 'Escape') {
                e.preventDefault();
                searchInput.focus();
                return;
            }
            if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) return;
            const rows = resultRows();
            const flat = rows.flat();
            const i = flat.indexOf(t);
            if (i < 0) return;
            const r = rows.findIndex((row) => row.includes(t));
            const c = rows[r].indexOf(t);
            const near = (row) => (row ? row[Math.min(c, row.length - 1)] : null);
            let to = null;
            if (k === 'ArrowRight') to = flat[i + 1];
            else if (k === 'ArrowLeft') to = flat[i - 1];
            else if (k === 'ArrowDown') to = near(rows[r + 1]);
            else if (k === 'ArrowUp') to = r > 0 ? near(rows[r - 1]) : searchInput;
            else if (k === 'Home') to = flat[0];
            else if (k === 'End') to = flat[flat.length - 1];
            e.preventDefault();
            if (!to) return;
            to.focus();
            if (to !== searchInput) to.scrollIntoView({ block: 'nearest' });
        });

        // "Add to playlist" is a window here: Esc closes it (back to its +)
        if (addToSheet) {
            addToSheet.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape' || !dvOn() || !addToSheet.classList.contains('active')) return;
                e.preventDefault();
                e.stopPropagation();
                window.mHideAddToSheet();
            });
        }
    })();

    // ============================================================
    // DESKTOP PLAYLIST PAGE (html.dv2, desktop step 5): the player view
    // shows the list on screen as a full-width page: a header (cover,
    // "Playlist", the name, its count and length; Play, shuffle, a ⋯ menu
    // and "Find in these songs") over a song table (#, cover, title and
    // artist, album and length when the library has them, ♥ and ⋯ on hover).
    // The turntable (.music-main) shows instead only in deck mode
    // (#musicPlayerView.dv-deck: Now Playing, desktopNowPlaying).
    // Same DOM as the phone's playlist screen: the header's new pieces are
    // display:none off the desktop, and the rows get their keyboard model
    // (one in the Tab order, arrows, Enter plays, Alt+arrows move) only
    // under html.dv2. Play is desktopSidebar's #dvPlPlay; the menu's actions
    // are the phone ⋯ sheet's (same functions).
    // ============================================================
    (function desktopPlaylist() {
        const $ = (id) => document.getElementById(id);
        const head = $('dvPlHead');
        const page = $('musicSidebar');
        const list = $('songList');
        if (!head || !page || !list || !playerView) return;
        const isDesk = () => htmlEl.classList.contains('dv2');
        const nameEl = $('dvPlName');
        const metaEl = $('dvPlMeta');
        const coverEl = $('dvPlCover');
        const titleEl = $('playlistTitle');
        const ROWS = '.song-list-item:not(.discover-item):not(.radio-song-item)';
        const songRows = () => [...list.querySelectorAll(ROWS)];
        const shownRows = () => songRows().filter((r) => !r.classList.contains('m-filtered-out'));

        // ---- The header: name, count (+ length), cover, colour
        const totalText = (sec) => {
            const m = Math.max(1, Math.round(sec / 60));
            if (m < 60) return m + ' min';
            const h = Math.floor(m / 60);
            return h + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
        };
        let coverKey = null;
        let shownId = null;
        function syncHead() {
            const id = String(listId());
            const meta = typeof playlistsMeta === 'object' && playlistsMeta ? playlistsMeta[id] : null;
            const name = (titleEl && titleEl.textContent.trim()) || (meta && meta.name) || 'Playlist';
            if (nameEl && nameEl.textContent !== name) nameEl.textContent = name;
            const songs = listLoading() ? null : listSongs();
            const n = songs ? songs.length : (meta ? meta.songCount || 0 : 0);
            let text = n + (n === 1 ? ' song' : ' songs');
            if (songs && n) {
                const lengths = songs.map(songDuration);
                // A total only when every song's length is known
                if (lengths.every((d) => d > 0)) text += ', ' + totalText(lengths.reduce((a, d) => a + d, 0));
            }
            if (metaEl && metaEl.textContent !== text) metaEl.textContent = text;
            const color = meta && /^#[0-9a-fA-F]{6}$/.test(meta.color || '') ? meta.color : '#d4a574';
            page.style.setProperty('--dv-pl-color', color);
            const url = safeUrl(playlistCover(id));
            if (coverEl && coverKey !== id + '|' + url) {
                coverKey = id + '|' + url;
                coverEl.innerHTML = url
                    ? `<img src="${escapeHtml(url)}" alt="">`
                    : `<span class="dv-pl-cover-empty">${NOTE_ICON}</span>`;
                coverEl.classList.toggle('is-empty', !url);
            }
            if (songs) {
                page.classList.toggle('dv-has-album', songs.some((s) => !!s && typeof s.album === 'string' && s.album.trim() !== ''));
                page.classList.toggle('dv-has-dur', songs.some((s) => songDuration(s) > 0));
            }
            // Another playlist on screen: its find starts empty, reorder ends
            if (id !== shownId) {
                const first = shownId === null;
                shownId = id;
                if (!first) {
                    if (filterInput && filterInput.value) {
                        filterInput.value = '';
                        applyRowFilter();
                    }
                    setReorder(false);
                    setMenu(false, false);
                }
            }
            syncMenu();
        }

        // ---- Rows: one in the Tab order (a roving tabindex), its buttons
        // too; the playing one is aria-current. Desktop only.
        let currentRow = null; // data-index of the row in the Tab order
        let tabRow = null; // that row's element, as last set
        const setRowTab = (r, on) => {
            const v = on ? 0 : -1;
            if (r.tabIndex !== v) r.tabIndex = v;
            r.querySelectorAll('button').forEach((b) => { if (b.tabIndex !== v) b.tabIndex = v; });
        };
        function syncRows() {
            if (!isDesk()) return;
            const rows = songRows();
            const shown = rows.filter((r) => !r.classList.contains('m-filtered-out'));
            const keep = shown.find((r) => r.dataset.index === currentRow)
                || shown.find((r) => r.classList.contains('active')) || shown[0] || null;
            rows.forEach((r) => {
                setRowTab(r, r === keep);
                if (r.classList.contains('active')) r.setAttribute('aria-current', 'true');
                else r.removeAttribute('aria-current');
            });
            tabRow = keep;
            list.setAttribute('aria-label', 'Songs');
        }
        // Focus moving between rows: only the row leaving the Tab order and
        // the one entering it change (not every row of a long list)
        function moveTabStop(row) {
            currentRow = row.dataset.index;
            if (tabRow === row) return;
            if (tabRow && tabRow.isConnected) setRowTab(tabRow, false);
            else songRows().forEach((r) => { if (r !== row && r.tabIndex === 0) setRowTab(r, false); });
            setRowTab(row, true);
            tabRow = row;
        }
        // The playing row moves without a redraw (setActiveSongRow): follow it
        let rowsQueued = false;
        new MutationObserver((records) => {
            if (rowsQueued || !isDesk() || !records.some((r) => r.target.matches && r.target.matches(ROWS))) return;
            rowsQueued = true;
            queueMicrotask(() => { rowsQueued = false; syncRows(); });
        }).observe(list, { attributes: true, attributeFilter: ['class'], subtree: true });
        list.addEventListener('focusin', (e) => {
            if (!isDesk()) return;
            const row = e.target.closest(ROWS);
            if (!row || !list.contains(row) || (row.dataset.index === currentRow && row.tabIndex === 0)) return;
            moveTabStop(row);
        });
        // A find query can hide the row in the Tab order: another takes it
        if (filterInput) filterInput.addEventListener('input', () => syncRows());
        function focusRow(row) {
            if (!row) return;
            moveTabStop(row);
            row.focus();
        }

        // ---- Keyboard on a row: arrows/Home/End move, Enter or Space
        // plays it (a shown-only list becomes the playing one), the context
        // menu key opens its ⋯, Alt+↑/↓ moves the song (saved like a drag).
        function moveRow(row, dir) {
            if (listLoading()) return;
            if (songOpInFlight) { songOpBusy(); return; }
            const shown = shownRows();
            const to = shown[shown.indexOf(row) + dir];
            if (!to) return;
            if (dir < 0) to.before(row); else to.after(row);
            const at = songRows().indexOf(row);
            // Rewrites the list in place, redraws it and saves the new order
            finishSongDrag(String(listId()), listSongs());
            const again = songRows()[at];
            if (again) focusRow(again);
        }
        list.addEventListener('keydown', (e) => {
            if (!isDesk()) return;
            const row = e.target.closest(ROWS);
            if (!row || !list.contains(row)) return;
            const onRow = e.target === row;
            const shown = shownRows();
            const i = shown.indexOf(row);
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                moveRow(row, e.key === 'ArrowUp' ? -1 : 1);
                return;
            }
            let to = null;
            if (e.key === 'ArrowDown') to = shown[i + 1] || false;
            else if (e.key === 'ArrowUp') to = shown[i - 1] || false;
            else if (e.key === 'Home' && onRow) to = shown[0] || false;
            else if (e.key === 'End' && onRow) to = shown[shown.length - 1] || false;
            if (to !== null) {
                e.preventDefault();
                if (to) focusRow(to);
                return;
            }
            if (!onRow) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!reordering) playListRow(parseInt(row.dataset.index, 10));
            } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                const more = row.querySelector('.song-send-btn');
                if (more) { e.preventDefault(); more.click(); }
            }
        });

        // ---- Reorder mode (the ⋯ menu): handles on every row, a click on
        // a row doesn't play it, Done (or Esc) ends it.
        const doneBtn = $('dvPlDone');
        let reordering = false;
        function setReorder(on) {
            on = !!on && !listLoading() && listSongs().length > 1;
            if (on === reordering) return;
            reordering = on;
            page.classList.toggle('dv-reordering', on);
            if (doneBtn) doneBtn.hidden = !on;
            if (on) {
                if (doneBtn) doneBtn.focus({ preventScroll: true });
            } else if (doneBtn && document.activeElement === doneBtn) {
                const more = $('dvPlMore');
                if (more) more.focus({ preventScroll: true });
            }
        }
        if (doneBtn) doneBtn.addEventListener('click', () => setReorder(false));
        list.addEventListener('click', (e) => {
            if (!reordering || !isDesk() || e.target.closest('.song-drag-handle')) return;
            if (!e.target.closest(ROWS)) return;
            e.preventDefault();
            e.stopPropagation();
        }, true);
        page.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && reordering && isDesk() && !e.target.closest('#dvPlMenu')) setReorder(false);
        });

        // ---- Shuffle: the global mode (mSyncModes draws it)
        const shuffleBtn = $('dvPlShuffle');
        if (shuffleBtn) shuffleBtn.addEventListener('click', () => { toggleShuffle(); mSyncModes(); });

        // ---- The ⋯ menu: the phone sheet's actions, as a popover
        const moreBtn = $('dvPlMore');
        const menu = $('dvPlMenu');
        const item = (key) => (menu ? menu.querySelector(`[data-dv-pl="${key}"]`) : null);
        const menuItems = () => (menu ? [...menu.querySelectorAll('[role="menuitem"]')].filter((b) => !b.hidden && !b.disabled) : []);
        let deleteTimer = 0;
        function disarmDelete() {
            clearTimeout(deleteTimer);
            const del = item('delete');
            if (!del) return;
            del.classList.remove('is-armed');
            del.disabled = false;
            del.textContent = 'Delete playlist';
        }
        function syncMenu() {
            if (!menu) return;
            const songs = listSongs();
            const count = listLoading() ? 0 : songs.length;
            const reorder = item('reorder');
            if (reorder) reorder.hidden = count < 2;
            // Offline only works for uploaded and Cloudflare songs (YouTube and Spotify stream)
            const offline = item('offline');
            if (offline) {
                const saved = getOfflinePlaylists().includes(listId());
                const offlinable = count > 0 && songs.some(songCanBeOffline);
                const saving = typeof offlineSaving !== 'undefined' && offlineSaving;
                offline.hidden = !('caches' in window) || !(saved || offlinable || saving);
                offline.disabled = saving;
                offline.textContent = saving ? 'Saving for offline…' : (saved ? 'Remove download' : 'Save for offline');
            }
            const queue = item('queue');
            if (queue) {
                const queued = Array.isArray(playQueue) ? playQueue.length : 0;
                queue.textContent = queued ? `Up next (${queued})` : 'Up next';
            }
            const name = nameEl ? nameEl.textContent : '';
            if (moreBtn) moreBtn.setAttribute('aria-label', name ? `More options for ${name}` : 'More options for this playlist');
        }
        const closePlMenu = () => setMenu(false, false);
        dvMenuClosers.add(closePlMenu);
        function setMenu(open, focusBtn) {
            if (!menu || !moreBtn) return;
            if (open === !menu.hidden) {
                if (!open && focusBtn) moreBtn.focus({ preventScroll: true });
                return;
            }
            if (open) {
                dvMenuOpening(closePlMenu);
                syncMenu();
            }
            disarmDelete();
            menu.hidden = !open;
            moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) {
                const first = menuItems()[0];
                if (first) first.focus({ preventScroll: true });
            } else if (focusBtn) {
                moreBtn.focus({ preventScroll: true });
            }
        }
        if (moreBtn && menu) {
            moreBtn.addEventListener('click', () => setMenu(menu.hidden, false));
            menu.addEventListener('click', (e) => {
                const row = e.target.closest('[data-dv-pl]');
                if (!row || row.disabled) return;
                const id = String(listId()); // the playlist on screen
                const action = row.dataset.dvPl;
                if (action === 'delete') {
                    // Two clicks: the first arms it for a few seconds
                    if (!row.classList.contains('is-armed')) {
                        row.classList.add('is-armed');
                        row.textContent = 'Click again to delete';
                        clearTimeout(deleteTimer);
                        deleteTimer = setTimeout(disarmDelete, 3500);
                        return;
                    }
                    clearTimeout(deleteTimer);
                    row.disabled = true;
                    row.textContent = 'Deleting…';
                    // As the phone sheet: the playing playlist reloads the page;
                    // one that's only shown goes in place (what plays plays on)
                    const inPlace = () => {
                        if (id === String(activePlaylistId)) return false;
                        const meta = playlistsMeta[id];
                        const name = meta ? meta.name : 'the playlist';
                        setMenu(false, false);
                        forgetPlaylist(id);
                        leaveViewedPlaylist(id);
                        window.mToast(`Deleted “${name}”`);
                        return true;
                    };
                    Promise.resolve(deleteCurrentPlaylist(id, { confirmed: true, inPlace })).finally(() => {
                        if (row.isConnected && !menu.hidden) disarmDelete();
                    });
                    return;
                }
                // Focus back on ⋯ first: the window that opens returns there
                setMenu(false, true);
                if (action === 'add') window.showAddSongModal();
                else if (action === 'import') window.showSpotifyImportModal({ into: 'current', playlist: id });
                else if (action === 'reorder') setReorder(true);
                else if (action === 'edit') window.showPlaylistEditModal(id);
                else if (action === 'share') sharePlaylistLink(id);
                else if (action === 'queue') window.openQueueModal();
                else if (action === 'offline') offlineFromMenu();
            });
            menu.addEventListener('keydown', (e) => {
                const items = menuItems();
                const i = items.indexOf(document.activeElement);
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(false, true); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
                else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
                else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
                else if (e.key === 'Tab') setMenu(false, false);
            });
            document.addEventListener('click', (e) => {
                if (!menu.hidden && !menu.contains(e.target) && !moreBtn.contains(e.target)) setMenu(false, false);
            });
        }

        // ---- A row's ⋯ on the desktop: the anchored popover becomes a
        // keyboard menu (focus in, arrows, Esc back to the ⋯)
        const prevShowSendMenu = window.showSendMenu;
        const closeSendMenuHere = () => { if (activeSendMenu && isDesk()) window.closeSendMenu(); };
        dvMenuClosers.add(closeSendMenuHere);
        window.showSendMenu = function (btn) {
            if (isDesk()) dvMenuOpening(closeSendMenuHere);
            const out = prevShowSendMenu.apply(this, arguments);
            const pop = activeSendMenu;
            if (!isDesk() || !pop || pop.classList.contains('send-menu-sheet')) return out;
            const row = btn && btn.closest ? btn.closest(ROWS) : null;
            const titleNode = row ? row.querySelector('.song-list-title') : null;
            // (a Search hit's ⋯: the song the menu is for)
            const title = titleNode ? titleNode.textContent : (pop.dataset.songTitle || '');
            pop.setAttribute('role', 'menu');
            pop.setAttribute('aria-label', title ? `${title}: song options` : 'Song options');
            pop.querySelectorAll('.send-menu-divider').forEach((d) => d.setAttribute('role', 'separator'));
            pop.querySelectorAll('.send-menu-title').forEach((t) => t.setAttribute('aria-hidden', 'true'));
            const items = [...pop.querySelectorAll('.send-menu-item')];
            items.forEach((it) => {
                it.setAttribute('role', 'menuitem');
                // A menu item can't carry aria-pressed (the ♥ row's, from the
                // phone's sheet): its label says which way it goes
                it.removeAttribute('aria-pressed');
                it.tabIndex = -1;
                if (it.tagName !== 'BUTTON') {
                    const n = it.querySelector('.send-menu-name');
                    if (n) it.setAttribute('aria-label', 'Send to ' + n.textContent.trim());
                }
            });
            // Into the page's main landmark (a fixed child of #music-section,
            // which has no transform: still placed against the window), kept
            // clear of the sidebar and the bar
            const host = $('music-section');
            if (host && btn && btn.getBoundingClientRect) {
                host.appendChild(pop);
                const area = host.getBoundingClientRect();
                const at = btn.getBoundingClientRect();
                let r = pop.getBoundingClientRect();
                if (r.bottom > area.bottom - 8) {
                    pop.style.maxHeight = Math.max(120, area.height - 16) + 'px';
                    pop.style.overflowY = 'auto';
                    r = pop.getBoundingClientRect();
                    pop.style.top = Math.max(area.top + 8, Math.min(at.top - r.height - 4, area.bottom - r.height - 8)) + 'px';
                }
                r = pop.getBoundingClientRect();
                if (r.left < area.left + 8) pop.style.left = (area.left + 8) + 'px';
                else if (r.right > area.right - 8) pop.style.left = Math.max(area.left + 8, area.right - r.width - 8) + 'px';
            }
            // Back to the ⋯ it was opened from. The songs can be redrawn while
            // it is open (Discover's or YouTube's answers come in): then that
            // button is gone, and it's the same song's in the new rows, the
            // nearest to where it was.
            const from = btn ? [list, searchResultsEl].find((el) => el && el.contains(btn)) : null;
            const mores = () => [...from.querySelectorAll('.song-send-btn, .m-sr-more')];
            const was = from ? mores().indexOf(btn) : -1;
            const back = () => {
                let to = btn;
                if (from && !btn.isConnected) {
                    const all = mores();
                    const off = (b) => Math.abs(all.indexOf(b) - was);
                    to = all.filter((b) => b.getAttribute('aria-label') === btn.getAttribute('aria-label'))
                        .sort((a, b) => off(a) - off(b))[0];
                }
                if (to && to.isConnected) to.focus({ preventScroll: true });
            };
            pop.addEventListener('keydown', (e) => {
                const i = items.indexOf(document.activeElement);
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); window.closeSendMenu(); back(); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
                else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
                else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
                else if ((e.key === 'Enter' || e.key === ' ') && i >= 0 && items[i].tagName !== 'BUTTON') { e.preventDefault(); items[i].click(); }
                else if (e.key === 'Tab') window.closeSendMenu();
            });
            // A pick closes it: focus goes back to the row's ⋯
            pop.addEventListener('click', () => setTimeout(() => {
                const a = document.activeElement;
                if (!pop.isConnected && (!a || a === document.body || !a.isConnected)) back();
            }, 0));
            if (items[0]) items[0].focus({ preventScroll: true });
            return out;
        };

        // ---- Follow the page's update paths
        const prevRebuild = window.rebuildSongList;
        window.rebuildSongList = function () {
            // A redraw replaces the rows: keyboard focus stays on the same one
            const a = document.activeElement;
            const row = a && list.contains(a) ? a.closest(ROWS) : null;
            const at = row ? row.dataset.index : null;
            const cls = row && a !== row ? (a.classList[0] || null) : null;
            const out = prevRebuild.apply(this, arguments);
            if (reordering && (listLoading() || listSongs().length < 2)) setReorder(false);
            syncHead();
            syncRows();
            if (at !== null && isDesk() && !list.contains(document.activeElement)) {
                const again = list.querySelector(`${ROWS}[data-index="${at}"]`);
                const target = again && cls ? again.querySelector('.' + cls) : again;
                if (target) target.focus({ preventScroll: true });
            }
            return out;
        };
        const prevCrate = window.updateCrateRecords;
        if (typeof prevCrate === 'function') {
            window.updateCrateRecords = function () {
                const out = prevCrate.apply(this, arguments);
                syncHead();
                return out;
            };
        }
        const prevViewHook = viewChangedHook;
        viewChangedHook = function (opts) {
            if (prevViewHook) prevViewHook(opts);
            syncHead();
        };
        if (titleEl) new MutationObserver(syncHead).observe(titleEl, { childList: true, characterData: true, subtree: true });
        const countEl = document.querySelector('.sidebar-track-count');
        if (countEl) new MutationObserver(syncHead).observe(countEl, { childList: true, characterData: true, subtree: true });
        new MutationObserver(() => {
            if (!playerViewActive()) { setMenu(false, false); setReorder(false); }
            syncHead();
        }).observe(playerView, { attributes: true, attributeFilter: ['class'] });
        // Leaving the desktop layout: the rows lose their desktop keyboard model
        shellMq.addEventListener('change', () => {
            setMenu(false, false);
            setReorder(false);
            if (isDesk()) { syncRows(); return; }
            songRows().forEach((r) => {
                r.removeAttribute('tabindex');
                r.removeAttribute('aria-current');
                r.querySelectorAll('button[tabindex]').forEach((b) => b.removeAttribute('tabindex'));
            });
            list.removeAttribute('aria-label');
        });

        syncHead();
        syncRows();
    })();

    // ============================================================
    // DESKTOP NOW PLAYING (html.dv2, desktop step 6): the player view's
    // deck mode (#musicPlayerView.dv-deck; desktopBar opens and closes it)
    // as a page: a header (back, "Now Playing"), the turntable centred and
    // scaled to the main area over the cover's blurred backdrop, the song,
    // its artist and album and "Playing from <the playing playlist, or
    // Cloudflare, or Up next>" under it, and the lyrics sleeve beside it on
    // wide screens (below on narrower ones; gone while lyrics are off). The
    // deck's own transport and volume knob hide (the bar has them; their
    // DOM and syncs stay).
    // Its control bay keeps pitch and gets the turntable extras: crackle
    // (in step with Settings and the sidebar's) and ⋯ (Make a GIF, Show in
    // playlist, Play next, Add to queue). Same DOM as the phone's Now
    // Playing sheet: the new pieces are display:none off the desktop.
    // ============================================================
    (function desktopNowPlaying() {
        const $ = (id) => document.getElementById(id);
        const view = $('musicPlayerView');
        const main = view && view.querySelector('.music-main');
        const area = main && main.querySelector('.turntable-area');
        const deck = main && main.querySelector('.record-player');
        const info = $('dvNpInfo');
        const heading = $('dvNpHeading');
        if (!main || !area || !deck || !info || !heading) return;
        const isDesk = () => document.documentElement.classList.contains('dv2');
        const isOpen = () => isDesk() && view.classList.contains('active') && view.classList.contains('dv-deck');
        const fromName = $('dvNpFromName');
        const fromLine = fromName ? fromName.parentElement : null;
        const sleeve = $('vinylSleeve');
        const pitch = $('pitchTrack');
        const lyricsBox = $('sleeveLyrics');
        const menu = $('dvNpMenu');
        const moreBtn = $('dvNpMore');

        // ---- "Playing from": the queue, the Cloudflare list or the playing
        // playlist (another may have been on screen before; adopting one
        // makes it the playing one)
        function syncFrom() {
            if (!fromName) return;
            const name = playingFromName();
            if (fromName.textContent !== name) fromName.textContent = name;
            if (fromLine) fromLine.hidden = !name;
        }

        // ---- Layout: lyrics beside the turntable whenever that still leaves
        // the turntable a usable column, below it only when it wouldn't,
        // none while lyrics are off; the turntable (fixed-pixel art,
        // 1000x700) zooms to the room left. Below, the lyrics only peeked
        // out under the song on a 1024x768 page: the sung line and the
        // lyric controls sat below the fold, and nothing scrolled to them.
        const DECK_W = 1000, DECK_H = 700;
        const MIN_DECK_BESIDE = 360; // px of turntable column beside the lyrics
        let laidOut = '';
        function layout() {
            if (!isOpen()) return;
            const lyricsOn = !!lyricsEnabled;
            const cs = getComputedStyle(area);
            // The lyrics column: --dv-np-lyrics-w, clamp(260px, 26%, 340px)
            const lyricsW = Math.min(340, Math.max(260, area.clientWidth * 0.26));
            const room = area.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
                - (parseFloat(cs.columnGap) || 0) - lyricsW;
            const wide = lyricsOn && room >= MIN_DECK_BESIDE;
            main.classList.toggle('dv-np-wide', wide);
            main.classList.toggle('dv-np-nolyrics', !lyricsOn);
            const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
            const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
            const colGap = parseFloat(cs.columnGap) || 0;
            const rowGap = parseFloat(cs.rowGap) || 0;
            const side = wide && sleeve ? sleeve.getBoundingClientRect().width + colGap : 0;
            const w = area.clientWidth - padX - side;
            // Lyrics below: the top of their panel peeks out under the song
            const peek = lyricsOn && !wide ? 28 : 0;
            const h = area.clientHeight - padY - info.offsetHeight - rowGap - peek;
            const z = Math.max(0.34, Math.min(1.15, w / DECK_W, h / DECK_H));
            const key = z.toFixed(3);
            if (key !== laidOut) {
                laidOut = key;
                main.style.setProperty('--dv-np-zoom', key);
                main.style.setProperty('--dv-np-unzoom', (1 / z).toFixed(4));
                // A small deck: crackle shrinks to its icon so the bay holds it
                main.classList.toggle('dv-np-compact', z < 0.62);
            }
        }
        if (typeof ResizeObserver === 'function') {
            const ro = new ResizeObserver(() => layout());
            ro.observe(main);
            ro.observe(info);
        } else {
            window.addEventListener('resize', layout);
        }
        window.dvNpLyricsChanged = function () {
            if (!isOpen()) return;
            layout();
            // Lyrics turned off from the sleeve's own button: the sleeve goes,
            // so focus goes to the bar's lyrics button (it turns them back on)
            if (!lyricsEnabled && sleeve && sleeve.contains(document.activeElement)) {
                const b = $('dvBarLyrics');
                if (b) b.focus({ preventScroll: true });
            }
        };

        // ---- Pitch: a keyboard slider while the page shows (the deck's
        // drag stays); arrows ±1%, Page ±5%, Home/End the ends, 0 resets
        const syncPitch = () => {
            if (!pitch || !pitch.hasAttribute('role')) return;
            const v = Math.round(typeof currentPitch === 'number' ? currentPitch : 0);
            pitch.setAttribute('aria-valuenow', String(v));
            pitch.setAttribute('aria-valuetext', (v > 0 ? '+' : '') + v + '%');
        };
        const origSetPitch = window.setPitch;
        if (typeof origSetPitch === 'function') {
            window.setPitch = function () {
                const out = origSetPitch.apply(this, arguments);
                syncPitch();
                return out;
            };
        }
        if (pitch) {
            pitch.addEventListener('keydown', (e) => {
                if (!isOpen()) return;
                const now = typeof currentPitch === 'number' ? currentPitch : 0;
                let to = null;
                switch (e.key) {
                    case 'ArrowUp': case 'ArrowRight': to = now + 1; break;
                    case 'ArrowDown': case 'ArrowLeft': to = now - 1; break;
                    case 'PageUp': to = now + 5; break;
                    case 'PageDown': to = now - 5; break;
                    case 'Home': to = -25; break;
                    case 'End': to = 25; break;
                    case '0': to = 0; break;
                }
                if (to === null) return;
                e.preventDefault();
                window.setPitch(Math.round(to));
            });
        }

        // ---- Open / closed: the region, focus, the slider's semantics
        let marked = false;
        function syncOpen() {
            // The side panel hands the lyrics back first (desktop step 8)
            if (window.dvSidePanel) window.dvSidePanel.sync();
            const open = isOpen();
            if (open && !marked) {
                marked = true;
                main.setAttribute('role', 'region');
                main.setAttribute('aria-labelledby', 'dvNpHeading');
                if (pitch) {
                    pitch.setAttribute('role', 'slider');
                    pitch.tabIndex = 0;
                    pitch.setAttribute('aria-label', 'Pitch');
                    pitch.setAttribute('aria-orientation', 'vertical');
                    pitch.setAttribute('aria-valuemin', '-25');
                    pitch.setAttribute('aria-valuemax', '25');
                    syncPitch();
                }
                // The lyrics scroll on their own: a labelled stop for the keyboard
                if (lyricsBox) {
                    lyricsBox.setAttribute('role', 'region');
                    lyricsBox.setAttribute('aria-label', 'Lyrics');
                    lyricsBox.tabIndex = 0;
                }
            } else if (!open && marked) {
                marked = false;
                main.removeAttribute('role');
                main.removeAttribute('aria-labelledby');
                main.classList.remove('dv-np-wide', 'dv-np-nolyrics', 'dv-np-compact');
                if (pitch) ['role', 'tabindex', 'aria-label', 'aria-orientation', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'].forEach((a) => pitch.removeAttribute(a));
                // (the side panel keeps them while it holds the lyrics)
                if (lyricsBox && !(window.dvSidePanel && window.dvSidePanel.holdsLyrics())) ['role', 'aria-label', 'tabindex'].forEach((a) => lyricsBox.removeAttribute(a));
                setMenu(false, false);
            }
            if (open) { syncFrom(); syncCrackle(); layout(); }
        }
        window.dvNpOpened = function () {
            syncOpen();
            area.scrollTop = 0;
            heading.focus({ preventScroll: true });
        };
        new MutationObserver(syncOpen).observe(view, { attributes: true, attributeFilter: ['class'] });
        new MutationObserver(syncOpen).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        const back = $('dvNpBack');
        if (back) back.addEventListener('click', () => window.dvNowPlaying && window.dvNowPlaying.close());

        // Esc closes it (after any menu's own Esc, and never under a window)
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || e.defaultPrevented || !isOpen()) return;
            if (document.querySelector('.add-song-modal.active, .vgm-modal.active, .send-menu')) return;
            const t = e.target;
            if (t !== document.body && t !== document.documentElement
                && !(t.closest && t.closest('#musicPlayerView, #dvBar, #dvSide'))) return;
            e.preventDefault();
            if (window.dvNowPlaying) window.dvNowPlaying.close();
        });

        // ---- Crackle: the same switch as Settings and the sidebar's
        const crackleBtn = $('dvNpCrackle');
        const railCrackle = $('crackleBtn');
        function syncCrackle() {
            if (crackleBtn) crackleBtn.setAttribute('aria-pressed', crackleEnabled ? 'true' : 'false');
        }
        if (crackleBtn) crackleBtn.addEventListener('click', () => { toggleCrackle(); syncCrackle(); });
        if (railCrackle) new MutationObserver(syncCrackle).observe(railCrackle, { attributes: true, attributeFilter: ['data-crackle'] });

        // ---- ⋯: Make a GIF, Show in playlist, Play next and Add to queue
        // (the song playing, again: whichever list it came from) — a
        // popover over the page
        const items = () => (menu ? [...menu.querySelectorAll('[role="menuitem"]')] : []);
        function place() {
            const r = moreBtn.getBoundingClientRect();
            const mw = menu.offsetWidth, mh = menu.offsetHeight;
            const b = $('dvBar');
            const barTop = b && b.getClientRects().length ? b.getBoundingClientRect().top : innerHeight;
            const left = Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8));
            let top = r.bottom + 6;
            if (top + mh > barTop - 8) top = Math.max(8, r.top - mh - 6);
            menu.style.left = Math.round(left) + 'px';
            menu.style.top = Math.round(top) + 'px';
        }
        const closeNpMenu = () => setMenu(false, false);
        dvMenuClosers.add(closeNpMenu);
        function setMenu(open, focusBtn) {
            if (!menu || !moreBtn) return;
            if (!open && menu.hidden) return;
            if (open) dvMenuOpening(closeNpMenu);
            menu.hidden = !open;
            moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) {
                place();
                items()[0].focus({ preventScroll: true });
            } else if (focusBtn) {
                moreBtn.focus({ preventScroll: true });
            }
        }
        function showInPlaylist() {
            if (typeof currentRadioSong !== 'undefined' && currentRadioSong) {
                // (a queued or Cloudflare song isn't a radio pick)
                window.mToast(currentRadioSong._queued || currentRadioSong.cloud_key
                    ? 'This song isn’t in the playlist' : 'Radio track — not in this playlist');
                return;
            }
            if (!songsData[currentSongIndex] || !currentRowStarted()) {
                window.mToast('This song isn’t in the playlist');
                return;
            }
            const index = currentSongIndex;
            // The playing list is already behind the page: just leave it
            if (window.dvNowPlaying) window.dvNowPlaying.forget();
            if (!listIsPlaying()) collapseView();
            dvLeaveDeck();
            requestAnimationFrame(() => requestAnimationFrame(() => {
                const row = flashRow(index);
                if (row) row.focus({ preventScroll: true });
            }));
        }
        if (menu && moreBtn) {
            moreBtn.addEventListener('click', () => setMenu(menu.hidden, false));
            menu.addEventListener('click', (e) => {
                const it = e.target.closest('[data-dv-np]');
                if (!it) return;
                // Focus back on ⋯ first: the GIF window returns there
                setMenu(false, true);
                const action = it.dataset.dvNp;
                if (action === 'gif') window.openVinylGifModal();
                else if (action === 'next' || action === 'queue') queueSong(playingSong(), action === 'next');
                else showInPlaylist();
            });
            menu.addEventListener('keydown', (e) => {
                const list = items();
                const i = list.indexOf(document.activeElement);
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(false, true); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
                else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
                else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
                else if (e.key === 'Tab') { e.preventDefault(); setMenu(false, true); }
            });
            document.addEventListener('click', (e) => {
                if (!menu.hidden && !menu.contains(e.target) && !moreBtn.contains(e.target)) setMenu(false, false);
            });
            window.addEventListener('resize', () => setMenu(false, false));
            area.addEventListener('scroll', () => setMenu(false, false), { passive: true });
        }

        // ---- Follow the playing playlist (switches, adopting, renames)
        const after = (name, fn) => {
            const orig = window[name];
            if (typeof orig !== 'function') return;
            window[name] = function () {
                const out = orig.apply(this, arguments);
                fn();
                return out;
            };
        };
        const refresh = () => { if (isOpen()) syncFrom(); };
        after('updateCrateRecords', refresh);
        after('rebuildSongList', refresh);
        // (a song change ends here: a queued or Cloudflare song changes it too)
        after('updateAmpDisplay', refresh);
        const prevViewHook = viewChangedHook;
        viewChangedHook = function (opts) {
            if (prevViewHook) prevViewHook(opts);
            refresh();
        };

        syncCrackle();
        syncOpen();
    })();

    // ============================================================
    // DESKTOP SIDE PANEL (#dvPanel, desktop step 8): Up next and Lyrics on
    // the right of the page, above the bar, as two tabs. The bar's queue and
    // lyrics buttons open it on their tab and close it when it already shows
    // that tab; Esc (inside it) and its × close it too, focus going back to
    // the bar's button. Open/closed and the tab are remembered per device.
    // Up next is the queue window's own list (#queueBody, renderQueue and
    // friends): on the desktop it lives here, and openQueueModal opens the
    // panel instead of the window (phones and the app keep the window).
    // Under it, "Next from <the playing playlist, or Cloudflare>": its next
    // few songs in order (shuffle on: just a note, the order isn't known
    // ahead; renderQueue draws it, for the phone's window too). Lyrics
    // is the sleeve's own lyrics zone (#sleeveLyrics and its controls, fed
    // by the lyrics loader as always), moved in here while the tab shows,
    // except while Now Playing is open: its page shows them, and the tab
    // says so. The page narrows to make room (CSS: html.dv-panel).
    // ============================================================
    (function desktopPanel() {
        const $ = (id) => document.getElementById(id);
        const panel = $('dvPanel');
        const root = document.documentElement;
        if (!panel) return;
        const tabs = { queue: $('dvPanelTabQueue'), lyrics: $('dvPanelTabLyrics') };
        const bodies = { queue: $('dvPanelQueue'), lyrics: $('dvPanelLyrics') };
        if (!tabs.queue || !tabs.lyrics || !bodies.queue || !bodies.lyrics) return;
        const note = $('dvPanelLyricsNote');
        const closeBtn = $('dvPanelClose');
        const openers = { queue: $('dvBarQueue'), lyrics: $('dvBarLyrics') };
        const queueBody = $('queueBody');
        const queueHome = queueBody ? queueBody.parentNode : null;
        const zone = document.querySelector('.sleeve-lyrics-zone');
        const zoneHome = zone ? zone.parentNode : null;
        const zoneNext = zone ? zone.nextElementSibling : null;
        const lyricsBox = $('sleeveLyrics');
        const KEY = 'dvPanel';

        let tab = 'queue';
        let open = false;
        try {
            const v = localStorage.getItem(KEY);
            if (v === 'queue' || v === 'lyrics') { tab = v; open = true; }
        } catch (e) {}
        const save = () => { try { localStorage.setItem(KEY, open ? tab : 'closed'); } catch (e) {} };

        const isDesk = () => root.classList.contains('dv2');
        // It shows on the desktop once something is loaded (the bar shows)
        const canShow = () => isDesk() && root.classList.contains('dv2-bar');
        const shown = () => open && canShow();
        const npOpen = () => isDesk() && !!(window.dvNowPlaying && window.dvNowPlaying.isOpen());
        const usable = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && !el.disabled;
        const holdsLyrics = () => !!zone && zone.parentNode === bodies.lyrics;

        // The lyrics scroll on their own: a labelled stop for the keyboard
        // (Now Playing marks them the same way while it shows them)
        function markLyrics() {
            if (!lyricsBox) return;
            if (holdsLyrics()) {
                lyricsBox.setAttribute('role', 'region');
                lyricsBox.setAttribute('aria-label', 'Lyrics');
                lyricsBox.tabIndex = 0;
            } else if (!npOpen() && lyricsBox.hasAttribute('role')) {
                ['role', 'aria-label', 'tabindex'].forEach((a) => lyricsBox.removeAttribute(a));
            }
        }
        // The line being sung, in the middle (a move resets the scroll)
        function centreLyric() {
            if (!lyricsBox || !holdsLyrics()) return;
            const act = lyricsBox.querySelector('.lyrics-line.active');
            if (!act) return;
            const a = act.getBoundingClientRect(), b = lyricsBox.getBoundingClientRect();
            lyricsBox.scrollTop += (a.top + a.height / 2) - (b.top + b.height / 2);
        }

        function sync() {
            const on = shown();
            if (root.classList.contains('dv-panel') !== on) root.classList.toggle('dv-panel', on);
            if (panel.dataset.tab !== tab) panel.dataset.tab = tab;
            for (const k of ['queue', 'lyrics']) {
                const sel = k === tab;
                if (tabs[k].getAttribute('aria-selected') !== String(sel)) tabs[k].setAttribute('aria-selected', String(sel));
                if (tabs[k].tabIndex !== (sel ? 0 : -1)) tabs[k].tabIndex = sel ? 0 : -1;
                if (bodies[k].hidden === sel) bodies[k].hidden = !sel;
            }
            // Up next: here on the desktop (with the bar), in its window otherwise
            if (queueBody && queueHome) {
                const want = canShow() ? bodies.queue : queueHome;
                if (queueBody.parentNode !== want) {
                    want.appendChild(queueBody);
                    renderQueue();
                }
            }
            // Lyrics: here while the tab shows, unless Now Playing shows them
            if (zone && zoneHome) {
                const here = on && tab === 'lyrics' && !npOpen();
                if (here && !holdsLyrics()) {
                    bodies.lyrics.appendChild(zone);
                    requestAnimationFrame(centreLyric);
                } else if (!here && zone.parentNode !== zoneHome) {
                    zoneHome.insertBefore(zone, zoneNext && zoneNext.parentNode === zoneHome ? zoneNext : null);
                }
                markLyrics();
            }
            if (note) {
                const hide = !(tab === 'lyrics' && npOpen());
                if (note.hidden !== hide) note.hidden = hide;
            }
            if (openers.queue) {
                const pressed = on && tab === 'queue' ? 'true' : 'false';
                if (openers.queue.getAttribute('aria-pressed') !== pressed) openers.queue.setAttribute('aria-pressed', pressed);
            }
            if (typeof window.dvSyncLyricsBtn === 'function') window.dvSyncLyricsBtn();
            if (on && tab === 'queue') refreshQueue();
        }

        function show(t, focus) {
            tab = t;
            open = true;
            save();
            sync();
            if (focus && shown() && usable(tabs[tab])) tabs[tab].focus({ preventScroll: true });
        }
        function hide() {
            const from = tab;
            const inside = panel.contains(document.activeElement);
            open = false;
            save();
            sync();
            // Focus was in the panel: back to the bar's button for that tab
            if (inside) {
                const to = usable(openers[from]) ? openers[from] : openers.queue;
                if (usable(to)) to.focus({ preventScroll: true });
            }
        }
        // The bar's buttons: open on that tab (lyrics turned on), or close
        function toggle(t) {
            if (shown() && tab === t) { hide(); return; }
            if (t === 'lyrics' && !lyricsEnabled) toggleLyrics();
            show(t, true);
        }

        window.dvSidePanel = {
            sync,
            toggle,
            open: (t) => show(t === 'lyrics' ? 'lyrics' : 'queue', true),
            close: () => { if (open) hide(); },
            isOpen: shown,
            showing: (t) => shown() && tab === t,
            holdsLyrics,
        };

        // ---- Tabs: click, or ←/→/Home/End (they follow focus)
        const order = ['queue', 'lyrics'];
        for (const k of order) {
            tabs[k].addEventListener('click', () => show(k, false));
            tabs[k].addEventListener('keydown', (e) => {
                let to = null;
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') to = order[(order.indexOf(k) + 1) % order.length];
                else if (e.key === 'Home') to = order[0];
                else if (e.key === 'End') to = order[order.length - 1];
                if (!to) return;
                e.preventDefault();
                show(to, true);
            });
        }
        if (closeBtn) closeBtn.addEventListener('click', hide);
        // Esc inside the panel closes it (a menu or window handles its own first)
        panel.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            if (document.querySelector('.add-song-modal.active, .vgm-modal.active, .send-menu')) return;
            e.preventDefault();
            hide();
        });

        // ---- Up next: the queue window's list, here
        const origOpenQueue = window.openQueueModal;
        window.openQueueModal = function () {
            if (canShow()) { show('queue', true); return; }
            return origOpenQueue.apply(this, arguments);
        };

        // What the list shows (with "Next from", renderQueue's own:
        // nextFrom): re-rendered only when that changes
        function signature() {
            const now = playingSong();
            const next = nextFrom();
            const rows = next.rows.map((r) => (r.key !== undefined ? r.key : r.index) + ':' + r.song.title + ':' + r.song.cover).join(',');
            return [now ? now.title + '|' + now.artist + '|' + now.cover : '', currentSongIndex, shuffleMode, loopMode, next.name, rows].join('~');
        }
        let lastSig = null;
        function refreshQueue() {
            if (!queueBody || queueBody.parentNode !== bodies.queue) return;
            if (signature() !== lastSig) renderQueue();
        }

        // Focus survives a re-render: the same button on the same row (or the
        // one now in its place), the new first row after a play, a moved row
        let focusAfter = null;
        const ROW_BTNS = ['queue-item-play', 'queue-item-remove', 'dv-nf-row'];
        function focusSpot() {
            const a = document.activeElement;
            if (!a || !queueBody.contains(a)) return null;
            const q = a.closest('[data-qindex]');
            const cls = ROW_BTNS.find((c) => a.classList.contains(c)) || '';
            return { q: q ? parseInt(q.dataset.qindex, 10) : null, cls };
        }
        function restoreFocus(spot) {
            if (!spot) return;
            const a = document.activeElement;
            if (a && a !== document.body && a.isConnected && queueBody.contains(a)) return;
            let to = null;
            if (spot.q !== null) {
                const items = [...queueBody.querySelectorAll('.queue-item[data-qindex]')];
                if (items.length) {
                    const li = items[Math.min(spot.q, items.length - 1)];
                    to = (spot.cls && li.querySelector('.' + spot.cls)) || li.querySelector('.queue-item-play');
                }
            }
            if (!to) to = queueBody.querySelector('.queue-item-play, .dv-nf-row');
            (to || bodies.queue).focus({ preventScroll: true });
            if (to) to.scrollIntoView({ block: 'nearest' });
        }
        function decorate() {
            // Each row's buttons say which song they're for
            queueBody.querySelectorAll('.queue-item[data-qindex]').forEach((li) => {
                const t = (li.querySelector('.queue-item-title') || {}).textContent || '';
                const play = li.querySelector('.queue-item-play');
                const rm = li.querySelector('.queue-item-remove');
                if (play) {
                    play.setAttribute('aria-label', 'Play now: ' + t);
                    play.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
                }
                if (rm) rm.setAttribute('aria-label', 'Remove from queue: ' + t);
            });
        }
        const origRender = window.renderQueue;
        window.renderQueue = function () {
            const here = !!queueBody && queueBody.parentNode === bodies.queue;
            const spot = here ? (focusAfter || focusSpot()) : null;
            focusAfter = null;
            const out = origRender.apply(this, arguments);
            // (nothing drawn while a drag holds it back: the drop draws)
            if (here && out !== false) {
                decorate();
                lastSig = signature();
                restoreFocus(spot);
            }
            return out;
        };
        // Playing a queued song drops the ones before it: focus the new first.
        // (A "Next from" song plays from renderQueue's own click handler.)
        bodies.queue.addEventListener('click', (e) => {
            if (e.target.closest('.queue-item-play, .queue-item-info')) {
                const a = document.activeElement;
                if (a && queueBody.contains(a)) focusAfter = { q: 0, cls: 'queue-item-play' };
            }
        }, true);
        // Alt+↑/↓ moves a queued song (the drag handle's keyboard twin)
        bodies.queue.addEventListener('keydown', (e) => {
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            const li = e.target.closest && e.target.closest('.queue-item[data-qindex]');
            if (!li) return;
            e.preventDefault();
            const i = parseInt(li.dataset.qindex, 10);
            const j = i + (e.key === 'ArrowUp' ? -1 : 1);
            if (!(i >= 0 && i < playQueue.length && j >= 0 && j < playQueue.length)) return;
            [playQueue[i], playQueue[j]] = [playQueue[j], playQueue[i]];
            const cls = ['queue-item-play', 'queue-item-remove'].find((c) => e.target.classList.contains(c)) || 'queue-item-play';
            focusAfter = { q: j, cls };
            afterQueueChange();
        });

        // ---- Keep up: the song (the bar's title, the end of a song change),
        // shuffle and repeat, the playing list's songs and name, the page's
        // scope, the bar, and Now Playing opening and closing
        const refresh = () => { if (shown() && tab === 'queue') refreshQueue(); };
        const meta = document.querySelector('#dvBar .dv-bar-meta');
        if (meta) new MutationObserver(refresh).observe(meta, { childList: true, characterData: true, subtree: true });
        ['dvBarShuffle', 'dvBarLoop'].forEach((id) => {
            const el = $(id);
            if (el) new MutationObserver(refresh).observe(el, { attributes: true, attributeFilter: ['data-mode'] });
        });
        const after = (name, fn) => {
            const orig = window[name];
            if (typeof orig !== 'function') return;
            window[name] = function () {
                const out = orig.apply(this, arguments);
                fn();
                return out;
            };
        };
        after('rebuildSongList', refresh);
        after('updateCrateRecords', refresh);
        // (a song change ends here, its index and radio state settled)
        after('updateAmpDisplay', refresh);
        new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
        const view = $('musicPlayerView');
        if (view) new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['class'] });

        sync();
    })();

    // ============================================================
    // DESKTOP AVATAR MENU (#dvAcct, desktop step 9): the user's initial at
    // the top right of every desktop page. It opens a menu (a menu button:
    // the arrows, Home and End move, Esc and Tab close it, focus back on the
    // avatar; a click outside closes it): who you are, Your listening (the
    // stats window), Bring your music over (the chooser), Settings on its
    // Playback, Appearance or Account tab, Install the app (only while the
    // browser offers it: the head script keeps its beforeinstallprompt) and
    // Log out (the phone You page's logout form, with its CSRF token).
    // A window opened from it hands focus back to the avatar when it closes.
    // ============================================================
    (function desktopAccount() {
        const $ = (id) => document.getElementById(id);
        const btn = $('dvAcctBtn');
        const pop = $('dvAcctPop');
        const menu = $('dvAcctMenu');
        if (!btn || !pop || !menu) return;
        const nameEl = $('dvAcctName');
        const subEl = $('dvAcctSub');
        const installItem = menu.querySelector('[data-dv-acct="install"]');
        const inBrowserTab = window.matchMedia('(display-mode: browser)');
        let installed = false;
        const items = () => [...menu.querySelectorAll('[role="menuitem"]')].filter((b) => !b.hidden);
        const isOpen = () => !pop.hidden;

        const closeAcct = () => { if (isOpen()) setOpen(false, false); };
        dvMenuClosers.add(closeAcct);
        function setOpen(open, focusBtn) {
            if (open) dvMenuOpening(closeAcct);
            if (open && installItem) installItem.hidden = !window.__installPrompt || installed || !inBrowserTab.matches;
            pop.hidden = !open;
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) {
                const first = items()[0];
                if (first) first.focus({ preventScroll: true });
            } else if (focusBtn) btn.focus({ preventScroll: true });
        }

        async function install() {
            const prompt = window.__installPrompt;
            if (!prompt) return;
            window.__installPrompt = null; // a prompt can be shown once
            try {
                await prompt.prompt();
                const choice = await prompt.userChoice;
                if (choice && choice.outcome === 'accepted') window.mToast('Installing: open Music from its new icon.');
            } catch (e) { /* the browser said no */ }
        }
        window.addEventListener('appinstalled', () => { installed = true; });

        btn.addEventListener('click', () => setOpen(!isOpen(), false));
        // Arrow down / up on the avatar opens the menu on its first / last item
        btn.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            setOpen(true, false);
            if (e.key === 'ArrowUp') {
                const list = items();
                list[list.length - 1].focus();
            }
        });
        menu.addEventListener('click', (e) => {
            const item = e.target.closest('[data-dv-acct]');
            if (!item) return;
            const what = item.dataset.dvAcct;
            // Focus back on the avatar first: the window that opens returns there
            setOpen(false, true);
            if (what === 'stats') window.showStatsModal();
            else if (what === 'keys') { if (window.dvKeys) window.dvKeys.open(); }
            else if (what === 'bring') window.showBringMusicModal();
            else if (what === 'playback' || what === 'appearance' || what === 'source' || what === 'account') {
                window.showSettingsModal();
                setSettingsTab(what); // it opens on Playback
            } else if (what === 'install') install();
            else if (what === 'logout') {
                const form = document.querySelector('.m-you-logout-form');
                if (!form) return;
                if (typeof form.requestSubmit === 'function') form.requestSubmit();
                else form.submit();
            }
        });
        menu.addEventListener('keydown', (e) => {
            const list = items();
            const i = list.indexOf(document.activeElement);
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false, true); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
            else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
            else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
            // Tab goes on from the avatar (the menu is gone by then)
            else if (e.key === 'Tab') setOpen(false, true);
        });
        document.addEventListener('click', (e) => {
            if (isOpen() && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false, false);
        });
        // Leaving the desktop (narrowed to a phone) closes it
        new MutationObserver(() => {
            if (isOpen() && !htmlEl.classList.contains('dv2')) setOpen(false, false);
        }).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });

        // ---- A name or email saved in Settings reaches the menu and the label
        function syncLabel() {
            const name = nameEl ? nameEl.textContent.trim() : '';
            const sub = subEl && !subEl.hidden ? subEl.textContent.trim() : '';
            const who = name && name !== 'Your account' ? name : (sub || 'your account');
            btn.setAttribute('aria-label', 'Account: ' + who);
            btn.title = who;
        }
        const origName = window.mOnAccountName;
        window.mOnAccountName = function (name) {
            const out = typeof origName === 'function' ? origName.apply(this, arguments) : undefined;
            const clean = String(name || '').trim();
            if (clean && clean !== 'New member' && clean !== 'Spotify listener' && nameEl) nameEl.textContent = clean;
            syncLabel();
            return out;
        };
        const origEmail = window.mOnAccountEmail;
        window.mOnAccountEmail = function (email) {
            const out = typeof origEmail === 'function' ? origEmail.apply(this, arguments) : undefined;
            const clean = String(email || '').trim();
            if (clean && subEl) {
                subEl.textContent = clean;
                subEl.hidden = false;
            }
            syncLabel();
            return out;
        };
    })();

    // ============================================================
    // DESKTOP WINDOWS (desktop step 10): on the desktop the page's windows
    // (.add-song-modal: Settings, Your listening, Import, Add songs, Edit
    // playlist, Bring your music over, Keyboard shortcuts...; and the GIF
    // maker) act as dialogs. One that opens takes focus (what it focused
    // itself, else its first control) and the page behind it goes inert
    // (out of the Tab order and the accessibility tree); Esc closes the top
    // one (unless it handles Esc itself, or can't be dismissed: the member
    // welcome); one that closes hands focus back to what opened it. Phones
    // keep their own layers (the phone shell's inert stack): nothing here
    // runs outside html.dv2.
    // ============================================================
    (function desktopDialogs() {
        const $ = (id) => document.getElementById(id);
        const isDesk = () => htmlEl.classList.contains('dv2');
        const WINDOWS = '.add-song-modal, .vgm-modal';
        const OPEN = '.add-song-modal.active, .vgm-modal.active';
        // The page around the windows (they live after it, in the body),
        // with the offers at its top
        const PAGE = ['dvSkip', 'appUpdateOffer', 'pendingShareOffer', 'dvSide', 'music-section', 'dvPanel', 'dvBar'].map($).filter(Boolean);
        const HIDE = {
            settingsModal: 'hideSettingsModal',
            statsModal: 'hideStatsModal',
            spotifyImportModal: 'hideSpotifyImportModal',
            addSongModal: 'hideAddSongModal',
            playlistEditModal: 'hidePlaylistEditModal',
            bringMusicModal: 'hideBringMusicModal',
            queueModal: 'hideQueueModal',
            scanModal: 'hideScanModal',
            mAddToSheet: 'mHideAddToSheet',
            vinylGifModal: 'closeVinylGifModal',
            dvKeysModal: 'dvHideKeys',
        };
        const NO_ESC = ['memberWelcomeModal'];
        const FOCUSABLE = 'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        const usable = (el) => !!el && el.isConnected && el !== document.body && !el.disabled
            && !(el.closest && el.closest('[inert]')) && el.getClientRects().length > 0;
        const stack = []; // { el, opener }, bottom to top
        let pageInert = false;
        // The last thing focused outside every window: the opener when a
        // window focuses its own field as it opens
        let lastOutside = null;
        document.addEventListener('focusin', (e) => {
            if (e.target && e.target.closest && !e.target.closest(WINDOWS)) lastOutside = e.target;
        }, true);

        function firstControl(win) {
            const all = [...win.querySelectorAll(FOCUSABLE)].filter((el) => usable(el) && getComputedStyle(el).visibility !== 'hidden');
            return all.find((el) => !el.matches('.add-song-modal-close, .vgm-close')) || all[0] || null;
        }
        // Focus went with the window (or never left it)
        function lost(win) {
            const a = document.activeElement;
            return !a || a === document.body || win.contains(a) || !a.isConnected || a.getClientRects().length === 0;
        }
        function sync() {
            const desk = isDesk();
            const open = desk ? [...document.querySelectorAll(OPEN)] : [];
            const inert = open.length > 0;
            if (inert !== pageInert) {
                pageInert = inert;
                PAGE.forEach((el) => { el.inert = inert; });
            }
            // Closed ones leave the stack; focus goes back to their opener
            for (let i = stack.length - 1; i >= 0; i--) {
                if (open.includes(stack[i].el)) continue;
                const gone = stack.splice(i, 1)[0];
                if (!desk || !lost(gone.el)) continue;
                const top = stack[stack.length - 1];
                const back = usable(gone.opener) ? gone.opener : (top ? firstControl(top.el) : null);
                if (back) back.focus({ preventScroll: true });
            }
            // New ones: remember what opened them, then move focus in
            open.forEach((el) => {
                if (stack.some((x) => x.el === el)) return;
                const a = document.activeElement;
                const opener = a && a !== document.body && !el.contains(a) ? a : lastOutside;
                stack.push({ el, opener });
                requestAnimationFrame(() => {
                    if (!el.matches(OPEN) || el.contains(document.activeElement)) return;
                    const to = firstControl(el);
                    if (to) to.focus({ preventScroll: true });
                });
            });
        }
        // A window's body that scrolls with nothing focusable in it (Your
        // listening's list, ...) is a Tab stop, so the keyboard can scroll
        // it: a labelled region (the window's title). Desktop step 11; only
        // while it scrolls, only on the desktop (the attributes go again
        // otherwise, so phones and the app are as before).
        const SCROLLS = /(auto|scroll)/;
        function markScrollers() {
            const desk = isDesk();
            document.querySelectorAll(WINDOWS).forEach((win) => {
                const open = desk && win.matches(OPEN);
                const title = win.querySelector('.add-song-modal-title, h2, h1');
                win.querySelectorAll(open ? '*' : '[data-dv-scrollstop]').forEach((el) => {
                    const marked = el.hasAttribute('data-dv-scrollstop');
                    let want = false;
                    if (open && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1) {
                        want = SCROLLS.test(getComputedStyle(el).overflowY)
                            && ![...el.querySelectorAll(FOCUSABLE)].some((f) => f.getClientRects().length > 0);
                    }
                    if (want && !marked) {
                        el.setAttribute('data-dv-scrollstop', '');
                        el.tabIndex = 0;
                        el.setAttribute('role', 'region');
                        if (title && title.id) el.setAttribute('aria-labelledby', title.id);
                        else el.setAttribute('aria-label', (title && title.textContent.trim()) || 'Window content');
                    } else if (!want && marked) {
                        ['data-dv-scrollstop', 'tabindex', 'role', 'aria-labelledby', 'aria-label'].forEach((a) => el.removeAttribute(a));
                    }
                });
            });
        }
        let queued = false;
        const queue = () => {
            if (queued) return;
            queued = true;
            queueMicrotask(() => { queued = false; sync(); markScrollers(); });
        };
        const watch = new MutationObserver(queue);
        document.querySelectorAll(WINDOWS).forEach((w) => watch.observe(w, { attributes: true, attributeFilter: ['class'] }));
        watch.observe(htmlEl, { attributes: true, attributeFilter: ['class'] });
        // Their content arriving (the stats loading, a search's results)
        let contentQueued = false;
        const contentWatch = new MutationObserver(() => {
            if (contentQueued || !document.querySelector(OPEN)) return;
            contentQueued = true;
            requestAnimationFrame(() => { contentQueued = false; markScrollers(); });
        });
        document.querySelectorAll(WINDOWS).forEach((w) => contentWatch.observe(w, { childList: true, subtree: true }));
        window.addEventListener('resize', () => { if (document.querySelector(OPEN)) markScrollers(); });

        // Esc closes the top window (after its own Esc, if it has one)
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || e.defaultPrevented || !isDesk()) return;
            const top = stack[stack.length - 1];
            if (!top || !top.el.matches(OPEN) || NO_ESC.includes(top.el.id)) return;
            e.preventDefault();
            const hide = HIDE[top.el.id] ? window[HIDE[top.el.id]] : null;
            if (typeof hide === 'function') { hide(); return; }
            const btn = top.el.querySelector('.add-song-modal-close, .vgm-close');
            if (btn) btn.click();
        });
        sync();
    })();

    // ============================================================
    // DESKTOP KEYBOARD (desktop step 10): shortcuts, "Skip to content" and
    // the Keyboard shortcuts window ("?", and the avatar menu).
    // The shortcuts (html.dv2 only; never while typing in a field, under a
    // window or with a menu open; the media keys stay mediaSession's):
    //   Space          play / pause
    //   Ctrl/⌘ + → ←   next / previous song
    //   Shift + → ←    forward / back 5 seconds
    //   Ctrl/⌘ + ↑ ↓   volume up / down (10%)
    //   M L S R        mute, like, shuffle, repeat
    //   N Q Y          Now Playing, Up next, lyrics (open and close)
    //   ?              the Keyboard shortcuts window
    // ("/" and Ctrl/⌘+K open Search: desktopSearch; Esc closes what's on
    // top: each part's own.) They press the bar's own buttons, so they do
    // what a click does, and nothing while the bar isn't there. Space and
    // the arrows leave a focused control its own meaning (a button's
    // Space, a slider's arrows, a song row's Space); the Ctrl/⌘ arrows
    // always go to the player.
    // ============================================================
    (function desktopKeys() {
        const $ = (id) => document.getElementById(id);
        const isDesk = () => htmlEl.classList.contains('dv2');
        const usable = (el) => !!el && el.isConnected && !el.disabled
            && !(el.closest && el.closest('[inert]')) && el.getClientRects().length > 0;
        const press = (id) => {
            const b = $(id);
            if (!usable(b)) return false;
            b.click();
            return true;
        };
        const TEXT = /^(text|search|email|url|tel|password|number|date|datetime-local|month|time|week)$/i;
        function typing(t) {
            if (!t || t.nodeType !== 1) return false;
            if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
            return t.tagName === 'INPUT' && TEXT.test(t.type || 'text');
        }
        // Controls with their own Space (and arrows)
        const OWN_SPACE = 'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="slider"], [role="checkbox"], [role="switch"], [role="option"], [role="radio"], .song-list-item[tabindex]';
        const SLIDERS = '[role="slider"], input[type="range"]';
        // A window or an open menu has the keys
        function covered() {
            if (document.querySelector('.add-song-modal.active, .vgm-modal.active, .send-menu')) return true;
            return [...document.querySelectorAll('[role="menu"]')].some((m) => m.getClientRects().length > 0);
        }
        function volumeBy(d) {
            const range = $('dvBarVolume');
            if (!usable(range) || typeof setVolume !== 'function') return false;
            setVolume(Math.max(0, Math.min(100, Math.round(currentVolume) + d)));
            return true;
        }

        // ---- The Keyboard shortcuts window (a dialog: desktopDialogs)
        const keysModal = $('dvKeysModal');
        if (keysModal && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '')) {
            keysModal.querySelectorAll('.dv-key-mod').forEach((k) => { k.textContent = '⌘'; });
        }
        const keysOpen = () => !!keysModal && keysModal.classList.contains('active');
        function openKeys() {
            if (!keysModal || !isDesk()) return;
            keysModal.classList.add('active');
        }
        function closeKeys() {
            if (keysModal) keysModal.classList.remove('active');
        }
        window.dvKeys = { open: openKeys, close: closeKeys, isOpen: keysOpen };
        window.dvHideKeys = closeKeys;
        if (keysModal) {
            keysModal.addEventListener('click', (e) => {
                if (e.target.closest('[data-dv-keys-close]')) closeKeys();
            });
        }
        // Into a phone shell: it's a desktop window
        new MutationObserver(() => {
            if (!isDesk() && keysOpen()) closeKeys();
        }).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });

        // ---- Skip to content: the page's heading (the Search page's field)
        const skip = $('dvSkip');
        function pageTarget() {
            if (window.dvNowPlaying && window.dvNowPlaying.isOpen()) return $('dvNpHeading');
            if (window.dvSearch && window.dvSearch.isOpen()) return $('mSearchInput');
            if (playerViewActive()) return $('dvPlName');
            return $('mGreeting');
        }
        if (skip) {
            skip.addEventListener('click', (e) => {
                e.preventDefault();
                const to = pageTarget();
                if (!to) return;
                if (to.tagName !== 'INPUT' && !to.hasAttribute('tabindex')) to.tabIndex = -1;
                to.focus();
            });
        }

        // ---- Ctrl/⌘ + arrows: first (the capture phase), so a list's or a
        // slider's own arrows never see them
        window.addEventListener('keydown', (e) => {
            if (!isDesk() || e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey) return;
            if (e.ctrlKey === e.metaKey) return; // one of them
            const k = e.key;
            if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'ArrowUp' && k !== 'ArrowDown') return;
            if (typing(e.target) || covered()) return;
            const done = k === 'ArrowRight' ? press('dvBarNext')
                : k === 'ArrowLeft' ? press('dvBarPrev')
                    : volumeBy(k === 'ArrowUp' ? 10 : -10);
            if (!done) return;
            e.preventDefault();
            e.stopPropagation();
        }, true);

        // ---- The rest: after the page's own key handlers
        const LETTERS = { m: 'dvBarMute', l: 'dvBarLike', s: 'dvBarShuffle', r: 'dvBarLoop', q: 'dvBarQueue', y: 'dvBarLyrics' };
        document.addEventListener('keydown', (e) => {
            if (!isDesk() || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
            const t = e.target;
            if (typing(t)) return;
            const k = e.key;
            // ? opens this list (and closes it again)
            if (k === '?') {
                if (keysOpen()) { e.preventDefault(); closeKeys(); return; }
                if (covered()) return;
                e.preventDefault();
                openKeys();
                return;
            }
            if (covered()) return;
            if (e.shiftKey) {
                if (k !== 'ArrowLeft' && k !== 'ArrowRight') return;
                if (t && t.closest && t.closest(SLIDERS)) return;
                if (!usable($('dvBarSeek')) || typeof window.dvSeekBy !== 'function') return;
                e.preventDefault();
                window.dvSeekBy(k === 'ArrowRight' ? 5 : -5);
                return;
            }
            if (k === ' ' || k === 'Spacebar') {
                if (t && t.closest && t.closest(OWN_SPACE)) return;
                if (!usable($('dvBarPlay'))) return;
                e.preventDefault(); // (and no page scroll)
                if (!e.repeat) press('dvBarPlay');
                return;
            }
            if (e.repeat || k.length !== 1) return;
            const key = k.toLowerCase();
            if (key === 'n') {
                const np = window.dvNowPlaying;
                if (!np || !usable($('dvBarDeck'))) return;
                e.preventDefault();
                if (np.isOpen()) np.close(); else np.open(document.activeElement);
                return;
            }
            if (LETTERS[key] && press(LETTERS[key])) e.preventDefault();
        });
    })();

    // ============================================================
    // DESKTOP MOTION AND POLISH (desktop step 11): what CSS can't do alone.
    // The first dozen cards or rows of a page fade in one after another
    // when the page is first shown (Home, a playlist page once its songs
    // are there, the Search page), not on every redraw; the turntable's
    // platter spins up and down instead of starting and stopping dead; the
    // blurred cover behind Now Playing cross-fades to the next song's; a
    // liked song row's ♥ pops; the playlist page's column labels, stuck at
    // the top, get a band of their own under the avatar. Nothing here runs
    // with less motion asked for (the band excepted: it isn't motion).
    // ============================================================
    (function desktopPolish() {
        const $ = (id) => document.getElementById(id);
        const isDesk = () => htmlEl.classList.contains('dv2');
        const crate = $('vinylCrateView');
        const view = $('musicPlayerView');
        const page = $('musicSidebar');
        const list = $('songList');
        const deckOpen = () => !!view && view.classList.contains('active') && view.classList.contains('dv-deck');
        const ROWS = '.song-list-item:not(.discover-item):not(.radio-song-item)';

        // ---- Home: its cards, each time it comes back (and on load)
        const homeShown = () => !!crate && !crate.classList.contains('hidden') && !htmlEl.classList.contains('dv-search');
        const staggerHome = () => {
            if (!crate || !homeShown()) return;
            dvStagger(inReadingOrder([...crate.querySelectorAll('.recent-song:not([hidden]), .record-card, .crate-new-tile')]));
        };
        if (crate) {
            let was = homeShown();
            const onHome = () => {
                const now = homeShown();
                if (now && !was) staggerHome();
                was = now;
            };
            new MutationObserver(onHome).observe(crate, { attributes: true, attributeFilter: ['class'] });
            new MutationObserver(onHome).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });
            if (isDesk()) requestAnimationFrame(staggerHome);
        }

        // ---- A playlist page: its rows, once its songs are on screen
        let rowsFor = null; // the list whose rows have faded in on this showing
        const plShown = () => !!view && view.classList.contains('active') && !view.classList.contains('dv-deck');
        function staggerRows() {
            if (!list || !plShown() || listLoading() || !isDesk()) return;
            const id = String(listId());
            if (rowsFor === id) return;
            rowsFor = id;
            dvStagger([...list.querySelectorAll(ROWS)].filter((r) => !r.classList.contains('m-filtered-out')));
        }
        if (view) {
            new MutationObserver(() => {
                if (!plShown()) rowsFor = null;
                else staggerRows();
            }).observe(view, { attributes: true, attributeFilter: ['class'] });
        }
        const prevRebuild = window.rebuildSongList;
        if (typeof prevRebuild === 'function') {
            window.rebuildSongList = function () {
                const out = prevRebuild.apply(this, arguments);
                staggerRows();
                return out;
            };
        }

        // ---- The Search page: its first screen (recent searches, playlists)
        if (searchPage) {
            let was = htmlEl.classList.contains('dv-search');
            new MutationObserver(() => {
                const now = htmlEl.classList.contains('dv-search');
                if (now && !was) {
                    requestAnimationFrame(() => dvStagger([...searchPage.querySelectorAll('.m-recent-row, .m-rp-tile, .m-sr-row')]));
                }
                was = now;
            }).observe(htmlEl, { attributes: true, attributeFilter: ['class'] });
        }

        // ---- A song row's ♥ pops when it likes (the row's own handler first)
        if (list) {
            list.addEventListener('click', (e) => {
                const fav = e.target.closest && e.target.closest('.song-fav-btn');
                if (!fav || !isDesk()) return;
                const was = fav.classList.contains('is-fav');
                setTimeout(() => {
                    if (!was && fav.isConnected && fav.classList.contains('is-fav')) dvPop(fav);
                }, 0);
            }, true);
        }

        // ---- The platter spins up and down (Now Playing): the CSS runs the
        // spin while .playing; this eases its speed in, and out (keeping it
        // running a moment longer with .dv-spin-down)
        const vinylEl = $('vinyl');
        if (vinylEl && typeof vinylEl.getAnimations === 'function') {
            const SPIN_MS = 320;
            let raf = 0;
            let rate = vinylEl.classList.contains('playing') ? 1 : 0;
            const spin = () => vinylEl.getAnimations().find((a) => a.animationName === 'spin') || null;
            const settle = () => {
                cancelAnimationFrame(raf);
                raf = 0;
                vinylEl.classList.remove('dv-spin-down');
                const a = spin();
                if (a && a.playbackRate !== 1) a.playbackRate = 1;
            };
            const ramp = (up) => {
                cancelAnimationFrame(raf);
                if (!up) vinylEl.classList.add('dv-spin-down');
                const from = Math.max(0, Math.min(1, rate));
                const start = performance.now();
                const tick = (now) => {
                    const a = spin();
                    const t = Math.min(1, (now - start) / SPIN_MS);
                    const k = 1 - (1 - t) * (1 - t); // ease out
                    rate = up ? from + (1 - from) * k : from * (1 - k);
                    if (a) a.playbackRate = rate;
                    if (t < 1) { raf = requestAnimationFrame(tick); return; }
                    raf = 0;
                    if (!up) {
                        vinylEl.classList.remove('dv-spin-down');
                        if (a) a.playbackRate = 1; // (paused by then)
                    }
                };
                const a = spin();
                if (a) a.playbackRate = from;
                raf = requestAnimationFrame(tick);
            };
            let playing = vinylEl.classList.contains('playing');
            new MutationObserver(() => {
                const now = vinylEl.classList.contains('playing');
                if (now === playing) return;
                playing = now;
                if (!dvMotion() || !deckOpen()) { rate = now ? 1 : 0; settle(); return; }
                ramp(now);
            }).observe(vinylEl, { attributes: true, attributeFilter: ['class'] });
        }

        // ---- Now Playing's backdrop: the old cover fades out over the new one
        const backdrop = $('backdropImg');
        if (backdrop && backdrop.parentElement) {
            new MutationObserver((records) => {
                const old = records[0] && records[0].oldValue;
                if (!old || old === backdrop.getAttribute('src') || !dvMotion() || !deckOpen()) return;
                if (backdrop.style.display === 'none') return;
                backdrop.parentElement.querySelectorAll('.dv-backdrop-old').forEach((x) => x.remove());
                const ghost = document.createElement('img');
                ghost.className = 'dv-backdrop-old';
                ghost.alt = '';
                ghost.setAttribute('aria-hidden', 'true');
                ghost.src = old;
                backdrop.parentElement.appendChild(ghost);
                // It fades once the new cover is there (not over nothing)
                const go = () => ghost.classList.add('is-going');
                if (backdrop.complete && backdrop.naturalWidth) requestAnimationFrame(go);
                else {
                    backdrop.addEventListener('load', go, { once: true });
                    backdrop.addEventListener('error', go, { once: true });
                    setTimeout(go, 600);
                }
                const done = () => ghost.remove();
                ghost.addEventListener('animationend', done, { once: true });
                setTimeout(done, 1500);
            }).observe(backdrop, { attributes: true, attributeFilter: ['src'], attributeOldValue: true });
        }

        // ---- The column labels, stuck at the top of a scrolled playlist
        // page: a band under them (the avatar sits in it, clear of the labels)
        const cols = $('dvPlCols');
        if (page && cols) {
            let queued = false;
            const sync = () => {
                queued = false;
                if (!isDesk() || !plShown()) { cols.classList.remove('is-stuck'); return; }
                const top = parseFloat(getComputedStyle(cols).top) || 0;
                const port = page.getBoundingClientRect().top + page.clientTop;
                const stuck = page.scrollTop > 0 && cols.getBoundingClientRect().top - port <= top + 0.5;
                if (cols.classList.contains('is-stuck') !== stuck) cols.classList.toggle('is-stuck', stuck);
            };
            const queue = () => { if (!queued) { queued = true; requestAnimationFrame(sync); } };
            page.addEventListener('scroll', queue, { passive: true });
            window.addEventListener('resize', queue);
            if (view) new MutationObserver(queue).observe(view, { attributes: true, attributeFilter: ['class'] });
            const prev = window.rebuildSongList;
            window.rebuildSongList = function () {
                const out = prev.apply(this, arguments);
                queue();
                return out;
            };
        }
    })();
}
