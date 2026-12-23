// ============================================================
// SPOTIFY PLAYBACK — Premium streaming through Spotify's Web Playback
// SDK, and the Settings → Spotify connection (status, connect,
// disconnect). spotifyPlayerProxy stands in for the YouTube player
// (ytPlayer) while a Spotify track plays, like mp3PlayerProxy does for
// MP3s.
//
// Who streams: an account with Spotify linked that is Premium. The page
// says whether Spotify is linked as it loads (spotifyLinked,
// player.blade.php). Only the SDK can tell Premium: Spotify no longer puts
// the subscription in /v1/me for an app on its Personal tier, so Settings'
// status says "not Premium" for everyone there. So the SDK's player starts
// for every linked account as the page loads, and its events decide:
// ready (a device) means Premium, account_error means not. Meanwhile a
// Spotify track asked to play waits a moment for it (playSongSource in
// script.js). Once there is a device, every Spotify track plays through
// it, even one with a YouTube match stored on it (from before, or from an
// import): the match is how it plays where Spotify can't. A match found
// while a linked account plays is used for that page only, never stored
// (the server holds to that too: SpotifyResolveController), so a song
// keeps its key (hearts and plays go by it).
//
// Spotify's answer to a play request decides the rest: 401, or a 403 that
// isn't about one track (a link from before the app asked for
// user-modify-playback-state, an account the app's owner hasn't added),
// means Spotify takes none from this page: every Spotify track plays its
// YouTube match here, and the page says to connect again. A player that
// goes away while it plays (Disconnect, an error, no Premium after all)
// hands its song to YouTube (spotifyEngineLost in script.js).
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like
// gif-maker.js and song-scanner.js. The app's script comes before the
// SDK's own <script> (sdk.scdn.co/spotify-player.js, async), which calls
// window.onSpotifyWebPlaybackSDKReady once it loads, or spotifySdkMissing()
// (its onerror) if it can't. As it loads, this file only sets its state
// and that hook, reading nothing but the page's spotifyLinked; the
// script.js things it uses (ytPlayer, onPlayerStateChange, currentVolume,
// showPlayBlockedHint, spotifyCouldNotPlay, escapeHtml, safeUrl) are
// reached only later: once the SDK is ready, when the connection is
// checked, or when you act (so are spotifyEngineLost, showBulkToast and the
// song request count, songRequestSeq). script.js reads its state
// (spotifyPlayerProxy, spotifyDeviceId, spotifyConnected, spotifySdkGaveUp,
// spotifyYoutubeOnce, spotifyTracksFailed, spotifyTrackOnYoutube) and calls
// its functions only in functions that run later too. It calls checkSpotifyStatus() when
// Settings opens, and from its DOMContentLoaded handler (after every file
// has run) when the page comes back from Spotify's sign-in
// (?spotify=connected or signed-in); the page's buttons call
// connectSpotify() and disconnectSpotify(). All from the one script, so
// they always come from the same build.
// ============================================================

let spotifyPlayerProxy = null;
let spotifyDeviceId = null;
// Spotify linked to this account, as the page was told (a page without
// spotifyLinked says no). Settings' status can only add it: its "not
// connected" is also what a Spotify hiccup gives. Disconnect takes it away.
let spotifyConnected = typeof spotifyLinked !== 'undefined' && spotifyLinked === true;
// null until Spotify's player says: true once it has a device, false on
// account_error (no Premium). From Settings' status only a yes is taken.
let spotifyPremium = null;
// This page's player can't stream (it couldn't start, or no device came in
// time): Spotify tracks stop waiting for it. Its ready clears it.
let spotifySdkGaveUp = false;
// Spotify takes no play requests from this page (see above): its player is
// let go, and isn't started again until the page loads afresh
let spotifyRefused = false;
// The player being started: one at a time, whoever asks
let spotifyPlayerStarting = null;
// Bumped by Disconnect: a status answer asked for before it is out of date
let spotifyStatusRound = 0;
// This page only: a Spotify track's YouTube match used without storing it,
// and the tracks Spotify wouldn't play here
const spotifyYoutubeOnce = new Map();
const spotifyTracksFailed = new Set();
// A Spotify track that started on YouTube (no device in time, or refused)
// stays there until it is asked for again: Pause and Play don't move it
let spotifyTrackOnYoutube = null;

// Called by the Spotify SDK script when it loads
window.onSpotifyWebPlaybackSDKReady = function() {
    if (spotifyPlayerWanted()) initSpotifyPlayer();
};

// The SDK script didn't load (blocked, offline): nothing to wait for
function spotifySdkMissing() {
    spotifySdkGaveUp = true;
}

// Spotify's player is wanted here: Spotify linked, not known to lack
// Premium. Not in the phone app's WebView (?app=1), whose own player plays
// every song and which can't play Spotify's.
function spotifyPlayerWanted() {
    return spotifyConnected && spotifyPremium !== false && !spotifyRefused
        && !window.ReactNativeWebView && !new URLSearchParams(window.location.search).has('app');
}

// A Spotify track may yet stream here: worth waiting a moment for the player
function spotifyMayStream() {
    return spotifyPlayerWanted() && !spotifySdkGaveUp;
}

// A song that plays through Spotify's player now: a Spotify track (no file
// of its own) that Spotify hasn't refused here and that didn't just start
// on YouTube, with the player's device ready. A YouTube match stored on it
// doesn't stop it: that's how it plays where Spotify can't.
function songPlaysOnSpotify(song) {
    return !!(song && song.spotify_id && !song.mp3_url && song !== spotifyTrackOnYoutube
        && !spotifyTracksFailed.has(song.spotify_id) && spotifyPlayerProxy && spotifyDeviceId);
}

// A song starts on the player its source picked (called as it loads)
function noteSpotifyTrackStart(song, source) {
    spotifyTrackOnYoutube = song && song.spotify_id && source !== song.spotify_id ? song : null;
}

// The SDK's methods answer with promises: one that fails (a pause the player
// can't do, say) must not show up as an error of the page's
function spotifyQuietly(call) {
    try { Promise.resolve(call()).catch(() => {}); } catch (e) {}
}

// The SDK's state is about this track (its id, or its URI as Spotify plays
// it; linked_from where Spotify swapped in another copy of it)
function spotifyStateIsTrack(state, spotifyId) {
    const cur = state && state.track_window && state.track_window.current_track;
    if (!cur || !spotifyId) return false;
    const id = String(spotifyId).split(':').pop();
    const from = cur.linked_from || {};
    return cur.id === id || from.id === id || cur.uri === 'spotify:track:' + id || from.uri === 'spotify:track:' + id;
}

// Resolves true as soon as Spotify's player has a device, false once it
// won't (no Premium, it can't stream here, Disconnect) or after timeoutMs
function waitForSpotifyDevice(timeoutMs) {
    return new Promise(resolve => {
        const started = Date.now();
        (function poll() {
            if (spotifyDeviceId) return resolve(true);
            if (!spotifyMayStream() || Date.now() - started >= timeoutMs) return resolve(false);
            setTimeout(poll, 250);
        })();
    });
}

// Starts Spotify's player, once: a call while it starts gets that start
function initSpotifyPlayer() {
    if (spotifyPlayerProxy) return Promise.resolve();
    if (!spotifyPlayerStarting) {
        spotifyPlayerStarting = startSpotifyPlayer()
            .catch(() => { spotifySdkGaveUp = true; })
            .finally(() => { spotifyPlayerStarting = null; });
    }
    return spotifyPlayerStarting;
}

async function startSpotifyPlayer() {
    let firstToken = await getSpotifyToken();
    // No token: the link no longer works (or the server is busy)
    if (!firstToken) { spotifySdkGaveUp = true; return; }
    // Disconnected meanwhile, or another start won
    if (!window.Spotify || !spotifyPlayerWanted() || spotifyPlayerProxy) return;

    const player = new Spotify.Player({
        name: 'Music Player',
        // The token just fetched answers the player's first ask; later ones
        // (as each expires) fetch a fresh one
        getOAuthToken: cb => {
            if (firstToken) { const t = firstToken; firstToken = null; cb(t); return; }
            getSpotifyToken().then(t => cb(t || ''));
        },
        volume: (typeof currentVolume !== 'undefined' ? currentVolume : 100) / 100
    });
    // This page's player, not one let go since
    const current = () => !!spotifyPlayerProxy && spotifyPlayerProxy._player === player;
    const cantStream = () => {
        if (current()) spotifySdkGaveUp = true;
        dropSpotifyPlayer(player);
    };

    player.addListener('ready', ({ device_id }) => {
        if (!current()) return;
        spotifyDeviceId = device_id;
        // Only a Premium account gets a device
        spotifyPremium = true;
        spotifySdkGaveUp = false;
    });

    // The device went offline: a song playing on it shows paused, and Play
    // starts it again where it was (playVideo), here or from YouTube
    player.addListener('not_ready', () => {
        if (!current()) return;
        spotifyDeviceId = null;
        spotifyTrackStopped(spotifyPlayerProxy);
    });

    // No Premium: Spotify tracks play their YouTube match from now on
    player.addListener('account_error', () => {
        spotifyPremium = false;
        dropSpotifyPlayer(player);
    });
    // It can't play in this browser (no EME), or the token was refused
    player.addListener('initialization_error', cantStream);
    player.addListener('authentication_error', cantStream);
    // A track Spotify won't play: its YouTube match plays instead. Only while
    // it starts: the SDK says playback_error too when a pause, a resume or a
    // seek fails, and that isn't the track's fault.
    player.addListener('playback_error', () => {
        const proxy = spotifyPlayerProxy;
        if (current() && proxy._starting && proxy._track) spotifyCouldNotPlay(proxy._track, proxy);
    });
    // The browser held the sound back: say so, as for YouTube
    player.addListener('autoplay_failed', () => {
        if (current() && ytPlayer === spotifyPlayerProxy) showPlayBlockedHint();
    });

    player.addListener('player_state_changed', state => {
        if (current()) spotifyStateChanged(spotifyPlayerProxy, state);
    });

    const proxy = {
        _player: player,
        _state: -1,
        _currentTime: 0,
        _duration: 0,
        // The track the page wants on Spotify ('' once it is cued or the
        // song moved to another player), the URI Spotify plays it as (once
        // seen), the request it came with (songRequestSeq) and a count of
        // loads (a newer one takes over)
        _track: '',
        _uri: '',
        _seq: 0,
        _loads: 0,
        // Its play request is on its way; it hasn't been seen playing yet
        // (playback_error counts only then); Spotify let go of it (another
        // device took the account's playback, or this one went offline), so
        // Play has to ask for it again rather than resume
        _loading: false,
        _starting: false,
        _lost: false,
        _poll: 0,
        loadVideoById: async function(spotifyId, startSeconds) {
            const loads = ++this._loads;
            this._seq = songRequestSeq;
            this._track = spotifyId;
            this._uri = '';
            // A new track: until the SDK reports it, nothing of the old one's
            // time counts (Back's 3 s rule reads it), as the MP3 engine's new
            // src resets its own; the old one's news meanwhile doesn't count
            this._currentTime = startSeconds > 0 ? startSeconds : 0;
            this._state = 3;
            this._loading = true;
            this._starting = true;
            this._lost = false;
            // Still this load, on the page's player, and still wanted there
            const wanted = () => this._loads === loads && this._track === spotifyId
                && spotifyPlayerProxy === this && ytPlayer === this;
            const uri = spotifyId.startsWith('spotify:') ? spotifyId : 'spotify:track:' + spotifyId;
            const t = await getSpotifyToken();
            let started = false;
            let status = 0;
            let reason = '';
            // Right after ready, Spotify may not know the device yet (404):
            // one more try a moment later, if this track is still wanted
            for (let tries = 0; tries < 2 && t && wanted(); tries++) {
                if (tries) {
                    await new Promise(r => setTimeout(r, 1000));
                    if (!wanted()) break;
                }
                if (!spotifyDeviceId) break;
                status = 0;
                reason = '';
                try {
                    const body = { uris: [uri] };
                    if (startSeconds > 0) body.position_ms = Math.round(startSeconds * 1000);
                    const r = await fetch('https://api.spotify.com/v1/me/player/play?device_id=' + encodeURIComponent(spotifyDeviceId), {
                        method: 'PUT',
                        headers: { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' },
                        body: JSON.stringify(body)
                    });
                    status = r.status;
                    started = r.ok;
                    if (!started) reason = await r.json().then(d => (d && d.error && d.error.reason) || '', () => '');
                } catch (e) { /* offline: as refused */ }
                if (started || status !== 404) break;
            }
            // This load is over. Another song or player was asked for
            // meanwhile, or this player was let go: whatever did that moved
            // the song on.
            if (this._loads === loads) this._loading = false;
            if (!wanted()) return;
            if (started) {
                // The SDK's news from while the request was on its way didn't
                // count: catch up with where it is now
                spotifyQuietly(() => player.getCurrentState().then(s => {
                    if (s && wanted() && current()) spotifyStateChanged(this, s);
                }));
                return;
            }
            if (status === 403 && reason === 'PREMIUM_REQUIRED') {
                // No Premium after all: its song goes on from YouTube
                spotifyPremium = false;
                dropSpotifyPlayer(player);
            } else if (status === 401 || (status === 403 && (!reason || reason === 'DEVICE_NOT_CONTROLLABLE' || reason === 'REMOTE_CONTROL_DISALLOW'))) {
                // Spotify takes no play requests from this page (its token
                // lacks the permission, or the account isn't one the app's
                // owner added): its song goes on from YouTube, and so does
                // every Spotify track here
                spotifyRefused = true;
                dropSpotifyPlayer(player);
                if (typeof showBulkToast === 'function') {
                    showBulkToast('Spotify wouldn’t play songs here, so they play from YouTube. To play them through Spotify, disconnect Spotify in Settings → Account and connect it again.');
                }
            } else {
                // This track only (or no token, no device, offline)
                spotifyCouldNotPlay(spotifyId, this);
            }
        },
        // Cued: whatever played on Spotify stops (the page shows another song now)
        cueVideoById: function() {
            this.stopVideo();
            this._seq = songRequestSeq;
            this._state = 5;
        },
        // The song moved to another player, or was cued: Spotify stops
        stopVideo: function() {
            const was = this._state;
            this._loads++;
            this._track = '';
            this._uri = '';
            this._loading = false;
            this._starting = false;
            this._lost = false;
            this._currentTime = 0;
            this._state = -1;
            if (was === 1 || was === 3 || was === 0) spotifyQuietly(() => player.pause());
        },
        playVideo: function() {
            // Spotify let go of it: ask for it again, where it was
            if (this._lost && this._track) { this.loadVideoById(this._track, this._currentTime); return; }
            spotifyQuietly(() => player.resume());
        },
        pauseVideo: function() { spotifyQuietly(() => player.pause()); },
        seekTo: function(sec) { spotifyQuietly(() => player.seek(sec * 1000)); },
        setVolume: function(v) { spotifyQuietly(() => player.setVolume(v / 100)); },
        getVolume: function() { return typeof currentVolume !== 'undefined' ? currentVolume : 100; },
        getPlayerState: function() { return this._state; },
        getCurrentTime: function() { return this._currentTime; },
        getDuration: function() { return this._duration; },
        setPlaybackRate: function() {},
        getPlaybackRate: function() { return 1; }
    };
    // Before connect: its events check that this is the page's player
    spotifyPlayerProxy = proxy;

    // connect() resolves false when the player can't connect at all
    Promise.resolve(player.connect()).then(ok => { if (ok === false) cantStream(); }, cantStream);

    // Start progress polling for Spotify (since it doesn't push time updates as frequently)
    proxy._poll = setInterval(() => {
        if (ytPlayer === proxy && proxy._state === 1 && !proxy._loading) {
            spotifyQuietly(() => player.getCurrentState().then(state => {
                if (state && proxy._state === 1 && !proxy._loading) {
                    proxy._currentTime = state.position / 1000;
                    proxy._duration = state.duration / 1000;
                }
            }));
        }
    }, 200);
}

// What the SDK says about its playback (player_state_changed, or asked for)
function spotifyStateChanged(proxy, state) {
    const active = ytPlayer === proxy;
    // Spotify let go of the track: another device took this account's
    // playback (it plays on one at a time)
    if (!state) {
        spotifyTrackStopped(proxy);
        return;
    }
    // Nothing is wanted on Spotify (the song was cued, or moved to another
    // player): a track that starts anyway (a request already on its way) stops
    if (!proxy._track) {
        if (!state.paused) spotifyQuietly(() => proxy._player.pause());
        return;
    }
    // The track from before, while this one's request is on its way
    if (proxy._loading) return;

    const tw = state.track_window || {};
    const cur = tw.current_track || null;
    const ours = spotifyStateIsTrack(state, proxy._track);
    if (ours) {
        if (!proxy._uri) proxy._uri = cur.uri || '';
        proxy._lost = false;
    }
    // Another track plays here than the one this page asked for, once that
    // had played: Spotify went on by itself after it ended (its autoplay), or
    // was told to elsewhere. This page's song ended; the other one stops
    // unless the page starts its next song on Spotify meanwhile.
    if (cur && proxy._uri && cur.uri && cur.uri !== proxy._uri && !ours) {
        if (proxy._state === 1) {
            proxy._state = 0;
            const loads = proxy._loads;
            setTimeout(() => { if (proxy._loads === loads) spotifyQuietly(() => proxy._player.pause()); }, 3000);
            if (active) onPlayerStateChange({ data: 0 });
        } else if (!state.paused) {
            spotifyQuietly(() => proxy._player.pause());
        }
        return;
    }
    // It started (anything playing after the request was taken counts)
    if (ours || !state.paused) proxy._starting = false;

    proxy._currentTime = (state.position || 0) / 1000;
    proxy._duration = (state.duration || 0) / 1000;
    if (!state.paused) {
        proxy._state = 1;
        if (active) onPlayerStateChange({ data: 1 });
        return;
    }
    // Spotify has no "ended": a track that played to its end stops at 0,
    // with no track left, or listed among the ones played
    const played = ours && (tw.previous_tracks || []).some(t => t && t.uri && t.uri === cur.uri);
    if (state.position === 0 && ((!cur && (proxy._state === 1 || proxy._state === 2)) || (proxy._state === 1 && played))) {
        proxy._state = 0;
        if (active) onPlayerStateChange({ data: 0 });
    } else if (proxy._state !== 0) {
        proxy._state = 2;
        if (active) onPlayerStateChange({ data: 2 });
    }
}

// Spotify stopped playing the page's track by itself (not_ready, or another
// device took over): a song that played shows paused, and Play asks for it
// again (playVideo)
function spotifyTrackStopped(proxy) {
    if (!proxy || proxy._state !== 1) return;
    proxy._lost = true;
    proxy._state = 2;
    if (ytPlayer === proxy) onPlayerStateChange({ data: 2 });
}

// Lets a player go: this page's (its device and poll with it), or one that
// isn't the page's any more. The page's, while it was the player its song
// was on: that song goes on from YouTube (spotifyEngineLost).
function dropSpotifyPlayer(player) {
    const proxy = spotifyPlayerProxy;
    if (player && (!proxy || proxy._player !== player)) {
        spotifyQuietly(() => player.disconnect());
        return;
    }
    spotifyDeviceId = null;
    spotifyPlayerProxy = null;
    if (!proxy) return;
    clearInterval(proxy._poll);
    const state = proxy._state;
    // A request still on its way gives up
    proxy._loads++;
    proxy._track = '';
    spotifyQuietly(() => proxy._player.disconnect());
    if (ytPlayer === proxy) spotifyEngineLost(proxy, state);
}

// Inside a tap (noteUserSongAsk): some browsers, Safari above all, let
// Spotify's player make a sound later only if a tap readied it
function spotifyActivateElement() {
    const player = spotifyPlayerProxy && spotifyPlayerProxy._player;
    if (!player || typeof player.activateElement !== 'function') return;
    try { Promise.resolve(player.activateElement()).catch(() => {}); } catch (e) {}
}

async function getSpotifyToken() {
    try {
        const r = await fetch('/spotify?action=token');
        const d = await r.json();
        return d.access_token || null;
    } catch(e) { return null; }
}

// Settings → Spotify: the account as Spotify sees it now. It can tell the
// page that Spotify is linked (connected in another tab since) and, where
// Spotify still says so, that it is Premium; it never takes either back
// (Disconnect does).
async function checkSpotifyStatus() {
    // No Spotify on this server: no card, nothing to ask
    if (typeof spotifyOn !== 'undefined' && !spotifyOn) return;
    const round = spotifyStatusRound;
    try {
        const resp = await fetch('/spotify?action=status');
        const data = await resp.json();
        // Disconnect came after this was asked
        if (round !== spotifyStatusRound) return;

        if (data.configured && data.connected) {
            spotifyConnected = true;
            if (data.user?.premium === true && spotifyPremium === null) spotifyPremium = true;
            if (spotifyPlayerWanted() && window.Spotify && !spotifyPlayerProxy) initSpotifyPlayer();
        }

        const notConfigured = document.getElementById('spotifyNotConfigured');
        const notConnected = document.getElementById('spotifyNotConnected');
        const connected = document.getElementById('spotifyConnected');
        if (!notConfigured || !notConnected || !connected) return;

        if (!data.configured) {
            notConfigured.style.display = '';
            notConnected.style.display = 'none';
            connected.style.display = 'none';
        } else if (data.connected) {
            notConfigured.style.display = 'none';
            notConnected.style.display = 'none';
            connected.style.display = '';

            const info = document.getElementById('spotifyUserInfo');
            const avatarUrl = safeUrl(data.user?.image);
            const avatar = avatarUrl ? `<img class="spotify-user-avatar" src="${escapeHtml(avatarUrl)}" alt="">` : '<div class="spotify-user-avatar"></div>';
            const badge = spotifyPremium === true ? '<span class="spotify-user-badge">PREMIUM</span>' : '';
            info.innerHTML = `${avatar}<span class="spotify-user-name">${escapeHtml(data.user?.name || 'Connected')}</span>${badge}`;
        } else {
            notConfigured.style.display = 'none';
            notConnected.style.display = '';
            connected.style.display = 'none';
        }
    } catch(e) {}
}

function connectSpotify() {
    fetch('/spotify?action=login')
        .then(r => r.json())
        .then(data => {
            if (data.authUrl) {
                window.location.href = data.authUrl;
            } else if (data.error) {
                alert(data.error);
            }
        });
}

function disconnectSpotify() {
    fetch('/spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' })
    })
        .then(() => {
            // Status answers asked for before this are out of date
            spotifyStatusRound++;
            spotifyConnected = false;
            spotifyPremium = null;
            spotifySdkGaveUp = false;
            spotifyRefused = false;
            // Its song, if it played on Spotify, goes on from YouTube
            dropSpotifyPlayer();
            checkSpotifyStatus();
        });
}
