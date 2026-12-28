// ============================================================
// SYNCED LYRICS (LRCLIB) — which of LRCLIB's entries a song gets (its
// language, the played version's length, "Other lyrics"), the lines in the
// sleeve (#sleeveLyrics) and which one is lit, and the controls under them
// (on/off, the sync offset).
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like the
// other pieces. Nothing that runs while the page loads reads this file's
// let and const (Now Playing's layout and the bar's button, in desktop.js,
// read lyricsEnabled once Now Playing is open); being first keeps it safe
// if something ever does.
//
// On load this file reads what was saved on this device (on or off, the
// offsets, the picks) and wires the controls' buttons; it uses nothing from
// script.js then. A saved value it can't read counts as none: throwing here
// would stop every file after this one, script.js included
// (lyrics-wiring-check A4). Later, script.js calls in:
// loadLyricsForSong when the song changes, updateActiveLyric ten times a
// second as it plays (updateSleeveProgress), maybeRefineLyricsWithDuration
// once it plays and its length is known, clearActiveLyricHighlight on a
// restart, and toggleLyrics from Settings and the desktop's buttons.
// cloud-music.js calls loadLyricsForSong too. What this file uses from
// script.js (ytPlayer, currentRadioSong, seekPlaceWithin,
// updateSleeveProgress, the bar's dvSyncLyricsBtn) and the page's songsData
// is reached then.
//
// Not here: the phone's full-screen lyrics, and where the desktop shows the
// lyrics (Now Playing, the side panel). Those are layout, in script.js and
// desktop.js.
// ============================================================

let currentLyrics = null; // array of {time, text} or null
let activeLyricIndex = -1;
let lyricsRequestId = 0; // guards against stale lyrics from previous songs

// User settings: global on/off plus a per-song sync offset (seconds added to
// playback time — positive shows lyrics sooner). Both survive reloads.
let lyricsEnabled = true;
try { lyricsEnabled = localStorage.getItem('lyricsEnabled') !== '0'; } catch (e) {}
let lyricsOffsets = {};
try { lyricsOffsets = JSON.parse(localStorage.getItem('lyricsOffsets') || '{}') || {}; } catch (e) {}
let currentLyricsOffset = 0;
// Per song, the LRCLIB entry the listener picked with "Other lyrics"
let lyricsChoices = {};
try { lyricsChoices = JSON.parse(localStorage.getItem('lyricsChoices') || '{}') || {}; } catch (e) {}

function lyricsOffsetKey(song) {
    return `${song.artist}|||${song.title}`;
}

// One LRC line can carry several timestamps ("[00:12.00][01:30.00]chorus"
// for a repeated chorus), "[offset:+500]" shifts every line by that many ms
// (positive = sooner), and a timestamp with no text marks where the line
// before it ends: an instrumental break, where nothing should stay lit.
function parseLRC(lrcString) {
    const stamp = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    const offsetMatch = lrcString.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im);
    const offset = offsetMatch ? parseInt(offsetMatch[1], 10) / 1000 : 0;
    const entries = [];
    for (const raw of lrcString.split(/\r?\n/)) {
        const line = raw.trim();
        const times = [];
        let rest = line;
        let m;
        stamp.lastIndex = 0;
        // Timestamps only count at the start of the line, one after another
        while ((m = stamp.exec(rest)) && m.index === 0) {
            const frac = m[3] || '0';
            const ms = frac.length === 1 ? parseInt(frac, 10) * 100
                : frac.length === 2 ? parseInt(frac, 10) * 10 : parseInt(frac, 10);
            times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + ms / 1000);
            rest = rest.slice(m[0].length);
            stamp.lastIndex = 0;
        }
        const text = rest.trim();
        for (const t of times) entries.push({ time: Math.max(0, t - offset), text });
    }
    entries.sort((a, b) => a.time - b.time);
    const result = [];
    entries.forEach((e, i) => {
        if (!e.text) return;
        const next = entries[i + 1];
        const line = { time: e.time, text: e.text };
        if (next && !next.text) line.end = next.time;
        result.push(line);
    });
    return result;
}

// Strip YouTube-title junk that hurts LRCLIB search recall.
// Version descriptors like (Live) or (Acoustic) are kept on purpose —
// they identify which lyrics/timings we actually want.
function cleanTrackTitle(title) {
    return (title || '')
        .replace(/\s*[\(\[][^\)\]]*official[^\)\]]*[\)\]]/gi, '')
        .replace(/\s*[\(\[][^\)\]]*(music\s*video|lyric(s)?(\s*video)?|visuali[sz]er|video\s*clip|videoclip|audio|hd|4k|hq)[^\)\]]*[\)\]]/gi, '')
        .replace(/\s*[\(\[]\s*(feat|ft)\.?[^\)\]]*[\)\]]/gi, '')
        .replace(/\s+(feat|ft)\.?\s+.+$/i, '')
        .replace(/\s*\|.*$/, '')
        .replace(/["“”]/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim() || title;
}

function cleanArtistName(artist) {
    return (artist || '')
        .replace(/\s*-\s*Topic$/i, '')
        .replace(/VEVO$/i, '')
        .replace(/\s*[\(\[]\s*(feat|ft)\.?[^\)\]]*[\)\]]/gi, '')
        .replace(/\s+(feat|ft)\.?\s+.+$/i, '')
        .trim() || artist;
}

async function lrclibSearch(params) {
    const resp = await fetch(`https://lrclib.net/api/search?${new URLSearchParams(params)}`);
    // A busy or failing server isn't "no lyrics": throw, so nothing is cached
    if (!resp.ok) throw new Error('lrclib ' + resp.status);
    const data = await resp.json();
    return Array.isArray(data) ? data : [];
}

// LRCLIB reports each entry's duration; the YouTube video's duration tells us
// which version (album/live/sped-up) we're actually playing.
const LYRICS_DURATION_TOLERANCE = 7; // seconds

// Lower-case, accents off, punctuation to spaces: "Beyoncé – Halo!" and
// "beyonce halo" compare equal.
function lyricsNorm(str) {
    return (str || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// How well an entry's own names fit the song: 2 the same, 1 one inside the
// other (a "- Remastered" suffix, "A & B" for "A"), 0 something else.
function lyricsNameFit(wanted, got) {
    const w = lyricsNorm(wanted), g = lyricsNorm(got);
    if (!w || !g) return 0;
    if (w === g) return 2;
    if (g.includes(w) || w.includes(g)) return 1;
    // Channel names drop the spaces: "DaftPunkVEVO" → "DaftPunk"
    const ws = w.replace(/ /g, ''), gs = g.replace(/ /g, '');
    return (ws === gs || gs.includes(ws) || ws.includes(gs)) ? 1 : 0;
}

// Is the entry by this song's artist? A YouTube upload's "artist" is often
// a channel and its title "Artist - Song", so the title can vouch for it.
function lyricsArtistFits(artist, title, r) {
    if (lyricsNameFit(artist, r.artistName) > 0) return true;
    const t = lyricsNorm(title), a = lyricsNorm(r.artistName);
    return !!a && (` ${t} `).includes(` ${a} `);
}

// Translations and romanisations sit on LRCLIB under the same song with the
// same duration, so a duration-only pick can land on another language.
// Some say so in their names…
const LYRICS_TRANSLATION_RE = /translat|traduc|tradu[çc][aã]o|übersetz|перевод|çeviri|terjemah|romani[sz]|romaji|english version|eng sub/i;

function isLyricsTranslation(r, title) {
    if (LYRICS_TRANSLATION_RE.test(title || '')) return false; // asked for one
    return LYRICS_TRANSLATION_RE.test(`${r.trackName || ''} ${r.albumName || ''} ${r.name || ''}`);
}

// …and many don't, so each entry is also sorted by the script its words are
// written in, and the script most entries of the right version agree on wins.
const LYRICS_SCRIPTS = [
    ['ko', /\p{Script=Hangul}/gu],
    ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
    ['zh', /\p{Script=Han}/gu],
    ['ru', /\p{Script=Cyrillic}/gu],
    ['ar', /\p{Script=Arabic}/gu],
    ['he', /\p{Script=Hebrew}/gu],
    ['el', /\p{Script=Greek}/gu],
    ['th', /\p{Script=Thai}/gu],
    ['hi', /\p{Script=Devanagari}/gu],
    ['latin', /\p{Script=Latin}/gu],
];

function lyricsText(r) {
    return (r.syncedLyrics || r.plainLyrics || '').replace(/\[[^\]]*\]/g, '');
}

function lyricsScript(r) {
    if (r._script) return r._script;
    const text = lyricsText(r);
    const counts = {};
    for (const [name, re] of LYRICS_SCRIPTS) counts[name] = (text.match(re) || []).length;
    // Japanese mixes kanji in with its kana: any real share of kana is Japanese
    if (counts.ja > 0 && counts.ja * 5 >= counts.zh) { counts.ja += counts.zh; counts.zh = 0; }
    let best = 'latin', most = 0;
    for (const name in counts) if (counts[name] > most) { best = name; most = counts[name]; }
    r._script = best;
    return best;
}

const LYRICS_SCRIPT_LABELS = {
    ko: '한국어', ja: '日本語', zh: '中文', ru: 'Кириллица', ar: 'العربية', he: 'עברית',
    el: 'Ελληνικά', th: 'ไทย', hi: 'हिन्दी', latin: 'Latin',
};

// Every usable entry for this song, best first. Duration is the played
// version's length in seconds, or 0 while it isn't known yet.
function rankLyricsResults(results, duration, title = '', artist = '') {
    results = results.filter(r => (r.syncedLyrics || r.plainLyrics) && !r.instrumental);
    if (!results.length) return [];

    // Only entries for this song by this artist. When names are missing (an
    // upload with no tags) there is nothing to check against, so keep all.
    if (title && artist) {
        results = results.filter(r =>
            lyricsNameFit(title, r.trackName) > 0 && lyricsArtistFits(artist, title, r));
        if (!results.length) return []; // someone else's song: no lyrics beats wrong ones
    }

    const off = r => typeof r.duration === 'number' && duration > 0 ? Math.abs(r.duration - duration) : Infinity;
    const rightVersion = r => off(r) <= LYRICS_DURATION_TOLERANCE;

    // The script the right version's entries mostly agree on (all entries
    // while the duration isn't known). Labelled translations don't vote.
    const voters = results.filter(r => !isLyricsTranslation(r, title));
    const pool = voters.some(rightVersion) ? voters.filter(rightVersion) : voters;
    const votes = {};
    pool.forEach(r => { votes[lyricsScript(r)] = (votes[lyricsScript(r)] || 0) + 1; });
    const mainScript = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];

    const nameScore = r => lyricsNameFit(title, r.trackName) + lyricsNameFit(artist, r.artistName);
    const flag = cond => (cond ? 0 : 1);
    return results.slice().sort((a, b) =>
        flag(!isLyricsTranslation(a, title)) - flag(!isLyricsTranslation(b, title))
        || flag(lyricsScript(a) === mainScript) - flag(lyricsScript(b) === mainScript)
        || flag(rightVersion(a)) - flag(rightVersion(b))
        || flag(!!a.syncedLyrics) - flag(!!b.syncedLyrics)
        || nameScore(b) - nameScore(a)
        || off(a) - off(b));
}

// The entry to show, from the ranked list. A synced entry for a different
// version would light the wrong lines: slightly off (≤20s) can still be
// nudged with the offset buttons; further off shows its words unsynced.
function lyricsResultToShow(r, duration) {
    if (!r) return null;
    const off = typeof r.duration === 'number' && duration > 0 ? Math.abs(r.duration - duration) : 0;
    if (r.syncedLyrics && off > 20) return r.plainLyrics ? { ...r, syncedLyrics: null } : null;
    return r;
}

// The best entry in each other language or wording, for "Other lyrics":
// one per script, plus differently-worded ones (a second translation).
function lyricsVersions(ranked) {
    const seen = new Set();
    const versions = [];
    for (const r of ranked) {
        const sig = lyricsScript(r) + '|' + lyricsNorm(lyricsText(r)).slice(0, 80);
        if (seen.has(sig)) continue;
        seen.add(sig);
        versions.push(r);
        if (versions.length >= 6) break;
    }
    return versions;
}

// LRCLIB's answers per song, so a later pick (with the real duration, or
// another version) needs no new request. Failed requests aren't kept.
const lyricsSearchCache = {};

async function searchLyricsCandidates(title, artist) {
    const cacheKey = `${artist}|||${title}`;
    if (lyricsSearchCache[cacheKey]) return lyricsSearchCache[cacheKey];

    let cleanTitle = cleanTrackTitle(title);
    let cleanArtist = cleanArtistName(artist);

    let results = await lrclibSearch({ track_name: cleanTitle, artist_name: cleanArtist });
    if (!results.length && (cleanTitle !== title || cleanArtist !== artist)) {
        results = await lrclibSearch({ track_name: title, artist_name: artist });
    }
    // YouTube uploads often read "Artist - Song" with a channel for artist
    const dash = cleanTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (!results.length && dash) {
        results = await lrclibSearch({ track_name: dash[2], artist_name: dash[1] });
        if (results.length) { cleanArtist = dash[1]; cleanTitle = dash[2]; }
    }
    if (!results.length) {
        // Loosest pass: full-text query, catches swapped/joined fields.
        results = await lrclibSearch({ q: `${cleanArtist} ${cleanTitle}` });
    }
    const entry = { results, cleanTitle, cleanArtist };
    lyricsSearchCache[cacheKey] = entry;
    return entry;
}

// The lyrics to show for a song: { type, lines | text, id, versions,
// versionIndex }, or null. A version the listener chose for this song wins.
async function fetchLyrics(title, artist, duration = 0, song = null) {
    let found;
    try {
        found = await searchLyricsCandidates(title, artist);
    } catch (e) {
        return undefined; // network hiccup: keep what's shown, try again later
    }
    const ranked = rankLyricsResults(found.results, duration, found.cleanTitle, found.cleanArtist);
    if (!ranked.length) return null;

    const versions = lyricsVersions(ranked);
    const chosenId = song ? lyricsChoices[lyricsOffsetKey(song)] : undefined;
    let index = chosenId !== undefined ? versions.findIndex(r => r.id === chosenId) : -1;
    if (index < 0) index = 0;
    const r = index === 0 ? lyricsResultToShow(versions[0], duration) : versions[index];
    if (!r) return null;

    let result = null;
    if (r.syncedLyrics) {
        const parsed = parseLRC(r.syncedLyrics);
        if (parsed.length > 0) result = { type: 'synced', lines: parsed };
    }
    if (!result && r.plainLyrics) result = { type: 'plain', text: r.plainLyrics };
    if (!result) return null;
    result.id = r.id;
    result.versions = versions;
    result.versionIndex = index;
    result.matchedWithDuration = duration > 0;
    return result;
}

// DOM refs and word weights are cached at render time so the 100ms playback
// tick never has to query or measure the DOM — repeated querySelectorAll over
// every line/word caused an audible hitch on each line change once most songs
// started getting synced lyrics.
let lyricsLineEls = [];

function renderLyrics(lyrics, placeholderText = 'No lyrics available') {
    const container = document.getElementById('sleeveLyrics');
    if (!container) return;
    container.innerHTML = '';
    activeLyricIndex = -1;
    lyricsLineEls = [];

    if (!lyrics) {
        currentLyrics = null;
        const placeholder = document.createElement('div');
        placeholder.className = 'lyrics-placeholder';
        placeholder.textContent = placeholderText;
        container.appendChild(placeholder);
        updateLyricsControls();
        return;
    }

    if (lyrics.type === 'plain') {
        // Render plain lyrics as individual lines so they get the same styling
        currentLyrics = null;
        const plainLines = lyrics.text.split('\n').filter(l => l.trim());
        plainLines.forEach(text => {
            const div = document.createElement('div');
            div.className = 'lyrics-line lyrics-line-plain';
            div.textContent = text;
            container.appendChild(div);
        });
        updateLyricsControls();
        return;
    }

    // Synced lyrics — whole-line highlighting driven by LRCLIB's real
    // per-line timestamps (word-level sweep was estimated and often wrong).
    currentLyrics = lyrics.lines;
    lyrics.lines.forEach((line, i) => {
        const div = document.createElement('div');
        div.className = 'lyrics-line';
        div.dataset.index = i;
        div.textContent = line.text;

        div.addEventListener('click', () => {
            if (ytPlayer && ytPlayer.seekTo) {
                const to = seekPlaceWithin(Math.max(0, line.time - currentLyricsOffset));
                ytPlayer.seekTo(to, true);
                updateSleeveProgress(to);
            }
        });
        container.appendChild(div);
        lyricsLineEls.push(div);
    });
    updateLyricsControls();
}

function updateActiveLyric(at) {
    if (!currentLyrics || !ytPlayer || !ytPlayer.getCurrentTime) return;
    // The place just drawn, if given (updateSleeveProgress): after a seek
    // YouTube's player still reports the old one for a moment. A
    // microsecond's leeway: a tap on a line seeks to its time less the
    // offset, and adding the offset back can come out a hair short of it
    const time = (typeof at === 'number' && isFinite(at) ? at : ytPlayer.getCurrentTime()) + currentLyricsOffset + 1e-6;
    let newIndex = -1;
    for (let i = currentLyrics.length - 1; i >= 0; i--) {
        if (time >= currentLyrics[i].time) {
            // Past the line's end mark: a break, so nothing is lit
            if (typeof currentLyrics[i].end !== 'number' || time < currentLyrics[i].end) newIndex = i;
            break;
        }
    }

    const lines = lyricsLineEls;
    if (!lines.length) return;

    if (newIndex !== activeLyricIndex) {
        const prevIndex = activeLyricIndex;
        activeLyricIndex = newIndex;

        // Only touch the two lines that changed — never the whole list
        if (prevIndex >= 0 && lines[prevIndex]) {
            lines[prevIndex].classList.remove('active');
        }
        if (newIndex >= 0 && lines[newIndex]) {
            lines[newIndex].classList.add('active');
            const container = document.getElementById('sleeveLyrics');
            if (container) {
                const scrollTarget = lines[newIndex].offsetTop - container.offsetTop - container.clientHeight / 2 + lines[newIndex].offsetHeight / 2;
                container.scrollTo({ top: scrollTarget, behavior: 'smooth' });
            }
        }
    }
}

// Un-highlight the current line and forget the position. Needed anywhere
// that resets activeLyricIndex directly: updateActiveLyric only touches
// the lines that changed, so it won't clean up after a hard reset.
function clearActiveLyricHighlight() {
    if (activeLyricIndex >= 0 && lyricsLineEls[activeLyricIndex]) {
        lyricsLineEls[activeLyricIndex].classList.remove('active');
    }
    activeLyricIndex = -1;
}

function showLyricsLoading() {
    const container = document.getElementById('sleeveLyrics');
    if (!container) return;
    container.innerHTML = '<div class="lyrics-placeholder">Loading lyrics...</div>';
    currentLyrics = null;
    activeLyricIndex = -1;
    lyricsLineEls = [];
}

let currentLyricsResult = null; // last fetch result for the song on the platter

async function loadLyricsForSong(song, duration = 0, isRefine = false) {
    if (!song || !song.title || !song.artist) {
        currentLyricsResult = null;
        renderLyrics(null);
        return;
    }
    currentLyricsOffset = lyricsOffsets[lyricsOffsetKey(song)] || 0;
    if (!lyricsEnabled) {
        lyricsRequestId++; // cancel any in-flight fetch's render
        currentLyricsResult = null;
        renderLyrics(null, 'Lyrics are off');
        return;
    }
    const requestId = ++lyricsRequestId;
    // Refines happen mid-song over already-visible lyrics — no loading flash
    if (!isRefine) showLyricsLoading();
    const lyrics = await fetchLyrics(song.title, song.artist, duration, song);
    // Only render if this is still the active request (prevents stale lyrics)
    if (requestId !== lyricsRequestId) return;
    if (lyrics === undefined) {
        // The request failed: a refine keeps what's shown, a first load says so
        if (!isRefine) { currentLyricsResult = null; renderLyrics(null); }
        return;
    }
    // A refine that lands on the same pick has nothing new to show;
    // skipping the render avoids a visible blink and scroll reset.
    const unchanged = isRefine && lyrics && currentLyricsResult && lyrics.id === currentLyricsResult.id
        && lyrics.type === currentLyricsResult.type;
    if (unchanged) {
        currentLyricsResult.matchedWithDuration = lyrics.matchedWithDuration;
        currentLyricsResult.versions = lyrics.versions;
        currentLyricsResult.versionIndex = lyrics.versionIndex;
        updateLyricsControls();
        return;
    }
    currentLyricsResult = lyrics;
    renderLyrics(lyrics);
}

// "Other lyrics": step to the next language or wording LRCLIB has for this
// song, and remember the pick for it (back to the first clears the choice).
async function nextLyricsVersion() {
    const song = currentRadioSong || songsData[currentSongIndex];
    const cur = currentLyricsResult;
    if (!song || !cur || !cur.versions || cur.versions.length < 2) return;
    const next = (cur.versionIndex + 1) % cur.versions.length;
    const key = lyricsOffsetKey(song);
    if (next === 0) delete lyricsChoices[key];
    else lyricsChoices[key] = cur.versions[next].id;
    try { localStorage.setItem('lyricsChoices', JSON.stringify(lyricsChoices)); } catch (e) {}
    const duration = ytPlayer && ytPlayer.getDuration ? (ytPlayer.getDuration() || 0) : 0;
    await loadLyricsForSong(song, duration, true);
    if (typeof updateActiveLyric === 'function') updateActiveLyric();
}

function updateLyricsControls() {
    const controls = document.getElementById('lyricsControls');
    if (!controls) return;
    controls.classList.toggle('no-sync', !currentLyrics);
    const versions = currentLyricsResult && currentLyricsResult.versions;
    const versionBtn = document.getElementById('lyricsVersionBtn');
    if (versionBtn) {
        const many = !!(versions && versions.length > 1);
        controls.classList.toggle('has-versions', many);
        if (many) {
            const next = versions[(currentLyricsResult.versionIndex + 1) % versions.length];
            const label = 'Other lyrics: ' + (LYRICS_SCRIPT_LABELS[lyricsScript(next)] || 'another version')
                + ` (${currentLyricsResult.versionIndex + 1} of ${versions.length})`;
            versionBtn.title = label;
            versionBtn.setAttribute('aria-label', label);
        }
    }
    const toggle = document.getElementById('lyricsToggleBtn');
    if (toggle) toggle.classList.toggle('off', !lyricsEnabled);
    if (typeof window.dvSyncLyricsBtn === 'function') window.dvSyncLyricsBtn();
    const val = document.getElementById('lyricsOffsetValue');
    if (val) val.textContent = (currentLyricsOffset > 0 ? '+' : '') + currentLyricsOffset + 's';
}

function adjustLyricsOffset(delta) {
    const song = currentRadioSong || songsData[currentSongIndex];
    if (!song || !currentLyrics) return;
    // 0.5s steps, clamped — enough to counter intros/edits without hunting
    currentLyricsOffset = Math.max(-10, Math.min(10, Math.round((currentLyricsOffset + delta) * 2) / 2));
    const key = lyricsOffsetKey(song);
    if (currentLyricsOffset === 0) {
        delete lyricsOffsets[key];
    } else {
        lyricsOffsets[key] = currentLyricsOffset;
    }
    try { localStorage.setItem('lyricsOffsets', JSON.stringify(lyricsOffsets)); } catch (e) {}
    updateLyricsControls();
    updateActiveLyric();
}

function toggleLyrics() {
    lyricsEnabled = !lyricsEnabled;
    localStorage.setItem('lyricsEnabled', lyricsEnabled ? '1' : '0');
    const song = currentRadioSong || songsData[currentSongIndex];
    if (song) {
        const dur = lyricsEnabled && ytPlayer && ytPlayer.getDuration ? (ytPlayer.getDuration() || 0) : 0;
        loadLyricsForSong(song, dur);
    } else {
        renderLyrics(null, lyricsEnabled ? 'Play a song to see lyrics' : 'Lyrics are off');
    }
    updateLyricsControls();
}

// Wire up the lyric controls (script loads at end of body, DOM is ready)
(function initLyricsControls() {
    const minus = document.getElementById('lyricsOffsetMinus');
    const plus = document.getElementById('lyricsOffsetPlus');
    const val = document.getElementById('lyricsOffsetValue');
    const toggle = document.getElementById('lyricsToggleBtn');
    if (minus) minus.addEventListener('click', () => adjustLyricsOffset(-0.5));
    if (plus) plus.addEventListener('click', () => adjustLyricsOffset(0.5));
    if (val) val.addEventListener('click', () => adjustLyricsOffset(-currentLyricsOffset));
    if (toggle) toggle.addEventListener('click', toggleLyrics);
    const version = document.getElementById('lyricsVersionBtn');
    if (version) version.addEventListener('click', nextLyricsVersion);
    updateLyricsControls();
})();

// Once playback starts we finally know the played version's real duration.
// The search is cached, so picking again with it costs no request: it can
// move to the right version's timings, or to the language most of that
// version's entries are in.
function maybeRefineLyricsWithDuration() {
    const song = currentRadioSong || songsData[currentSongIndex];
    if (!song || !currentLyricsResult || currentLyricsResult.matchedWithDuration) return;
    const duration = ytPlayer && ytPlayer.getDuration ? ytPlayer.getDuration() : 0;
    if (!duration) return;
    currentLyricsResult.matchedWithDuration = true; // once per song, not per resume
    loadLyricsForSong(song, duration, true);
}
