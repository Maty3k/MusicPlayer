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
// checked, or when you act. script.js reads its state (spotifyPlayerProxy,
// spotifyDeviceId, spotifyConnected, spotifySdkGaveUp, spotifyYoutubeOnce,
// spotifyTracksFailed, spotifyTrackOnYoutube) and calls its functions only
// in functions that run later too. It calls checkSpotifyStatus() when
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
    return spotifyConnected && spotifyPremium !== false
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

    player.addListener('not_ready', () => {
        if (current()) spotifyDeviceId = null;
    });

    // No Premium: Spotify tracks play their YouTube match from now on
    player.addListener('account_error', () => {
        spotifyPremium = false;
        dropSpotifyPlayer(player);
    });
    // It can't play in this browser (no EME), or the token was refused
    player.addListener('initialization_error', cantStream);
    player.addListener('authentication_error', cantStream);
    // A track Spotify won't play: its YouTube match plays instead
    player.addListener('playback_error', () => {
        if (current()) spotifyCouldNotPlay(spotifyPlayerProxy._track);
    });
    // The browser held the sound back: say so, as for YouTube
    player.addListener('autoplay_failed', () => {
        if (current() && ytPlayer === spotifyPlayerProxy) showPlayBlockedHint();
    });

    player.addListener('player_state_changed', state => {
        if (!state || !current()) return;
        spotifyPlayerProxy._currentTime = (state.position || 0) / 1000;
        spotifyPlayerProxy._duration = (state.duration || 0) / 1000;

        if (!state.paused) {
            spotifyPlayerProxy._state = 1;
            if (ytPlayer === spotifyPlayerProxy) onPlayerStateChange({ data: 1 });
        } else if (state.position === 0 && state.track_window?.current_track === null) {
            spotifyPlayerProxy._state = 0;
            if (ytPlayer === spotifyPlayerProxy) onPlayerStateChange({ data: 0 });
        } else {
            spotifyPlayerProxy._state = 2;
            if (ytPlayer === spotifyPlayerProxy) onPlayerStateChange({ data: 2 });
        }
    });

    const proxy = {
        _player: player,
        _state: -1,
        _currentTime: 0,
        _duration: 0,
        // The track last sent to Spotify (playback_error names none)
        _track: '',
        _poll: 0,
        loadVideoById: async function(spotifyId) {
            // A new track: until the SDK reports it, nothing of the old one's
            // time counts (Back's 3 s rule reads it), as the MP3 engine's new
            // src resets its own. Not playing yet, so the poll below waits too:
            // meanwhile it would read the old track, still playing.
            this._currentTime = 0;
            this._state = 3;
            this._track = spotifyId;
            const uri = spotifyId.startsWith('spotify:') ? spotifyId : 'spotify:track:' + spotifyId;
            const t = await getSpotifyToken();
            let started = false;
            // Right after ready, Spotify may not know the device yet (404):
            // one more try a moment later, if this track is still the one asked for
            for (let tries = 0; tries < 2 && t && spotifyDeviceId && this._track === spotifyId; tries++) {
                if (tries) await new Promise(r => setTimeout(r, 1000));
                if (!spotifyDeviceId || this._track !== spotifyId) break;
                let status = 0;
                try {
                    const r = await fetch('https://api.spotify.com/v1/me/player/play?device_id=' + spotifyDeviceId, {
                        method: 'PUT',
                        headers: { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ uris: [uri] })
                    });
                    status = r.status;
                    started = r.ok;
                } catch (e) { /* offline: as refused */ }
                if (started || status !== 404) break;
            }
            // Refused (or no token, no device), unless another track was asked for since
            if (!started && this._track === spotifyId) spotifyCouldNotPlay(spotifyId);
        },
        cueVideoById: function() { this._state = 5; },
        playVideo: function() { this._player.resume(); },
        pauseVideo: function() { this._player.pause(); },
        seekTo: function(sec) { this._player.seek(sec * 1000); },
        setVolume: function(v) { this._player.setVolume(v / 100); },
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
        if (ytPlayer === proxy && proxy._state === 1) {
            player.getCurrentState().then(state => {
                if (state) {
                    proxy._currentTime = state.position / 1000;
                    proxy._duration = state.duration / 1000;
                }
            });
        }
    }, 200);
}

// Lets a player go: this page's (its device and poll with it), or one that
// isn't the page's any more
function dropSpotifyPlayer(player) {
    const proxy = spotifyPlayerProxy;
    if (player && (!proxy || proxy._player !== player)) {
        try { player.disconnect(); } catch (e) {}
        return;
    }
    spotifyDeviceId = null;
    spotifyPlayerProxy = null;
    if (proxy) {
        clearInterval(proxy._poll);
        try { proxy._player.disconnect(); } catch (e) {}
    }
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
            dropSpotifyPlayer();
            checkSpotifyStatus();
        });
}
