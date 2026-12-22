// ============================================================
// SPOTIFY PLAYBACK — Premium streaming through Spotify's Web Playback
// SDK, and the Settings → Spotify connection (status, connect,
// disconnect). spotifyPlayerProxy stands in for the YouTube player
// (ytPlayer) while a Spotify-only song plays, like mp3PlayerProxy does
// for MP3s.
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like
// gif-maker.js and song-scanner.js. The app's script comes before the
// SDK's own <script> (sdk.scdn.co/spotify-player.js, async), which calls
// window.onSpotifyWebPlaybackSDKReady once it loads. As it loads, this
// file only sets its state and that hook; the script.js things it uses
// (ytPlayer, onPlayerStateChange, currentVolume, escapeHtml, safeUrl) are
// reached only later: once the SDK is ready, when the connection is
// checked, or when you act. script.js reads its state (spotifyPlayerProxy,
// spotifyDeviceId, spotifyConnected, spotifyPremium) only in functions that
// run later too. It calls checkSpotifyStatus() when Settings opens, and
// from its DOMContentLoaded handler (after every file has run) when the
// page comes back from Spotify's sign-in (?spotify=connected or
// signed-in); the page's buttons call connectSpotify() and
// disconnectSpotify(). All from the one script, so they always come from
// the same build.
// ============================================================

let spotifyPlayerProxy = null;
let spotifyDeviceId = null;
let spotifyConnected = false;
let spotifyPremium = false;

// Called by the Spotify SDK script when it loads
window.onSpotifyWebPlaybackSDKReady = function() {
    // Only init if user is connected and premium
    if (spotifyConnected && spotifyPremium) {
        initSpotifyPlayer();
    }
};

async function initSpotifyPlayer() {
    const tokenResp = await fetch('/spotify?action=token');
    const tokenData = await tokenResp.json();
    if (!tokenData.access_token) return;

    const player = new Spotify.Player({
        name: 'Music Player',
        getOAuthToken: cb => {
            fetch('/spotify?action=token')
                .then(r => r.json())
                .then(d => cb(d.access_token))
                .catch(() => cb(''));
        },
        volume: (typeof currentVolume !== 'undefined' ? currentVolume : 100) / 100
    });

    player.addListener('ready', ({ device_id }) => {
        spotifyDeviceId = device_id;
    });

    player.addListener('not_ready', () => {
        spotifyDeviceId = null;
    });

    player.addListener('player_state_changed', state => {
        if (!state || !spotifyPlayerProxy) return;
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

    player.connect();

    spotifyPlayerProxy = {
        _player: player,
        _state: -1,
        _currentTime: 0,
        _duration: 0,
        loadVideoById: async function(spotifyId) {
            // A new track: until the SDK reports it, nothing of the old one's
            // time counts (Back's 3 s rule reads it), as the MP3 engine's new
            // src resets its own. Not playing yet, so the poll below waits too:
            // meanwhile it would read the old track, still playing.
            this._currentTime = 0;
            this._state = 3;
            const uri = spotifyId.startsWith('spotify:') ? spotifyId : 'spotify:track:' + spotifyId;
            const t = await getSpotifyToken();
            if (!t || !spotifyDeviceId) return;
            fetch('https://api.spotify.com/v1/me/player/play?device_id=' + spotifyDeviceId, {
                method: 'PUT',
                headers: { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' },
                body: JSON.stringify({ uris: [uri] })
            });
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

    // Start progress polling for Spotify (since it doesn't push time updates as frequently)
    setInterval(() => {
        if (ytPlayer === spotifyPlayerProxy && spotifyPlayerProxy._state === 1) {
            player.getCurrentState().then(state => {
                if (state) {
                    spotifyPlayerProxy._currentTime = state.position / 1000;
                    spotifyPlayerProxy._duration = state.duration / 1000;
                }
            });
        }
    }, 200);
}

async function getSpotifyToken() {
    try {
        const r = await fetch('/spotify?action=token');
        const d = await r.json();
        return d.access_token || null;
    } catch(e) { return null; }
}

// Check Spotify connection status on settings open
async function checkSpotifyStatus() {
    try {
        const resp = await fetch('/spotify?action=status');
        const data = await resp.json();

        const notConfigured = document.getElementById('spotifyNotConfigured');
        const notConnected = document.getElementById('spotifyNotConnected');
        const connected = document.getElementById('spotifyConnected');
        if (!notConfigured || !notConnected || !connected) return;

        if (!data.configured) {
            notConfigured.style.display = '';
            notConnected.style.display = 'none';
            connected.style.display = 'none';
        } else if (data.connected) {
            spotifyConnected = true;
            spotifyPremium = data.user?.premium || false;
            notConfigured.style.display = 'none';
            notConnected.style.display = 'none';
            connected.style.display = '';

            const info = document.getElementById('spotifyUserInfo');
            const avatarUrl = safeUrl(data.user?.image);
            const avatar = avatarUrl ? `<img class="spotify-user-avatar" src="${escapeHtml(avatarUrl)}" alt="">` : '<div class="spotify-user-avatar"></div>';
            const badge = spotifyPremium ? '<span class="spotify-user-badge">PREMIUM</span>' : '';
            info.innerHTML = `${avatar}<span class="spotify-user-name">${escapeHtml(data.user?.name || 'Connected')}</span>${badge}`;

            // Init Web Playback SDK if premium and SDK loaded
            if (spotifyPremium && window.Spotify && !spotifyPlayerProxy) {
                initSpotifyPlayer();
            }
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
            spotifyConnected = false;
            spotifyPremium = false;
            spotifyDeviceId = null;
            if (spotifyPlayerProxy?._player) {
                try { spotifyPlayerProxy._player.disconnect(); } catch(e) {}
            }
            spotifyPlayerProxy = null;
            checkSpotifyStatus();
        });
}
