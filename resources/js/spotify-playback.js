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
// YouTube match here, and the page says to connect again (so does a token
// the SDK turns away, authentication_error, when a Spotify track next
// starts). A refusal of one track, a playback_error while it loads, or a
// track that never loads moves that track to YouTube for the page. A 429
// (Spotify's limits) plays YouTube only until Spotify says to try again,
// or for the page once the app's quota is used up (said once). A player
// that goes away while it plays (Disconnect, an error, no Premium after
// all) hands its song to YouTube (spotifyEngineLost in script.js).
//
// What the SDK says decides what the page shows (spotifyStateChanged): a
// track shows playing once it has loaded; Spotify has no "ended", so a
// track that stops at 0 among the tracks played, or that Spotify follows
// with one of its own, has ended; news of another track, until this one
// has been seen, is the track from before. Spotify letting go of the track
// (another device took the account's playback) leaves Play to ask for it
// again where it was. A pause or a seek while a track starts waits for it.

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
// checked, or when you act (so are spotifyEngineLost, showBulkToast, the
// song asked for, lastRequestedSong, the song request count,
// songRequestSeq, and the time a cued song goes on from, songCuedAt). script.js reads its state
// (spotifyPlayerProxy, spotifyDeviceId, spotifyConnected, spotifySdkGaveUp,
// spotifyYoutubeOnce, spotifyTracksFailed, spotifyTrackOnYoutube) and calls
// its functions only in functions that run later too. It calls checkSpotifyStatus() when
// Settings opens, and from its DOMContentLoaded handler (after every file
// has run) when the page comes back from Spotify's sign-in
// (?spotify=connected or signed-in) or when the server doesn't yet know
// whose Spotify account a link is (spotifyLinkUnknown); the page's buttons call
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
// Spotify turned this page's token away (authentication_error): the page
// says to connect again when a Spotify track next starts, not before
let spotifyRefusedUntold = false;
// The server said the connection has ended (getSpotifyToken): said in its
// own words, as above
let spotifyEndedUntold = false;
// Spotify's limits (a 429): no play requests until Spotify says to try
// again, or for the rest of the page once the app's quota is used up
// (QUOTA_EXCEEDED). Meanwhile Spotify tracks play their YouTube match.
let spotifyBackoffUntil = 0;
let spotifyQuotaOut = false;
// How long a track Spotify took (its play request answered 204) has to
// start before it counts as one Spotify won't play
let spotifyStartWaitMs = 10000;
// Tracks Spotify plays as another copy of themselves (relinked) without
// saying so (no linked_from): its id → the URI it plays as
const spotifyRelinked = new Map();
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
    return spotifyPlayerWanted() && !spotifySdkGaveUp && !spotifyHeldBack();
}

// Spotify's limits hold play requests back now (see spotifyBackoffUntil)
function spotifyHeldBack() {
    return spotifyQuotaOut || Date.now() < spotifyBackoffUntil;
}

// A song that plays through Spotify's player now: a Spotify track (no file
// of its own) that Spotify hasn't refused here and that didn't just start
// on YouTube, with the player's device ready. A YouTube match stored on it
// doesn't stop it: that's how it plays where Spotify can't.
function songPlaysOnSpotify(song) {
    return !!(song && song.spotify_id && !song.mp3_url && song !== spotifyTrackOnYoutube
        && !spotifyTracksFailed.has(song.spotify_id) && spotifyPlayerProxy && spotifyDeviceId && !spotifyHeldBack());
}

// A song starts on the player its source picked (called as it loads)
function noteSpotifyTrackStart(song, source) {
    spotifyTrackOnYoutube = song && song.spotify_id && source !== song.spotify_id ? song : null;
    // Spotify turned this page's token away, or the connection has ended:
    // said now, as a Spotify track starts (from YouTube)
    if ((spotifyRefusedUntold || spotifyEndedUntold) && song && song.spotify_id && !song.mp3_url) spotifySayRefused();
}

// Spotify takes no play requests from this page: what to do about it
function spotifySayRefused() {
    const ended = spotifyEndedUntold;
    spotifyRefusedUntold = false;
    spotifyEndedUntold = false;
    if (typeof showBulkToast === 'function') {
        showBulkToast(ended
            ? 'Your Spotify connection has ended, so Spotify songs play from YouTube. Spotify ends it six months after you connect, or when its access is taken back: connect Spotify again in Settings → Account.'
            : 'Spotify wouldn’t play songs here, so they play from YouTube. To play them through Spotify, disconnect Spotify in Settings → Account and connect it again.');
    }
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

    // The player was last given a token (not '': the server had none)
    let gaveToken = false;
    const player = new Spotify.Player({
        name: 'Music Player',
        // The token just fetched answers the player's first ask; later ones
        // (as each expires) fetch a fresh one
        getOAuthToken: cb => {
            if (firstToken) { const t = firstToken; firstToken = null; gaveToken = true; cb(t); return; }
            getSpotifyToken().then(t => { gaveToken = !!t; cb(t || ''); });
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
        if (current()) spotifyPremium = false;
        dropSpotifyPlayer(player);
    });
    // It can't play in this browser (no EME)
    player.addListener('initialization_error', cantStream);
    // Spotify turned the token away (the SDK checks it before anything plays:
    // an account the app's owner hasn't added, say). Like a refused play
    // request: no Spotify from this page, and when a Spotify track next
    // starts, the page says to connect again. A token the server couldn't
    // give ('') is only a hiccup of its own.
    player.addListener('authentication_error', () => {
        if (current() && gaveToken) {
            spotifyRefused = true;
            spotifyRefusedUntold = true;
        }
        cantStream();
    });
    // A track Spotify won't play: its YouTube match plays instead. Only while
    // it starts, once its request was taken: the SDK says playback_error too
    // when a pause, a resume or a seek fails (one from before this track
    // may land while its request is on its way), and that isn't the
    // track's fault.
    player.addListener('playback_error', () => {
        const proxy = spotifyPlayerProxy;
        if (current() && proxy._starting && !proxy._heldBack && !proxy._loading && proxy._track) spotifyCouldNotPlay(proxy._track, proxy);
    });
    // The browser held the sound back: say so, as for YouTube. The track
    // itself is fine.
    player.addListener('autoplay_failed', () => {
        if (!current()) return;
        const proxy = spotifyPlayerProxy;
        // The track is fine: the start wait and a playback_error no longer
        // count against it. A seek asked for while it started still goes
        // there as it loads (v1.10 says autoplay_failed before that).
        proxy._heldBack = true;
        spotifyShowHeldBack(proxy);
        if (ytPlayer === proxy) showPlayBlockedHint();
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
        // Its play request is on its way; it hasn't loaded yet (until then
        // playback_error counts, and a pause or a seek waits for it: _hold,
        // _holdSeek); Spotify let go of it (another device took the
        // account's playback, or this one went offline), so Play has to ask
        // for it again rather than resume
        _loading: false,
        _starting: false,
        _heldBack: false,
        _hold: false,
        _holdSeek: null,
        _lost: false,
        // What Spotify last said it plays here, and what that was as this
        // load began; the tracks this page asked Spotify for; the title of
        // the song asked for. Together they tell another copy of the track
        // (relinked) from the track before or Spotify's own pick.
        _lastUri: '',
        _prevUri: '',
        _asked: new Set(),
        _title: '',
        // Spotify's repeat was turned off for this load (spotifyRepeatOff)
        _repeatOff: false,
        _poll: 0,
        loadVideoById: async function(spotifyId, startSeconds) {
            // The track Spotify plays here, asked for again (Jump back in, a
            // search hit, its row): it starts over on the play Spotify holds.
            // A new request would leave that play's news to pass for the new
            // one's. Not once Spotify went on to a track of its own (asked
            // elsewhere): that one isn't the track.
            if (spotifyId === this._track && this._uri && this._lastUri === this._uri && !this._lost && !this._loading
                && (this._state === 1 || this._state === 2) && ytPlayer === this) {
                this._seq = songRequestSeq;
                this.seekTo(startSeconds > 0 ? startSeconds : 0);
                if (this._state === 2) this.playVideo();
                return;
            }
            const loads = ++this._loads;
            this._seq = songRequestSeq;
            this._track = spotifyId;
            this._uri = '';
            const asked = typeof lastRequestedSong !== 'undefined' && lastRequestedSong
                && lastRequestedSong.spotify_id === spotifyId ? lastRequestedSong : null;
            this._title = asked ? String(asked.title || '') : '';
            this._prevUri = this._lastUri;
            // A new track: until the SDK reports it, nothing of the old one's
            // time counts (Back's 3 s rule reads it), as the MP3 engine's new
            // src resets its own; the old one's news meanwhile doesn't count
            this._currentTime = startSeconds > 0 ? startSeconds : 0;
            this._duration = 0;
            this._state = 3;
            this._loading = true;
            this._starting = true;
            this._heldBack = false;
            this._hold = false;
            this._holdSeek = null;
            this._lost = false;
            this._repeatOff = false;
            // Still this load, on the page's player, and still wanted there
            const wanted = () => this._loads === loads && this._track === spotifyId
                && spotifyPlayerProxy === this && ytPlayer === this;
            const uri = spotifyId.startsWith('spotify:') ? spotifyId : 'spotify:track:' + spotifyId;
            this._asked.add(uri);
            // The page shows it starting, as it does a YouTube video buffering
            if (ytPlayer === this) onPlayerStateChange({ data: 3 });
            // No answer at all for a while (a stalled connection: neither the
            // token nor Spotify answers): from YouTube this time, as no
            // answer. The load is given up first, so a late answer, the 404's
            // second try or a late token's request starts nothing on Spotify.
            setTimeout(() => {
                if (this._loading && wanted() && current()) {
                    this._loads++;
                    this._loading = false;
                    this._starting = false;
                    spotifyCouldNotPlay(spotifyId, this, false);
                }
            }, spotifyStartWaitMs);
            const t = await getSpotifyToken();
            let started = false;
            let status = 0;
            let reason = '';
            let retryAfter = 0;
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
                    if (!started) {
                        retryAfter = Number(r.headers.get('Retry-After')) || 0;
                        reason = await r.json().then(d => (d && d.error && d.error.reason) || '', () => '');
                    }
                } catch (e) { /* offline: as no answer */ }
                if (started || status !== 404) break;
            }
            // This load is over. Another song or player was asked for
            // meanwhile, or this player was let go: whatever did that moved
            // the song on.
            if (this._loads === loads) this._loading = false;
            if (!wanted()) return;
            if (started) {
                // The SDK's news from while the request was on its way didn't
                // count: catch up with where it is now (news of the track
                // from before is passed over: spotifyStateChanged). Not the
                // end of a play from before: a track asked for again (repeat
                // one) may be answered before Spotify starts it anew.
                spotifyQuietly(() => player.getCurrentState().then(s => {
                    if (s && wanted() && current() && !spotifyStateIsEnd(s)) spotifyStateChanged(this, s);
                }).finally(() => {
                    // The browser held the sound back while the request was
                    // on its way (autoplay_failed came first)
                    if (wanted() && current()) spotifyShowHeldBack(this);
                }));
                // A track that never loads (Spotify skipped it, or it is stuck)
                // is one Spotify won't play, as one it said it couldn't (not
                // one the browser held back)
                setTimeout(() => {
                    if (this._loads === loads && this._starting && !this._heldBack && wanted() && current()) spotifyCouldNotPlay(spotifyId, this);
                }, spotifyStartWaitMs);
                return;
            }
            if (reason === 'QUOTA_EXCEEDED') {
                // The app's quota is used up: no more play requests from this
                // page (Spotify asks apps not to retry), and the page says so
                // once. This song plays from YouTube; the track isn't at fault.
                if (!spotifyQuotaOut && typeof showBulkToast === 'function') {
                    showBulkToast('Spotify’s limit for this app is used up for now, so Spotify songs play from YouTube on this page.');
                }
                spotifyQuotaOut = true;
                spotifyCouldNotPlay(spotifyId, this, false);
            } else if (status === 429 || reason === 'RATE_LIMITED') {
                // Too many requests: none until Spotify says (Retry-After,
                // when the browser may read it), else for half a minute.
                // This song plays from YouTube meanwhile.
                spotifyBackoffUntil = Date.now() + (retryAfter > 0 ? Math.min(retryAfter, 3600) : 30) * 1000;
                spotifyCouldNotPlay(spotifyId, this, false);
            } else if (status === 403 && reason === 'PREMIUM_REQUIRED') {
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
                spotifySayRefused();
            } else if (!status || status >= 500 || status === 404) {
                // No answer (no token, or offline), Spotify failing, or the
                // device still unknown to it after the retry: from YouTube
                // this time, and Spotify is asked again next time
                spotifyCouldNotPlay(spotifyId, this, false);
            } else {
                // This track only
                spotifyCouldNotPlay(spotifyId, this);
            }
        },
        // Cued: whatever played on Spotify stops (the page shows another song now)
        cueVideoById: function() {
            // Another track: the length of the one before isn't its (none
            // until Spotify plays it). The track let go of here keeps its own.
            const same = !!this._track && typeof lastRequestedSong !== 'undefined' && !!lastRequestedSong
                && lastRequestedSong.spotify_id === this._track;
            this.stopVideo();
            if (!same) this._duration = 0;
            this._seq = songRequestSeq;
            this._state = 5;
        },
        // The song moved to another player, or was cued: Spotify stops
        stopVideo: function() {
            const was = this._state;
            const lost = this._lost;
            this._loads++;
            this._track = '';
            this._uri = '';
            this._loading = false;
            this._starting = false;
            this._heldBack = false;
            this._hold = false;
            this._holdSeek = null;
            this._lost = false;
            this._currentTime = 0;
            this._state = -1;
            // (Spotify let go of it: nothing here to stop)
            if (!lost && (was === 1 || was === 3 || was === 0)) spotifyQuietly(() => player.pause());
        },
        playVideo: function() {
            // Still starting: a pause held meanwhile is let go (it plays as
            // it starts)
            if (this._state === 3) {
                if (this._hold) {
                    this._hold = false;
                    if (ytPlayer === this) onPlayerStateChange({ data: 3 });
                }
                return;
            }
            // Spotify let go of it, or it ended (Spotify may have gone on to
            // a track of its own): ask for it again, where it was (0 once it
            // ended, unless sought since)
            if ((this._lost || this._state === 0) && this._track) { this.loadVideoById(this._track, this._currentTime); return; }
            // Spotify went on to a track of its own while this one was
            // paused (asked from Spotify's app): resuming would play that
            // one, so ask for this one again, where it was
            if (this._uri && this._lastUri !== this._uri && this._track) { this.loadVideoById(this._track, this._currentTime); return; }
            // Held back by the browser before any news of the track: it is
            // let through now, so it shows starting again and the start wait
            // counts (a copy this page can't tell is the track goes to
            // YouTube, as it does when the browser lets the sound through)
            if (this._heldBack && this._starting && !this._uri && this._track) {
                this._heldBack = false;
                this._state = 3;
                if (ytPlayer === this) onPlayerStateChange({ data: 3 });
                const loads = this._loads;
                const id = this._track;
                setTimeout(() => {
                    if (this._loads === loads && this._starting && !this._heldBack && ytPlayer === this && current()) spotifyCouldNotPlay(id, this);
                }, spotifyStartWaitMs);
            }
            // Holding no track of the page's (only a cue, or let go of):
            // what Spotify holds isn't the song, so nothing resumes
            if (!this._track) return;
            spotifyQuietly(() => player.resume());
        },
        pauseVideo: function() {
            // Still starting: held until it starts (Spotify's player may hold
            // nothing to pause yet, or still the track before); the page
            // shows it paused now
            if (this._state === 3) {
                if (!this._hold) {
                    this._hold = true;
                    if (ytPlayer === this) onPlayerStateChange({ data: 2 });
                }
                return;
            }
            // Spotify let go of it: nothing to pause
            if (this._lost) return;
            spotifyQuietly(() => player.pause());
        },
        seekTo: function(sec) {
            this._currentTime = sec;
            // Cued: Play goes on from here (songCuedAt), as this player can't
            // cue at a time. A time kept since Spotify gave up on it moves;
            // a song only cued gets one, if no ask came since the cue
            if (this._state === 5 && typeof songCuedAt !== 'undefined') {
                if (songCuedAt) songCuedAt.at = sec;
                else if (this._seq === songRequestSeq && lastRequestedSong && lastRequestedSong.title) songCuedAt = { song: lastRequestedSong, at: sec };
            }
            // Still starting: it goes there once it starts. Let go of, or
            // ended: Play asks for it there (playVideo).
            if (this._state === 3) { this._holdSeek = sec; return; }
            if (this._lost || this._state === 0) return;
            // Sent now: a seek held while it started is spent (a load the
            // browser held back shows paused before it starts)
            this._holdSeek = null;
            spotifyQuietly(() => player.seek(sec * 1000));
        },
        setVolume: function(v) { spotifyQuietly(() => player.setVolume(v / 100)); },
        getVolume: function() { return typeof currentVolume !== 'undefined' ? currentVolume : 100; },
        // A pause held while it starts shows as paused
        getPlayerState: function() { return this._state === 3 && this._hold ? 2 : this._state; },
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
                if (state && proxy._state === 1 && !proxy._loading && spotifyIsProxyTrack(proxy, state)) {
                    proxy._currentTime = state.position / 1000;
                    proxy._duration = state.duration / 1000;
                }
            }));
        }
    }, 200);
}

// The SDK's state shows a track that played to its end: stopped at 0, and
// listed among the tracks played (a new play of it lists none before it)
function spotifyStateIsEnd(state) {
    const tw = state.track_window || {};
    const cur = tw.current_track;
    return !!state.paused && !state.position && !!cur && !!cur.uri
        && (tw.previous_tracks || []).some(t => t && t.uri === cur.uri);
}

// The SDK's state is about the track the proxy wants: by its id (or the
// copy Spotify says it swapped in), or as the URI it was seen playing as
function spotifyIsProxyTrack(proxy, state) {
    const cur = state && state.track_window && state.track_window.current_track;
    if (!proxy._track || !cur) return false;
    return spotifyStateIsTrack(state, proxy._track)
        || (!!cur.uri && (cur.uri === proxy._uri || cur.uri === spotifyRelinked.get(proxy._track)));
}

// A song's title as two copies of it share it: lowercase, without accents,
// what's in brackets or after " - " (a "Remastered", a "feat.")
function spotifyTitleKey(title) {
    return String(title || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+-\s+.*$/, '')
        .replace(/[^\p{L}\p{N}]+/gu, '');
}

// Spotify's repeat (left on in a Spotify app) would play the page's track
// over and over, so the page never moves on: turned off on this device
function spotifyRepeatOff() {
    const device = spotifyDeviceId;
    if (!device || spotifyHeldBack()) return;
    spotifyQuietly(() => getSpotifyToken().then(t => t && fetch('https://api.spotify.com/v1/me/player/repeat?state=off&device_id=' + encodeURIComponent(device), {
        method: 'PUT',
        headers: { 'Authorization': 'Bearer ' + t }
    })));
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
    const tw = state.track_window || {};
    const cur = tw.current_track || null;
    if (cur && cur.uri) proxy._lastUri = cur.uri;
    // Nothing is wanted on Spotify (the song was cued, or moved to another
    // player): a track that starts anyway (a request already on its way) stops
    if (!proxy._track) {
        if (!state.paused) spotifyQuietly(() => proxy._player.pause());
        return;
    }
    // The track from before, while this one's request is on its way
    if (proxy._loading) return;
    // Its song goes to YouTube for this play (Spotify gave up on it), its
    // match still being looked up: a start on Spotify anyway (a late
    // answer) stops, and says nothing here
    if (spotifyTrackOnYoutube && spotifyTrackOnYoutube.spotify_id === proxy._track) {
        if (!state.paused) spotifyQuietly(() => proxy._player.pause());
        return;
    }

    let ours = spotifyIsProxyTrack(proxy, state);
    // Another copy of the track (relinked: another id) that Spotify doesn't
    // say it swapped in (no linked_from): the first track to play since the
    // request was taken, under the title asked for, that isn't the track
    // from before nor another this page asked for
    if (!ours && cur && cur.uri && !proxy._uri && !state.paused && !state.loading
        && cur.uri !== proxy._prevUri && !proxy._asked.has(cur.uri)
        && spotifyTitleKey(cur.name) !== '' && spotifyTitleKey(cur.name) === spotifyTitleKey(proxy._title)) {
        ours = true;
        spotifyRelinked.set(proxy._track, cur.uri);
    }
    if (ours) {
        if (!proxy._uri) proxy._uri = cur.uri || '';
        proxy._lost = false;
        if (state.repeat_mode && !proxy._repeatOff) {
            proxy._repeatOff = true;
            spotifyRepeatOff();
        }
    }
    // Another track, before this one has been seen: the track from before
    // (Spotify's news of it, or a catch-up read before Spotify switched).
    // Nothing about this one.
    if (!ours && !proxy._uri) return;
    // Another track plays here than the one this page asked for, once that
    // had played: Spotify went on by itself after it ended (its autoplay), or
    // was told to elsewhere. This page's song ended; the other one stops
    // unless the page starts its next song on Spotify meanwhile.
    if (cur && proxy._uri && cur.uri && cur.uri !== proxy._uri && !ours) {
        if (proxy._state === 1) {
            proxy._state = 0;
            proxy._currentTime = 0;
            const loads = proxy._loads;
            setTimeout(() => { if (proxy._loads === loads) spotifyQuietly(() => proxy._player.pause()); }, 3000);
            if (active) onPlayerStateChange({ data: 0 });
        } else if (!state.paused) {
            spotifyQuietly(() => proxy._player.pause());
        }
        return;
    }
    // It loaded (its first news with it loaded, playing or held back by the
    // browser): not a track Spotify won't play. A pause or a seek asked for
    // while it started is done now.
    const first = ours && !state.loading && proxy._starting;
    if (ours && !state.loading) proxy._starting = false;
    proxy._currentTime = (state.position || 0) / 1000;
    proxy._duration = (state.duration || 0) / 1000;
    if (first && proxy._holdSeek !== null) {
        const at = proxy._holdSeek;
        proxy._holdSeek = null;
        proxy._currentTime = at;
        spotifyQuietly(() => proxy._player.seek(at * 1000));
    }
    if (first && proxy._hold) {
        proxy._hold = false;
        if (!state.paused) spotifyQuietly(() => proxy._player.pause());
        // The page shows it paused already (pauseVideo said so)
        proxy._state = 2;
        return;
    }
    // Still loading: the page goes on showing it starting
    if (ours && state.loading && proxy._state === 3) return;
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

// The browser held the sound back before any news of this load (a copy
// Spotify swapped in without saying so counts only once it plays): it shows
// paused, so Play resumes it. Not a load given up (its song gone to
// YouTube, whatever gave it up): a late start held back there says nothing
// of the song, and a pause held meanwhile still holds.
function spotifyShowHeldBack(proxy) {
    if (!proxy._heldBack || !proxy._starting || proxy._state !== 3 || !proxy._track || proxy._uri || proxy._loading) return;
    if (spotifyTrackOnYoutube && spotifyTrackOnYoutube.spotify_id === proxy._track) return;
    proxy._hold = false;
    proxy._state = 2;
    if (ytPlayer === proxy) onPlayerStateChange({ data: 2 });
}

// Spotify let go of the page's track by itself (not_ready, or another device
// took over) while it played, was paused or was starting: it shows paused,
// and Play asks for it again (playVideo), as Spotify's player holds nothing
// to resume. Not one Spotify won't play, either. A request still on its way
// takes the playback back.
function spotifyTrackStopped(proxy) {
    if (!proxy || !proxy._track || proxy._loading) return;
    // On its way to YouTube (no answer by the start wait): it waits for its
    // match there, so a takeover or the device going away meanwhile changes
    // nothing, and a pause held for it still holds
    if (spotifyTrackOnYoutube && spotifyTrackOnYoutube.spotify_id === proxy._track) return;
    const was = proxy._state;
    if (was !== 1 && was !== 2 && was !== 3) return;
    const shown = was === 2 || (was === 3 && proxy._hold);
    proxy._lost = true;
    proxy._starting = false;
    proxy._hold = false;
    proxy._holdSeek = null;
    proxy._state = 2;
    if (!shown && ytPlayer === proxy) onPlayerStateChange({ data: 2 });
}

// Lets a player go: this page's (its device and poll with it), or one that
// isn't the page's any more. The page's, while it was the player its song
// was on: that song goes on from YouTube (spotifyEngineLost), as the page
// showed it (a pause held while it started counts as paused).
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
    const state = proxy.getPlayerState();
    const track = proxy._track;
    // A request still on its way gives up
    proxy._loads++;
    proxy._track = '';
    spotifyQuietly(() => proxy._player.disconnect());
    if (ytPlayer === proxy) spotifyEngineLost(proxy, state, track);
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
        // The connection has ended (Spotify won't refresh its token, and the
        // server dropped it): said when a Spotify track next starts
        if (d.ended) {
            spotifyRefused = true;
            spotifyEndedUntold = true;
        }
        return d.access_token || null;
    } catch(e) { return null; }
}

// Settings → Spotify: the account as Spotify sees it now. It can tell the
// page that Spotify is linked (connected in another tab since, or a
// connection whose Spotify account the server didn't know, which it learns
// now: the page asks as it loads, spotifyLinkUnknown) and, where Spotify
// still says so, that it is Premium; it never takes either back
// (Disconnect does). A connection Spotify answers for is a link once it
// says whose account it is (User::hasLinkedSpotify).
async function checkSpotifyStatus() {
    // No Spotify on this server: no card, nothing to ask
    if (typeof spotifyOn !== 'undefined' && !spotifyOn) return;
    const round = spotifyStatusRound;
    try {
        const resp = await fetch('/spotify?action=status');
        const data = await resp.json();
        // Disconnect came after this was asked
        if (round !== spotifyStatusRound) return;

        if (data.configured && data.connected && data.linked === true) {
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
        // What the server adds: connected, why the account's name and
        // picture aren't shown (Spotify's limit for this app used up, or
        // Spotify busy) and when to try again; not connected, that the
        // connection has ended. Nothing once there's nothing to add.
        const note = document.getElementById('spotifyStatusNote');
        if (note) {
            const said = data.configured && data.note ? data.note : '';
            note.textContent = said;
            note.hidden = !said;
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
            spotifyRefusedUntold = false;
            // Its song, if it played on Spotify, goes on from YouTube
            dropSpotifyPlayer();
            checkSpotifyStatus();
        });
}
