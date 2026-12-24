// ============================================================
// UP-NEXT QUEUE — songs the user queues jump ahead of the playlist (the
// Up next window and its "Next from" list, the badges, queueing from a
// song's menu, drag to reorder, saving it on this device).
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) BEFORE script.js on
// purpose: script.js reaches into it as it runs. It wraps openQueueModal
// and hideQueueModal for the phone's back button, and the desktop's side
// panel wraps openQueueModal and renderQueue and draws the queue as the
// page loads. In one joined script these functions exist from the start,
// but this file's let and const only once its part has run: after
// script.js, the side panel's first renderQueue would read queueDragging
// too early, and that ReferenceError would stop the rest of the script,
// this file included (queue-wiring-check A1 and A3). On load this file
// only declares, and nextFromClicks adds a click listener to #queueBody;
// what it uses from script.js (playQueue, songsData, switchSong…) is
// reached when script.js calls in, after its own declarations ran, or
// once you act.
//
// One queue part stays in script.js: followSongChanges, which wraps
// script.js's updateAmpDisplay as it runs.
// ============================================================

// A song's own fields (what a playlist stores), from any song-shaped object:
// a list row, a Search hit, a Cloudflare song, a queued one
function songFields(song) {
    return {
        title: song.title || '',
        artist: song.artist || '',
        album: song.album || '',
        cover: song.cover || '',
        youtube_id: song.youtube_id || '',
        mp3_url: song.mp3_url || '',
        spotify_id: song.spotify_id || '',
    };
}

// A queued song: a copy, tagged so that once it plays the page can tell it
// came from the queue (Back, "Playing from", the list to go back to)
function songToQueueItem(song) {
    return Object.assign(songFields(song), { cloud_key: song.cloud_key || '', _queued: true });
}

// The list the queue interrupted, noted when its first song starts:
// { list: 'playlist' | 'cloud', song: the radio, preview or Cloudflare song
// playing then (null: a playlist row) }. When the queue runs out that list
// goes on, whatever the queued songs were. A list song starting clears it
// (switchSong, cloud-music.js's start): the next queued song notes that list.
// It counts only for its own run of queued songs (queueNote): after a song
// from elsewhere (Jump back in, a radio pick), the next queued song notes
// that song's list instead.
// Nothing had played before the queue (a page just opened): nothing is
// noted, and the last queued song's own list goes on after it, as it did
// before lists were noted (a Cloudflare song's is the Cloudflare list).
let queueReturn = null;

// The note while it counts: a queued song plays, so its run isn't over.
// A song that isn't queued leaves the note in place (playRadioSong, a
// playlist opened), but it's only a leftover then. Nor does a playlist
// with no songs left count (all removed meanwhile): there's nothing to go
// back to, so the last queued song's own list goes on, as when nothing
// was noted. again (repeat one): the radio song noted still comes back.
function queueNote(again) {
    const from = currentRadioSong && currentRadioSong._queued ? queueReturn : null;
    if (from && from.list === 'playlist' && !songsData.length && !(again && from.song)) return null;
    return from;
}

// A list has played: a radio, preview or Cloudflare song is on (not one
// from the queue), or the playing list's current row has started, more
// than cued (a page that has just opened only cues it)
function listHasPlayed() {
    if (currentRadioSong) return !currentRadioSong._queued;
    if (!currentRowStarted()) return false;
    const state = ytPlayer && ytPlayer.getPlayerState ? ytPlayer.getPlayerState() : -1;
    return state !== -1 && state !== 5;
}

// The Cloudflare list is what plays (cloud-music.js): a Cloudflare song is
// on and it isn't one from the queue, or it is and no list was noted to go
// back to (it goes on through the Cloudflare list itself)
function cloudListOn() {
    if (!window.cloudMusic || !cloudMusic.isPlaying()) return false;
    return !queueNote();
}

// A queued song is about to start: note the list it interrupts (once for
// a run of queued songs, and only a list that has played), pinning the
// Cloudflare list's place to its song. A note left from an earlier run
// gives way.
function noteQueueStart() {
    if (queueNote()) return;
    queueReturn = null;
    if (!listHasPlayed()) return;
    const cloud = cloudListOn();
    if (cloud) cloudMusic.anchor();
    queueReturn = { list: cloud ? 'cloud' : 'playlist', song: currentRadioSong };
}

// The song the list after the queue goes on from when the queue notes no
// list (nothing played before it): the queue's last song, or the queued
// song playing once it is the last. Null when the queue notes, or noted,
// the list itself.
function queueTail() {
    if (queueNote()) return null;
    if (playQueue.length) return listHasPlayed() ? null : playQueue[playQueue.length - 1];
    return currentRadioSong && currentRadioSong._queued ? currentRadioSong : null;
}

// Where Up next's "Next from Cloudflare" counts from (cloud-music.js's
// upcoming and jumpTo): the place the queue noted, or the queue's own last
// song (else the song playing)
function cloudNextPlace() {
    const tail = queueTail();
    return { anchored: !!queueNote(), after: tail ? tail.cloud_key : '' };
}

// The queue ran out: back to the list it interrupted. again (repeat one):
// the song that was on repeat, not the next one. True when it started a
// song; false leaves it to the playlist, which goes on from its own place
// (currentSongIndex doesn't move while queued songs play). The note stays
// until the playlist's row starts (switchSong clears it): meanwhile the
// last queued song mustn't pass for one with no list noted (cloudListOn).
// With nothing to go back to (queueNote), a note left goes too.
function returnFromQueue(byUser, again) {
    const from = queueNote(again);
    if (!from) {
        queueReturn = null;
        return false;
    }
    if (from.list === 'cloud' && window.cloudMusic) {
        queueReturn = null;
        cloudMusic.resume(byUser, again);
        return true;
    }
    if (!again) return false;
    queueReturn = null;
    if (from.song) playRadioSong(from.song, { auto: true });
    else switchSong(currentSongIndex, { auto: true });
    return true;
}

// The song playing (or last loaded): a queued, radio or Cloudflare song, or
// the playing list's current row (while that row hasn't started, the track
// from before is what plays)
function playingSong() {
    if (currentRadioSong) return currentRadioSong;
    if (!currentRowStarted() && lastRequestedSong) return lastRequestedSong;
    return Array.isArray(songsData) ? songsData[currentSongIndex] || null : null;
}

// The playing playlist's name
function playingListName() {
    const meta = typeof playlistsMeta === 'object' && playlistsMeta ? playlistsMeta[String(activePlaylistId)] : null;
    return meta && meta.name ? meta.name : '';
}

// Now Playing's "Playing from" (phone and desktop): the queue, the
// Cloudflare list, or the playing playlist
function playingFromName() {
    if (currentRadioSong && currentRadioSong._queued) return 'Up next';
    if (cloudListOn()) return 'Cloudflare';
    return playingListName();
}

// Put a song in the queue: at its end, or (atFront: Play next) after the
// songs already put there with Play next, in the order they came. Any
// song-shaped object: it goes in as a copy.
function queueSong(song, atFront) {
    if (!song || !song.title) return false;
    const item = songToQueueItem(song);
    if (atFront) {
        item._next = true;
        let at = 0;
        while (at < playQueue.length && playQueue[at]._next) at++;
        playQueue.splice(at, 0, item);
    } else {
        playQueue.push(item);
    }
    afterQueueChange();
    showToast(atFront ? 'Playing next' : 'Added to queue');
    return true;
}

// The song sheet's Play next / Add to queue: `index` into the list ctx
// names (see songCtx). It must be the song the sheet was opened for: a list
// that shifted under the open sheet (a song removed or moved meanwhile)
// holds another one at that index, so that is refused, as Remove is.
function queueFromSheet(index, ctx, atFront) {
    const song = songCtx(ctx).songs[index];
    const want = activeSendMenu ? activeSendMenu.dataset.songKey : '';
    if (want && (!song || songPlayKey(song) !== want)) {
        closeSendMenu();
        songToast('This list changed. Open the song’s menu again.');
        return;
    }
    if (song) queueSong(song, atFront);
    closeSendMenu();
}

function queueAdd(index, ctx) {
    queueFromSheet(index, ctx, false);
}

function queuePlayNext(index, ctx) {
    queueFromSheet(index, ctx, true);
}

// The song sheet for a song that isn't a row of a playlist: a Search hit, a
// Cloudflare song, the song playing from the queue or the radio. songs: the
// list its button belongs to, as it is now (a redraw makes a new one). The
// sheet offers only what doesn't go by position (see showSendMenu).
function showLooseSongMenu(btn, songs, index) {
    if (!btn || !Array.isArray(songs) || !songs[index]) return;
    looseSongs = songs;
    showSendMenu(btn, index, 'one');
}

// The 'one' sheet's "Add to playlist…" (YouTube songs): the Search page's
// own picker, which adds the song itself rather than a position
function looseAddToPlaylist(index) {
    const song = looseSongs[index];
    closeSendMenu();
    if (song && typeof window.mShowAddToSheet === 'function') window.mShowAddToSheet(songFields(song));
}

// Shared advance (Next, a song's end): log history, pop the head, play it.
// False, changing nothing, while a song change is still going: it would
// drop the head and play nothing (playRadioSong refuses meanwhile).
// playNextByLoop tries again; a tap on Next is ignored, as everywhere.
function advanceFromQueue(opts) {
    if (isChangingSong || playQueue.length === 0) return false;
    noteQueueStart();
    songHistory.push(currentRadioSong ? { type: 'radio', song: currentRadioSong } : currentSongIndex);
    const q = playQueue.shift();
    playFromQueue(q, opts);
    // Drawn once the song has started: Up next's "Now playing" is it
    afterQueueChange();
    return true;
}

// Play a queued song now. Reuses the one-off radio path, which leaves the
// playlist's currentSongIndex untouched so it resumes once the queue drains.
function playFromQueue(song, opts) {
    if (song) playRadioSong(song, opts);
}

function afterQueueChange() {
    updateQueueBadge();
    renderQueue();
    saveQueue();
}

const QUEUE_STORAGE_KEY = 'playQueue';

function saveQueue() {
    try { localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(playQueue)); } catch (e) { /* private mode / quota */ }
}

// Restore the queue from a previous session (device-local). Normalizes each
// entry to the queue-item shape and caps the length defensively. script.js
// calls it once the page is parsed (DOMContentLoaded), so a list drawn
// before then (the desktop's side panel, as script.js ran) shows it too.
function restoreQueue() {
    try {
        const parsed = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) || '[]');
        if (Array.isArray(parsed)) {
            playQueue = parsed
                .filter(s => s && typeof s === 'object' && s.title)
                .slice(0, 200)
                .map(songToQueueItem);
        }
    } catch (e) { playQueue = []; }
    updateQueueBadge();
    renderQueue();
}

function updateQueueBadge() {
    const npCount = document.getElementById('mNpQueueCount');
    if (npCount) {
        npCount.textContent = playQueue.length;
        npCount.hidden = playQueue.length === 0;
        const btn = document.getElementById('mNpQueue');
        if (btn) btn.setAttribute('aria-label', playQueue.length ? `Up next: ${playQueue.length} queued` : 'Up next');
    }
    const barCount = document.getElementById('dvBarQueueCount');
    if (barCount) {
        barCount.textContent = playQueue.length;
        barCount.hidden = playQueue.length === 0;
        const barBtn = document.getElementById('dvBarQueue');
        if (barBtn) barBtn.setAttribute('aria-label', playQueue.length ? `Up next: ${playQueue.length} queued` : 'Up next');
    }
    const badge = document.getElementById('queueCountBadge');
    if (!badge) return;
    badge.textContent = playQueue.length;
    badge.style.display = playQueue.length > 0 ? '' : 'none';
}

function openQueueModal() {
    const modal = document.getElementById('queueModal');
    if (!modal) return;
    renderQueue();
    modal.classList.add('active');
}

function hideQueueModal() {
    const modal = document.getElementById('queueModal');
    if (modal) modal.classList.remove('active');
}

// The Up next window is open (phones and the app: the desktop shows the
// list in its side panel)
function queueWindowOpen() {
    const modal = document.getElementById('queueModal');
    return !!modal && modal.classList.contains('active');
}

function clearQueue() {
    clearTimeout(queueClearTimer);
    queueClearArmed = 0;
    playQueue = [];
    afterQueueChange();
}

// Clear takes a second tap within 3 s (there's no undo). Until then its
// label says so, also across a redraw.
let queueClearArmed = 0; // until when a tap on Clear clears
let queueClearTimer = 0;
function queueClearLabel() {
    if (Date.now() >= queueClearArmed) return 'Clear';
    return document.documentElement.classList.contains('dv2') ? 'Click again to clear' : 'Tap again to clear';
}
function paintQueueClear() {
    const label = queueClearLabel();
    document.querySelectorAll('#queueBody .queue-clear-btn').forEach((b) => {
        b.classList.toggle('is-armed', label !== 'Clear');
        b.textContent = label;
    });
}
function armClearQueue() {
    if (Date.now() < queueClearArmed) {
        clearQueue();
        return;
    }
    queueClearArmed = Date.now() + 3000;
    clearTimeout(queueClearTimer);
    queueClearTimer = setTimeout(() => {
        queueClearArmed = 0;
        paintQueueClear();
    }, 3000);
    paintQueueClear();
}

function removeFromQueue(i) {
    if (i >= 0 && i < playQueue.length) {
        playQueue.splice(i, 1);
        afterQueueChange();
    }
}

// Tap a queued song to jump to it now — drops the ones before it. Not while
// a song change is still going: those songs would go and nothing would play.
function playQueueItem(i) {
    if (i < 0 || i >= playQueue.length || isChangingSong) return;
    noteUserSongAsk();
    noteQueueStart();
    songHistory.push(currentRadioSong ? { type: 'radio', song: currentRadioSong } : currentSongIndex);
    const item = playQueue[i];
    playQueue.splice(0, i + 1);
    playFromQueue(item);
    afterQueueChange();
}

// Near a scroller's top or bottom edge, keep it scrolling while a row is
// dragged, so the row can travel further than one screen: one animation-
// frame loop, stopped for good on release. place(y) puts the row under the
// pointer again as the list moves; inset: what covers the scroller's edges.
function edgeScroller(scroller, place, inset = {}) {
    let lastY = 0;
    let frame = 0;
    let stopped = false;
    const tick = () => {
        frame = 0;
        if (stopped) return;
        const box = scroller.getBoundingClientRect();
        const zone = 64;
        const top = Math.max(box.top, 0) + (inset.top || 0);
        const bottom = Math.min(box.bottom, window.innerHeight) - (inset.bottom || 0);
        let dy = 0;
        if (lastY < top + zone) dy = -Math.ceil((top + zone - lastY) / 4);
        else if (lastY > bottom - zone) dy = Math.ceil((lastY - (bottom - zone)) / 4);
        if (!dy) return;
        const before = scroller.scrollTop;
        scroller.scrollTop += Math.max(-24, Math.min(24, dy));
        if (scroller.scrollTop !== before) {
            place(lastY);
            frame = requestAnimationFrame(tick);
        }
    };
    return {
        move(y) {
            lastY = y;
            if (!frame && !stopped) frame = requestAnimationFrame(tick);
        },
        stop() {
            stopped = true;
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
        },
    };
}

// What scrolls the queue: #queueBody in the Up next window (or the sheet
// around it, when that scrolls instead), the side panel's body on the desktop
function queueScroller() {
    const body = document.getElementById('queueBody');
    for (let el = body; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    }
    return body;
}

// Drag-to-reorder within the queue (pointer-based, mouse + touch). Reorders
// the DOM live via insertBefore; on release rebuilds playQueue to match.
// Redraws wait for the drop (a song ending mid-drag would drop the row).
let queueDragging = false;
let queueRedrawWaiting = false;
function startQueueDrag(e) {
    e.preventDefault();
    e.stopPropagation();
    const list = document.querySelector('#queueBody .queue-list:not(.dv-nf-list)');
    const li = e.currentTarget.closest('.queue-item');
    if (!list || !li || queueDragging) return;
    queueDragging = true;
    li.classList.add('dragging');
    // The queue as the rows show it: their indexes mean these songs
    const snap = playQueue.slice();

    const place = (y) => {
        const others = [...list.querySelectorAll('.queue-item')].filter(r => r !== li);
        let placed = false;
        for (const r of others) {
            const rect = r.getBoundingClientRect();
            if (y < rect.top + rect.height / 2) { list.insertBefore(li, r); placed = true; break; }
        }
        if (!placed && others.length) others[others.length - 1].after(li);
    };
    const edge = edgeScroller(queueScroller(), place);
    const move = (ev) => {
        place(ev.clientY);
        edge.move(ev.clientY);
    };
    const end = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', end);
        document.removeEventListener('pointercancel', end);
        edge.stop();
        li.classList.remove('dragging');
        queueDragging = false;
        finishQueueDrag(snap);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
}

// snap: the queue when the drag started. A song that left it meanwhile (it
// started playing) drops out of the new order; one that came meanwhile (a
// Play next) has its own place, so the drag goes and the rows are redrawn.
function finishQueueDrag(snap) {
    const list = document.querySelector('#queueBody .queue-list:not(.dv-nf-list)');
    const base = snap || playQueue;
    const order = list ? [...list.querySelectorAll('.queue-item')].map(el => parseInt(el.getAttribute('data-qindex'), 10)) : [];
    const redraw = () => {
        queueRedrawWaiting = false;
        renderQueue();
    };
    if (!list || order.length !== base.length || order.some(isNaN) || playQueue.some((s) => !base.includes(s))) {
        redraw();
        return;
    }
    const next = order.map((qi) => base[qi]).filter((s) => playQueue.includes(s));
    if (next.every((s, i) => s === playQueue[i])) {
        if (queueRedrawWaiting) redraw(); // no change: the redraw held back
        return;
    }
    playQueue = next;
    queueRedrawWaiting = false;
    afterQueueChange(); // re-renders (fresh indices), updates badge, persists
}

function queueCoverHtml(song, cls) {
    const cover = safeUrl(song.cover);
    return cover
        ? `<img class="${cls}" src="${escapeHtml(cover)}" alt="" loading="lazy">`
        : `<div class="${cls} queue-cover-empty"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg></div>`;
}

// ---- "Next from": what plays after the queue (the Up next window and the
// desktop's side panel)
const NEXT_FROM_MAX = 5;

// The playing list's next songs as Next plays them (no shuffle): from the
// row after the current one (the row itself while it hasn't started), round
// to the top unless repeat is off, and never back round to the playing row.
// The same rule as nextSong: while a queued or radio song plays, the list
// resumes after its current row (currentRowStarted is true then), not on it.
function nextIndices() {
    if (!Array.isArray(songsData) || !songsData.length || shuffleMode !== 'off') return [];
    const n = songsData.length;
    const started = currentRowStarted();
    const first = started ? currentSongIndex + 1 : currentSongIndex;
    // (the current row only plays when no queued or radio song does)
    const rowPlaying = started && !currentRadioSong;
    const out = [];
    for (let k = 0; out.length < NEXT_FROM_MAX && k < n; k++) {
        let i = first + k;
        if (i >= n) {
            if (loopMode === 'off') break;
            i %= n;
        }
        if (rowPlaying && i === currentSongIndex) break;
        if (songsData[i]) out.push(i);
    }
    return out;
}

// The list the queue goes back to (or the one playing, with no queued song
// on; or, when the queue notes none, its last song's): its name, and its
// next songs in order. Shuffled, only its name: the order isn't known ahead.
function nextFrom() {
    const shuffled = shuffleMode !== 'off';
    const tail = queueTail();
    const note = queueNote();
    const cloud = note ? note.list === 'cloud' : (tail ? !!tail.cloud_key : cloudListOn());
    if (window.cloudMusic && cloud) {
        return {
            name: 'Cloudflare',
            shuffled,
            any: cloudMusic.size() > 0,
            // While the queue plays, from the song it interrupted
            rows: shuffled ? [] : cloudMusic.upcoming(NEXT_FROM_MAX, cloudNextPlace()).map((song) => ({ song, key: song.cloud_key })),
        };
    }
    return {
        name: playingListName(),
        shuffled,
        any: Array.isArray(songsData) && songsData.length > 0,
        rows: nextIndices().map((index) => ({ song: songsData[index], index })),
    };
}

function nextFromHtml() {
    const next = nextFrom();
    if (!next.name || !next.any) return '';
    const head = `<div class="queue-section-label dv-nf-label">Next from ${escapeHtml(next.name)}</div>`;
    if (next.shuffled) return head + '<p class="dv-nf-note">Shuffle is on: songs are picked as they play.</p>';
    if (!next.rows.length) return '';
    return head + `<ol class="queue-list dv-nf-list">${next.rows.map((r) => {
        const s = r.song;
        const which = r.key !== undefined ? `data-nf-key="${escapeHtml(r.key)}"` : `data-nf-index="${r.index}"`;
        return `<li class="queue-item dv-nf-item"><button type="button" class="dv-nf-row" ${which}>${queueCoverHtml(s, 'queue-item-cover')}<span class="queue-item-info"><span class="queue-item-title">${escapeHtml(s.title)}</span><span class="queue-item-artist">${escapeHtml(s.artist)}</span></span></button></li>`;
    }).join('')}</ol>`;
}

// Returns false when it drew nothing (no list, or a drag holding it back)
function renderQueue() {
    const body = document.getElementById('queueBody');
    if (!body) return false;
    // A redraw would drop the row being dragged: it waits for the drop
    if (queueDragging) {
        queueRedrawWaiting = true;
        return false;
    }
    const nowSong = playingSong();
    const nowHtml = nowSong ? `
        <div class="queue-section-label">Now playing</div>
        <div class="queue-now">
            ${queueCoverHtml(nowSong, 'queue-now-cover')}
            <div class="queue-item-info">
                <div class="queue-item-title">${escapeHtml(nowSong.title || '')}</div>
                <div class="queue-item-artist">${escapeHtml(nowSong.artist || '')}</div>
            </div>
        </div>` : '';

    let listHtml;
    if (playQueue.length === 0) {
        listHtml = `<div class="queue-empty">Nothing queued yet. Open any song's menu and choose “Play next” or “Add to queue.”</div>`;
    } else {
        const clear = queueClearLabel();
        listHtml = `
            <div class="queue-section-head">
                <span class="queue-section-label">Up next · ${playQueue.length}</span>
                <button type="button" class="queue-clear-btn${clear === 'Clear' ? '' : ' is-armed'}" onclick="armClearQueue()">${clear}</button>
            </div>
            <ol class="queue-list">
                ${playQueue.map((s, i) => `
                    <li class="queue-item" data-qindex="${i}">
                        <span class="queue-drag-handle" title="Drag to reorder" onpointerdown="startQueueDrag(event)" onclick="event.stopPropagation()">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>
                        </span>
                        <button type="button" class="queue-item-play" onclick="playQueueItem(${i})" title="Play now">
                            ${queueCoverHtml(s, 'queue-item-cover')}
                            <span class="queue-item-playicon"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span>
                        </button>
                        <div class="queue-item-info" onclick="playQueueItem(${i})">
                            <div class="queue-item-title">${escapeHtml(s.title || '')}</div>
                            <div class="queue-item-artist">${escapeHtml(s.artist || '')}</div>
                        </div>
                        <button type="button" class="queue-item-remove" onclick="removeFromQueue(${i})" title="Remove" aria-label="Remove">&times;</button>
                    </li>`).join('')}
            </ol>`;
    }
    // Then what comes after the queue
    body.innerHTML = nowHtml + listHtml + nextFromHtml();
    return true;
}

// Up next's "Next from" songs play now, from their list
(function nextFromClicks() {
    const body = document.getElementById('queueBody');
    if (!body) return;
    body.addEventListener('click', (e) => {
        const row = e.target.closest('.dv-nf-row');
        if (!row) return;
        if (row.dataset.nfKey !== undefined) {
            if (!window.cloudMusic) return;
            noteUserSongAsk();
            // From the list it was drawn from (nextFrom)
            cloudMusic.jumpTo(row.dataset.nfKey, cloudNextPlace());
            return;
        }
        const i = parseInt(row.dataset.nfIndex, 10);
        if (!(i >= 0 && i < songsData.length)) return;
        noteUserSongAsk();
        switchSong(i);
    });
})();
