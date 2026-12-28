// ============================================================
// PLAYLIST IMPORT — the Import window: a pasted list of songs, a YouTube
// playlist's link, and Spotify (a playlist's link, your playlists, a
// public profile, Import everything), each reviewed as one checklist
// before it is saved.
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like the
// other pieces. On load this file only declares: no listeners, nothing
// that can throw. script.js reaches into it as the page loads in one
// place, by name: wrapModalPair wraps showSpotifyImportModal and
// hideSpotifyImportModal for the phone's back button. Everything else is
// reached once you act: script.js opens the window on a tab (Add songs, a
// pasted playlist link, bringing a library over, the return from Spotify's
// sign-in), and "New versions" waits while importSaving or
// libraryImportsRunning says an import is going. What this file uses from
// script.js (songsData's helpers, writeBegin, postJsonRetrying, the
// toasts…) and spotify-playback.js (spotifyConnected) is reached then too.
//
// The toasts the import shares with other actions (toastAfterReload,
// showBulkToast) stay in script.js. Importing audio files is not here
// either: that is script.js's AUDIO FILE UPLOAD.
// ============================================================

let spotifyImportData = null; // Holds fetched playlist data for import

// Import modal
// opts.into === 'current': opened from a playlist ("Import into this
// playlist"), so its preview pre-selects that playlist over a new one.
let importIntoCurrent = false;
let importIntoNew = false;
// The playlist "Add to …" means, fixed when the window opens (the phone may
// show a playlist other than the one playing; Add songs names its own "To")
let importPlaylistId = null;

function showSpotifyImportModal(opts) {
    importIntoCurrent = !!(opts && opts.into === 'current');
    // 'new': the phone's Add songs aimed somewhere other than the open
    // playlist, which an import can't target, so it starts on a new one
    importIntoNew = !!(opts && opts.into === 'new');
    importPlaylistId = String(opts && opts.playlist != null ? opts.playlist : listId());
    spotifyImportData = null;
    importSelection = [];
    const pasteEl = document.getElementById('pasteImportInput');
    if (pasteEl) pasteEl.value = '';
    // Last time's links and status don't come back (Spotify's fields only
    // exist when this server can import from Spotify)
    ['spotifyImportUrl', 'youtubeImportUrl', 'spotifyProfileUrl'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const profileStatus = document.getElementById('spotifyProfileImportStatus');
    if (profileStatus) profileStatus.style.display = 'none';
    document.getElementById('spotifyImportPreview').style.display = 'none';
    document.getElementById('spotifyImportLoading').style.display = 'none';
    setImportTab('paste'); // no-setup path first; Spotify link is a tab away
    document.getElementById('spotifyImportModal').classList.add('active');

    // Load user playlists if connected
    const userPlaylists = document.getElementById('spotifyUserPlaylists');
    if (spotifyConnected && userPlaylists) {
        const container = userPlaylists;
        const list = document.getElementById('spotifyPlaylistsList');
        container.style.display = '';
        list.innerHTML = '<p class="settings-hint" style="text-align:center">Loading playlists...</p>';

        fetch('/spotify?action=playlists')
            .then(r => r.json())
            .then(data => {
                // The connection has ended, the server's keys are missing or
                // refused, Spotify's limit for this app is used up or it
                // asked for fewer requests (the server says so, and what
                // to do), Spotify turned the link down (no token it will
                // take), or it couldn't list them just then
                if (!data.success) {
                    list.innerHTML = (data.ended || data.keys || data.limited) && data.error
                        ? `<p class="settings-hint">${escapeHtml(data.error)}</p>`
                        : data.refused || data.error === 'Not connected'
                            ? '<p class="settings-hint">Could not read your Spotify playlists. If this keeps happening, connect Spotify again in Settings → Account.</p>'
                            : '<p class="settings-hint">Spotify couldn’t list your playlists just now. Try again in a moment.</p>';
                    return;
                }
                // The list stops short (a later page failed, or met
                // Spotify's limit): said under it, in the server's words
                const note = data.note ? `<p class="settings-hint">${escapeHtml(data.note)}</p>` : '';
                if (!data.playlists?.length) {
                    list.innerHTML = note || '<p class="settings-hint">No playlists found</p>';
                    return;
                }
                list.innerHTML = data.playlists.map((pl, i) => {
                    const img = safeUrl(pl.image);
                    return `
                    <button class="spotify-playlist-item" data-pl-idx="${i}">
                        ${img ? `<img class="spotify-playlist-img" src="${escapeHtml(img)}" alt="">` : '<div class="spotify-playlist-img"></div>'}
                        <div class="spotify-playlist-info">
                            <div class="spotify-playlist-name">${escapeHtml(pl.name)}</div>
                            <div class="spotify-playlist-meta">${Number(pl.tracks) || 0} tracks &middot; ${escapeHtml(pl.owner)}</div>
                        </div>
                    </button>
                `;
                }).join('') + note;
                list.querySelectorAll('.spotify-playlist-item').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = parseInt(btn.dataset.plIdx, 10);
                        const pl = data.playlists[idx];
                        if (pl) fetchSpotifyPlaylistById(pl.id, pl.name);
                    });
                });
            })
            .catch(() => {
                list.innerHTML = '<p class="settings-hint">Could not load playlists</p>';
            });
    } else if (userPlaylists) {
        userPlaylists.style.display = 'none';
    }
}

function hideSpotifyImportModal() {
    importRunSeq++;
    document.getElementById('spotifyImportModal').classList.remove('active');
    spotifyImportData = null;
}

// Whole-library import, driven from the browser: `planBody` asks the server
// for the sources (the signed-in account's own library, or a public
// profile's playlists), then each one is imported in short chunks so a big
// library never ties up a single request. Progress goes to `status`, and the
// page reloads at the end. The server replaces each mirrored playlist's
// songs, so re-running syncs rather than duplicates.
// The imports going: they carry on after their window closes, and a reload
// for a new version would cut one off ("New versions" waits for them).
let libraryImportsRunning = 0;
async function runSpotifyLibraryImport(planBody, btn, status) {
    if (!btn || !status || btn.disabled) return;
    btn.disabled = true;
    status.style.display = '';
    const say = (msg) => { status.textContent = msg; };
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const post = async (body) => {
        const resp = await fetch('/spotify-library', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        // Our own throttle; wait it out like a Spotify rate limit.
        if (resp.status === 429) return { success: false, retry_after: Number(resp.headers.get('Retry-After')) || 5 };
        return resp.json();
    };

    try {
        libraryImportsRunning++;
        say('Reading the Spotify library\u2026');
        const plan = await post(planBody);
        if (!plan.success) throw new Error(plan.error || 'Could not read that library');
        const sources = plan.sources || [];
        const skipped = Number(plan.skipped) || 0;
        const skippedNote = skipped
            ? ` Skipped ${skipped} Spotify-made playlist${skipped === 1 ? '' : 's'} this app can\u2019t read.`
            : '';
        if (sources.length === 0) throw new Error('Nothing to import: no playlists found.' + skippedNote);
        // The playlists the server marks unchanged since they were last
        // imported in full (at Spotify, and here) aren't read again: that
        // spares Spotify's limit for this app
        const toRead = sources.filter(s => !s.unchanged);
        const unchanged = sources.length - toRead.length;

        let imported = 0;
        // Each source not read, and the server's sentence saying why (if any)
        const failed = [];
        sourcesLoop:
        for (let i = 0; i < toRead.length; i++) {
            const src = toRead[i];
            let offset = 0, done = false, waits = 0;
            while (!done) {
                say(`Importing ${i + 1}/${toRead.length}: ${src.name} (${Math.min(offset, src.total)}/${src.total})\u2026`);
                const res = await post({ action: 'import', kind: src.kind, id: src.id, offset });
                if (!res.success) {
                    // A short wait (Spotify, or this server, asking for
                    // fewer requests): sat out, then asked again, a few
                    // times. Never a long one: the server says those as
                    // limited.
                    if (res.retry_after > 0 && res.retry_after <= 60 && waits++ < 5) { await sleep(res.retry_after * 1000); continue; }
                    // Spotify's limit for this app used up, a long wait, or
                    // the connection ended: the sources left would meet it
                    // too, so none is asked for, and each is named with it
                    if (res.limited || res.ended) {
                        for (let j = i; j < toRead.length; j++) failed.push({ name: toRead[j].name, why: res.error || '' });
                        break sourcesLoop;
                    }
                    // Why, as the server says it (try again, connect again,
                    // a limit reached)
                    failed.push({ name: src.name, why: res.error || '' });
                    break;
                }
                imported += res.imported;
                offset = res.next_offset;
                done = res.done;
            }
        }

        // The names not read, each with why, which is said once for the
        // names that share it (Spotify failing for all of them, say)
        const reasons = [];
        for (const f of failed) {
            const same = reasons.find(r => r.why === f.why);
            if (same) same.names.push(f.name);
            else reasons.push({ why: f.why, names: [f.name] });
        }
        const notRead = reasons.map(r => r.names.join(', ') + (r.why ? ` (${r.why})` : '')).join('; ');
        const ok = toRead.length - failed.length;
        const summary = `Imported ${imported} song${imported === 1 ? '' : 's'} into ${ok} playlist${ok === 1 ? '' : 's'}`
            + (unchanged ? ` \u00b7 ${unchanged} unchanged since the last import` : '')
            + (failed.length ? ` \u00b7 could not read: ${notRead}` : '') + '.' + skippedNote;
        say(summary + ' Reloading\u2026');
        // The reload takes the status line away: what couldn't be read, and
        // why, is said again once the page is back
        if (failed.length) toastAfterReload(summary);
        await sleep(1500);
        // New crate cards live in server-rendered markup — reload, like createPlaylist does.
        location.reload();
    } catch (e) {
        say(e.message || 'Import failed');
        btn.disabled = false;
    } finally {
        libraryImportsRunning--;
    }
}

// "Import everything": the signed-in account's Liked Songs + every playlist.
function importEntireSpotifyLibrary() {
    return runSpotifyLibraryImport(
        { action: 'plan' },
        document.getElementById('spotifyImportAllBtn'),
        document.getElementById('spotifyImportAllStatus')
    );
}

// A public profile's playlists, read with the app's own credentials — works
// without connecting Spotify (Liked Songs and private playlists can't).
function importSpotifyProfile() {
    const link = (document.getElementById('spotifyProfileUrl')?.value || '').trim();
    if (!link) return;
    return runSpotifyLibraryImport(
        { action: 'plan', profile: link },
        document.getElementById('spotifyProfileImportBtn'),
        document.getElementById('spotifyProfileImportStatus')
    );
}

async function fetchSpotifyPlaylistUrl() {
    const url = document.getElementById('spotifyImportUrl').value.trim();
    if (!url) return;
    showImportLoading();
    try {
        const resp = await fetch('/spotify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'import_url', url })
        });
        const data = await resp.json();
        if (data.success) {
            showImportPreview(data);
        } else {
            alert(data.error || 'Could not fetch playlist');
            hideImportLoading();
        }
    } catch(e) {
        alert('Network error');
        hideImportLoading();
    }
}

async function fetchSpotifyPlaylistById(playlistId, name) {
    showImportLoading();
    try {
        const resp = await fetch('/spotify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'playlist_tracks', playlist_id: playlistId })
        });
        const data = await resp.json();
        if (data.success) {
            // A read cut short says so, as a pasted link's does
            showImportPreview({ name: name, songs: data.songs, total: data.songs.length,
                incomplete: data.incomplete, playlistTotal: data.playlistTotal, limit: data.limit });
        } else {
            alert(data.error || 'Could not fetch tracks');
            hideImportLoading();
        }
    } catch(e) {
        alert('Network error');
        hideImportLoading();
    }
}

function showImportLoading() {
    document.getElementById('spotifyImportLoading').style.display = '';
    document.getElementById('spotifyImportPreview').style.display = 'none';
}

function hideImportLoading() {
    document.getElementById('spotifyImportLoading').style.display = 'none';
}

// ---- Unified import checklist (Spotify link + paste list) ----------------
// Every import path fills importSelection and renders one reviewable list.
let importSelection = []; // {title, artist, album, cover, spotify_id, youtube_id, matchLabel, checked}
// Bumped when the import window resets or closes: a paste match still
// running from before (it can take minutes) stops instead of taking over.
let importRunSeq = 0;

function activeImportTab() {
    const active = document.querySelector('#importTabs .import-tab.active');
    return active ? active.dataset.tab : 'paste';
}

function setImportTab(tab) {
    document.querySelectorAll('#importTabs .import-tab').forEach(b =>
        b.classList.toggle('active', b.dataset.tab === tab));
    resetImportPreview();
}

// Restore the input view for the active tab (also the "Back" target).
function resetImportPreview() {
    importRunSeq++;
    importSelection = [];
    const prev = document.getElementById('spotifyImportPreview');
    if (prev) prev.style.display = 'none';
    hideImportLoading();
    const tab = activeImportTab();
    document.getElementById('importTabs').style.display = '';
    document.getElementById('importPastePane').style.display = tab === 'paste' ? '' : 'none';
    document.getElementById('importYoutubePane').style.display = tab === 'youtube' ? '' : 'none';
    document.getElementById('importSpotifyPane').style.display = tab === 'spotify' ? '' : 'none';
}

// YouTube playlist: server scrapes the playlist page (no keys) and returns
// every track already resolved to a youtube_id.
async function fetchYoutubePlaylist() {
    const url = (document.getElementById('youtubeImportUrl').value || '').trim();
    if (!url) return;

    const loading = document.getElementById('spotifyImportLoading');
    const loadingText = document.getElementById('spotifyImportLoadingText');
    if (loadingText) loadingText.textContent = 'Loading playlist…';
    loading.style.display = '';
    document.getElementById('spotifyImportPreview').style.display = 'none';
    document.getElementById('importTabs').style.display = 'none';
    document.getElementById('importYoutubePane').style.display = 'none';

    let data;
    try {
        const resp = await fetch('/youtube-playlist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ url }),
        });
        data = await resp.json();
    } catch (e) {
        data = { success: false, error: 'Could not reach the server' };
    }

    if (!data.success || !Array.isArray(data.songs) || data.songs.length === 0) {
        hideImportLoading();
        resetImportPreview();
        showBulkToast(data.error || 'No tracks found in that playlist');
        return;
    }

    // No client cap: the server already limits playlists, and bulkAddSongs
    // saves in 200-song chunks.
    importSelection = data.songs.map(s => ({
        title: s.title, artist: s.artist || '', album: '', cover: s.cover || '',
        spotify_id: '', youtube_id: s.youtube_id, needsMatch: true, matchLabel: '', checked: true,
    }));
    renderImportChecklist(data.name || 'YouTube playlist', true,
        data.truncated ? `This playlist is longer: these are the first ${importSelection.length} songs.` : '');
}

// Where an import lands. A playlist (or a long pasted list) defaults to a new
// playlist named after its source, so it keeps its identity; a handful of
// pasted songs defaults to the playlist that's open.
let importSourceName = '';

function setImportTarget(sourceName, preferNew) {
    importSourceName = sourceName || '';
    const nameEl = document.getElementById('importTargetName');
    if (nameEl) nameEl.value = importSourceName;
    const current = document.getElementById('importTargetCurrent');
    const meta = typeof playlistsMeta === 'object' ? playlistsMeta[importPlaylistId || activePlaylistId] : null;
    if (current) current.textContent = meta && meta.name ? `Add to “${meta.name}”` : 'Current playlist';
    // No playlist yet (a brand-new account): there's no "current" to add to,
    // so the import makes its own playlist.
    const currentRadio = document.querySelector('input[name="importTarget"][value="current"]');
    if (currentRadio) {
        currentRadio.disabled = !meta;
        const option = currentRadio.closest('.import-target-option');
        if (option) option.style.display = meta ? '' : 'none';
    }
    const wantNew = !meta || importIntoNew || (preferNew && !importIntoCurrent);
    const radio = document.querySelector(`input[name="importTarget"][value="${wantNew ? 'new' : 'current'}"]`);
    if (radio) radio.checked = true;
    updateImportTarget();
}

function importTargetChoice() {
    const checked = document.querySelector('input[name="importTarget"]:checked');
    return checked ? checked.value : 'current';
}

function updateImportTarget() {
    const group = document.getElementById('importTargetNameGroup');
    if (group) group.hidden = importTargetChoice() !== 'new';
}

// `note` says what didn't come through (never cut a list silently).
function renderImportChecklist(title, preferNew = true, note = '') {
    setImportTarget(title, preferNew);
    hideImportLoading();
    const info = document.getElementById('spotifyImportInfo');
    const tracks = document.getElementById('spotifyImportTracks');
    const matched = importSelection.filter(s => s.youtube_id !== null).length;
    const noMatch = importSelection.length - matched;
    info.innerHTML = `<div><strong>${escapeHtml(title || 'Import')}</strong><br>`
        + `<span style="font-size:0.75rem;color:var(--app-text-dim)">${importSelection.length} songs`
        + (noMatch > 0 ? ` &middot; ${noMatch} without a match` : '') + `</span>`
        + (note ? `<br><span class="import-note">${escapeHtml(note)}</span>` : '') + `</div>`;

    tracks.innerHTML = importSelection.map((s, i) => {
        const disabled = s.youtube_id === null && s.needsMatch;
        const sub = s.matchLabel
            ? `<span class="import-track-match">${escapeHtml(s.matchLabel)}</span>`
            : `<span class="import-track-sub">${escapeHtml(s.artist || '')}</span>`;
        return `<label class="import-check-row${disabled ? ' no-match' : ''}">
            <input type="checkbox" ${s.checked && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''} onchange="importSelection[${i}].checked=this.checked; updateImportAddBtn()">
            <span class="import-track-body">
                <span class="import-track-title">${escapeHtml(s.title)}</span>
                ${sub}
            </span>
        </label>`;
    }).join('');

    // Collapse the input view — the checklist takes over until Back.
    document.getElementById('importTabs').style.display = 'none';
    document.getElementById('importPastePane').style.display = 'none';
    document.getElementById('importSpotifyPane').style.display = 'none';
    document.getElementById('spotifyImportPreview').style.display = '';
    updateImportAddBtn();
}

// One import at a time: a double-click (or a second click during a slow,
// multi-chunk import) would send newPlaylist twice and make two playlists.
let importSaving = false;

function updateImportAddBtn() {
    // Addable = checked and playable. Spotify tracks use '' (resolve on play);
    // an unmatched paste line uses null and can't be added.
    const n = importSelection.filter(s => s.checked && s.youtube_id !== null).length;
    const btn = document.getElementById('importAddBtn');
    if (btn && !importSaving) {
        btn.textContent = n > 0 ? `Add ${n} song${n === 1 ? '' : 's'}` : 'Add songs';
        btn.disabled = n === 0;
    }
}

// Spotify preview: tracks are exact; YouTube id resolves lazily on play, so
// they need no per-song match here (youtube_id '' is playable via resolve).
function showImportPreview(data) {
    hideImportLoading();
    const songs = data.songs || [];
    importSelection = songs.map(s => ({
        title: s.title, artist: s.artist, album: s.album || '', cover: s.cover || '',
        spotify_id: s.spotify_id || '', youtube_id: '', matchLabel: '', needsMatch: false, checked: true,
    }));
    const missing = (data.playlistTotal || 0) - songs.length;
    // Cut short by Spotify's limit, or its asking for fewer requests: the
    // server's sentence says when to try again
    const note = data.incomplete
        ? (data.limit
            ? `Only ${songs.length} of ${data.playlistTotal} songs could be read. ${data.limit}`
            : `Spotify stopped answering after ${songs.length} of ${data.playlistTotal} songs. Go back and try again to get them all.`)
        : missing > 0
            ? `Spotify shared ${songs.length} of its ${data.playlistTotal} songs (local files and unavailable songs stay behind).`
            : '';
    renderImportChecklist(data.name || 'Playlist', true, note);
}

// One pasted line: { artist, title, query }.
// Songs copied from Apple Music on a Mac paste as tab-separated columns:
// Name, Time, Artist, Album, … (some views put the track number first).
// They're read by position, so a title that is a number ("1979", "22")
// stays: only a leading track-number column and the Time column go.
function parsePasteLine(line) {
    if (line.includes('\t')) {
        const cols = line.split('\t').map(c => c.trim());
        const isTime = (c) => /^\d+:\d{2}(:\d{2})?$/.test(c);
        const t = cols.findIndex(isTime);
        // A leading number is the track number in "#, Name, Time, …" (and,
        // with no Time column, when more columns follow it); in "Name,
        // Time, …" it's the name
        const trackNo = /^\d+$/.test(cols[0]) && (t === 2 || (t === -1 && cols.filter(Boolean).length > 2));
        const rest = cols.filter((c, i) => c && !(trackNo && i === 0) && !isTime(c));
        const title = rest[0] || '';
        const artist = rest[1] || '';
        if (title) {
            return artist
                ? { artist, title, query: `${artist} - ${title}` }
                : { artist: '', title, query: title };
        }
    }
    const m = line.split(/\s+[-–—]\s+/); // "Artist - Title" (hyphen/en/em dash)
    if (m.length >= 2) return { artist: m[0].trim(), title: m.slice(1).join(' - ').trim(), query: line };
    return { artist: '', title: line, query: line };
}

// Paste list: parse "Artist - Title" lines, resolve each to a YouTube video
// so the user can review matches before adding.
async function resolvePasteList() {
    const raw = (document.getElementById('pasteImportInput').value || '').trim();
    if (!raw) return;
    const PASTE_MAX = 1000;
    const allLines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    const lines = allLines.slice(0, PASTE_MAX);
    if (lines.length === 0) return;
    const pasteNote = allLines.length > PASTE_MAX
        ? `Matched the first ${PASTE_MAX} of ${allLines.length} lines: paste the rest as a second import.`
        : '';

    const parsed = lines.map(parsePasteLine);

    const loading = document.getElementById('spotifyImportLoading');
    const loadingText = document.getElementById('spotifyImportLoadingText');
    loading.style.display = '';
    document.getElementById('spotifyImportPreview').style.display = 'none';
    document.getElementById('importTabs').style.display = 'none';
    document.getElementById('importPastePane').style.display = 'none';

    // Resolve with limited concurrency to stay friendly to the throttle.
    // Results collect locally and only become the preview if this run is
    // still current when it finishes (Back, a tab switch or closing cancels it).
    const run = ++importRunSeq;
    const stale = () => run !== importRunSeq;
    const results = new Array(parsed.length);
    let done = 0;
    const CONCURRENCY = 4;
    let cursor = 0;
    async function worker() {
        while (cursor < parsed.length && !stale()) {
            const idx = cursor++;
            const p = parsed[idx];
            let match = null;
            let rateLimited = false;
            try {
                const data = await postJsonRetrying('/search-youtube', { query: p.query }, {
                    retries: 8,
                    cancelled: stale,
                    onWait: (s) => {
                        if (loadingText && !stale()) loadingText.textContent = `Matching ${done}/${parsed.length}… pausing ${s}s for YouTube's search limit`;
                    },
                });
                rateLimited = !!data.rateLimited;
                match = data.success && Array.isArray(data.results) ? data.results[0] : null;
            } catch (e) { /* leave unmatched */ }
            if (stale()) return;
            results[idx] = match ? {
                title: p.title, artist: p.artist, album: '', cover: match.thumbnail || '',
                spotify_id: '', youtube_id: match.videoId, needsMatch: true,
                matchLabel: `▸ ${match.title}${match.channel ? ' · ' + match.channel : ''}`, checked: true,
            } : {
                title: p.title, artist: p.artist, album: '', cover: '',
                spotify_id: '', youtube_id: null, needsMatch: true,
                matchLabel: rateLimited ? 'Not searched: too many searches, try again in a minute' : 'No match found',
                checked: false,
            };
            done++;
            if (loadingText) loadingText.textContent = `Matching ${done}/${parsed.length}…`;
        }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, parsed.length) }, worker));
    if (stale()) return;

    importSelection = results;
    renderImportChecklist('Pasted list', parsed.length >= 20, pasteNote);
}

async function confirmImportSelection() {
    if (importSaving) return;
    const songs = importSelection
        .filter(s => s.checked && s.youtube_id !== null)
        .map(s => ({
            title: s.title, artist: s.artist, album: s.album || '', cover: s.cover || '',
            youtube_id: s.youtube_id || '', mp3_url: '', spotify_id: s.spotify_id || '',
        }));
    if (songs.length === 0) return;
    const nameEl = document.getElementById('importTargetName');
    const target = importTargetChoice() === 'new'
        ? { newPlaylist: ((nameEl && nameEl.value) || '').trim() || importSourceName || 'Imported playlist' }
        : { playlist: String(importPlaylistId || activePlaylistId) };

    importSaving = true;
    const btn = document.getElementById('importAddBtn');
    if (btn) {
        btn.disabled = true;
        btn.textContent = `Adding ${songs.length} song${songs.length === 1 ? '' : 's'}…`;
    }
    let result = null;
    try {
        result = await bulkAddSongs(songs, target);
    } finally {
        // A new playlist ends in a reload: stay locked until the page goes.
        if (!(result && result.reload)) {
            importSaving = false;
            updateImportAddBtn();
        }
    }
    if (!result) return;
    if (result.reload) {
        // Close first, then reload: on phones closing is a history.back(),
        // and a reload started before it would be cancelled by it.
        let started = false;
        const reload = () => { if (!started) { started = true; location.reload(); } };
        window.addEventListener('popstate', reload, { once: true });
        hideSpotifyImportModal();
        setTimeout(reload, 400); // desktop: closing was immediate, no popstate
        return;
    }
    if (result.success) hideSpotifyImportModal();
}

// Add many songs in ONE request (bulk import path). `target` is {} for the
// active playlist, { playlist: id }, or { newPlaylist: name } to create one: the first
// chunk creates it and later chunks follow it by id. Reloads the playlist
// from the server afterward so songsData reflects exactly what was stored
// (dedupe means the count may be lower than what was sent). A new playlist
// instead returns { reload: true }: the caller closes the import window and
// reloads onto it, since crate cards are server-rendered.
async function bulkAddSongs(songs, target = {}) {
    if (!Array.isArray(songs) || songs.length === 0) return { success: false };
    // The server caps one addBatch at 200 songs; long playlists go in chunks.
    const CHUNK = 200;
    const result = { success: true, added: 0, skipped: 0, playlistId: '' };
    let where = target;
    // The playlist the songs go to, named now (not whatever is open later)
    const id = target.newPlaylist ? null : String(target.playlist != null ? target.playlist : activePlaylistId);
    for (let i = 0; i < songs.length; i += CHUNK) {
        let part;
        if (id) writeBegin(id);
        try {
            const resp = await fetch('/save-music', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'addBatch', songs: songs.slice(i, i + CHUNK), ...where }),
            });
            part = await resp.json();
        } catch (e) {
            part = { success: false, error: 'Import failed — check your connection' };
        } finally {
            if (id) writeEnd(id);
        }
        if (!part.success) {
            // Earlier chunks are already saved; say so rather than hide them.
            const stopped = result.added > 0
                ? `Added ${result.added}, then stopped: ${part.error || 'import failed'}`
                : (part.error || 'Import failed');
            if (result.added === 0) { showBulkToast(stopped); return { success: false }; }
            result.success = false;
            result.message = stopped;
            break;
        }
        result.added += part.added || 0;
        result.skipped += part.skipped || 0;
        if (part.playlistId) {
            result.playlistId = part.playlistId;
            where = { playlist: part.playlistId };  // later chunks: same playlist
        }
    }

    if (target.newPlaylist && result.playlistId) {
        // Land on the new playlist: make it the active one; the caller then
        // reloads so its crate card renders, and the toast waits for that page.
        try {
            await fetch('/save-music', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'switchPlaylist', playlist: result.playlistId }),
            });
        } catch (e) { /* the playlist exists either way; the reload shows it */ }
        const skipped = result.skipped > 0
            ? ` · ${result.skipped} duplicate${result.skipped === 1 ? '' : 's'} skipped`
            : '';
        const msg = result.message
            || `Imported “${target.newPlaylist}” · ${result.added} song${result.added === 1 ? '' : 's'}${skipped}`;
        toastAfterReload(msg);
        return { ...result, reload: true }; // the caller closes the window, then reloads
    }
    if (result.message) showBulkToast(result.message);

    // Reload that playlist's songs so local state matches the DB: into its
    // copy in memory (the playing list, or the one on screen), if any.
    try {
        const res = await saveMusicRequest({ action: 'getPlaylist', playlist: id });
        const fresh = res && res.success && res.playlist && Array.isArray(res.playlist.songs) ? res.playlist.songs : null;
        if (fresh) {
            const arr = id === String(activePlaylistId) ? songsData
                : (viewedId !== null && id === String(viewedId) && viewedSongs) ? viewedSongs : null;
            if (arr) {
                // The songs before stay the same objects (the playing song is
                // found by identity) when the server only appended.
                const prefix = fresh.length >= arr.length && arr.every((s, i) => songPlayKey(s) === songPlayKey(fresh[i]));
                if (prefix) arr.push(...fresh.slice(arr.length));
                else { arr.length = 0; fresh.forEach(s => arr.push(s)); }
                if (arr === songsData && shuffleMode !== 'off') buildShuffleQueue();
                if (arr === listSongs()) rebuildSongList();
                updateTrackCount(id, arr);
            } else if (playlistsMeta[id]) {
                playlistsMeta[id].songCount = fresh.length;
                setCrateCardCount(id, fresh.length);
            }
            if (id === 'favorites') {
                fresh.forEach(s => favoriteKeys.add(songPlayKey(s)));
                updateFavoriteHearts();
            }
        }
    } catch (e) { /* local state stays as-is; a reload will reconcile */ }

    if (!result.success) return result; // partial-failure toast already shown
    const msg = result.skipped > 0
        ? `Added ${result.added} · skipped ${result.skipped} duplicate${result.skipped === 1 ? '' : 's'}`
        : `Added ${result.added} song${result.added === 1 ? '' : 's'}`;
    showBulkToast(msg);
    return result;
}
