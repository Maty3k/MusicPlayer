    <!-- Settings Modal (playback source + Spotify) -->
    <div class="add-song-modal" id="settingsModal" role="dialog" aria-modal="true" aria-labelledby="settingsModalTitle">
        <div class="add-song-modal-backdrop" onclick="hideSettingsModal()"></div>
        <div class="add-song-modal-panel settings-modal-panel">
            <button type="button" class="add-song-modal-close" onclick="hideSettingsModal()" aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V15z"/></svg></div>
                <h2 class="add-song-modal-title" id="settingsModalTitle">Settings</h2>
            </div>

            <div class="settings-tabs{{ $cloudOn ? ' with-source' : '' }}" id="settingsTabs">
                <button type="button" class="settings-tab active" data-tab="playback" onclick="setSettingsTab('playback')">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>Playback
                </button>
                <button type="button" class="settings-tab" data-tab="appearance" onclick="setSettingsTab('appearance')">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg>Appearance
                </button>
                @if ($cloudOn)
                <button type="button" class="settings-tab" data-tab="source" onclick="setSettingsTab('source')">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/></svg>Source
                </button>
                @endif
                <button type="button" class="settings-tab" data-tab="account" onclick="setSettingsTab('account')">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>Account
                </button>
            </div>

            <div class="settings-panel active" data-panel="playback">
            <div class="settings-panel-scroll">
            <div class="add-song-form-group">
                <label>Crossfade</label>
                <div class="settings-source-options" id="crossfadeOptions">
                    <button type="button" class="settings-source-btn active" data-xf="0" onclick="setCrossfade(0)">Off</button>
                    <button type="button" class="settings-source-btn" data-xf="3" onclick="setCrossfade(3)">3s</button>
                    <button type="button" class="settings-source-btn" data-xf="6" onclick="setCrossfade(6)">6s</button>
                    <button type="button" class="settings-source-btn" data-xf="12" onclick="setCrossfade(12)">12s</button>
                </div>
                <p class="settings-hint">Fades each song out and the next one in, so tracks blend instead of cutting.</p>
            </div>

            <div class="add-song-form-group">
                <label>Playback</label>
                <label class="settings-toggle-row">
                    <span>Live lyrics</span>
                    <input type="checkbox" id="settingsLyricsToggle" onchange="setLyricsEnabledFromSettings(this.checked)">
                    <span class="settings-switch"></span>
                </label>
                <label class="settings-toggle-row">
                    <span>Vinyl crackle between songs</span>
                    <input type="checkbox" id="settingsCrackleToggle" onchange="setCrackleEnabledFromSettings(this.checked)">
                    <span class="settings-switch"></span>
                </label>
            </div>

            <div class="add-song-form-group">
                <label>Sleep timer</label>
                <div class="settings-source-options sleep-options" id="sleepOptions">
                    <button type="button" class="settings-source-btn" onclick="setSleepTimer(15)">15m</button>
                    <button type="button" class="settings-source-btn" onclick="setSleepTimer(30)">30m</button>
                    <button type="button" class="settings-source-btn" onclick="setSleepTimer(45)">45m</button>
                    <button type="button" class="settings-source-btn" onclick="setSleepTimer(60)">60m</button>
                    <button type="button" class="settings-source-btn" onclick="setSleepTimer('end')">End of track</button>
                    <button type="button" class="settings-source-btn sleep-off" onclick="setSleepTimer(0)">Off</button>
                </div>
                <p class="settings-hint" id="sleepStatusHint">Fades the volume out and pauses when the timer ends.</p>
            </div>

            <details class="settings-password-details settings-advanced" id="settingsAdvancedDetails">
                <summary>Advanced</summary>
                <div class="add-song-form-group">
                    <label>Add-song source</label>
                    <div class="settings-source-options" id="settingsSourceOptions">
                        <button type="button" class="settings-source-btn active" data-source="youtube" onclick="setMusicSource('youtube')">YouTube</button>
                        <button type="button" class="settings-source-btn" data-source="mp3" onclick="setMusicSource('mp3')">MP3 URL</button>
                        <button type="button" class="settings-source-btn" data-source="spotify" onclick="setMusicSource('spotify')">Spotify</button>
                    </div>
                    <p class="settings-hint">What Add song asks for first. YouTube and Spotify links work whichever is picked; MP3 URL also lets you upload a file.</p>
                </div>
            </details>
            </div>
            </div>

            <div class="settings-panel" data-panel="appearance">
            <div class="settings-panel-scroll">
            <div class="add-song-form-group">
                <label>Room theme</label>
                <div class="theme-swatch-row" id="themeSwatchRow">
                    <button type="button" class="theme-swatch-btn" data-theme="blue-hour" onclick="setRoomTheme('blue-hour')" title="Deep teal walls and brass lamplight — the default">
                        <span class="theme-swatch" style="--sw-wall:#1c353b;--sw-accent:#f2b45c"></span>Blue Hour
                    </button>
                    <button type="button" class="theme-swatch-btn" data-theme="golden-hour" onclick="setRoomTheme('golden-hour')" title="Warm browns and brass — the original">
                        <span class="theme-swatch" style="--sw-wall:#2f2721;--sw-accent:#f2b45c"></span>Golden Hour
                    </button>
                    <button type="button" class="theme-swatch-btn" data-theme="after-hours" onclick="setRoomTheme('after-hours')" title="Ink-blue walls, moonlit steel accents">
                        <span class="theme-swatch" style="--sw-wall:#20242e;--sw-accent:#a8c0dc"></span>After Hours
                    </button>
                    <button type="button" class="theme-swatch-btn" data-theme="velvet" onclick="setRoomTheme('velvet')" title="Oxblood walls, rose-copper accents">
                        <span class="theme-swatch" style="--sw-wall:#2e1a1e;--sw-accent:#d89aa0"></span>Velvet
                    </button>
                    <button type="button" class="theme-swatch-btn" data-theme="greenroom" onclick="setRoomTheme('greenroom')" title="Deep moss walls, sage accents">
                        <span class="theme-swatch" style="--sw-wall:#232b21;--sw-accent:#b4c69a"></span>Greenroom
                    </button>
                </div>
            </div>

            <div class="add-song-form-group settings-sleeve-group">
                <label>Lyrics sleeve</label>
                <div class="settings-source-options" id="sleeveStyleOptions">
                    <button type="button" class="settings-source-btn active" data-sleeve="stand" onclick="setSleeveStyle('stand')">Standing</button>
                    <button type="button" class="settings-source-btn" data-sleeve="lean" onclick="setSleeveStyle('lean')">Leaning</button>
                </div>
                <p class="settings-hint">How the sleeve with the cover and lyrics sits next to the record player: upright on its own, or tipped against the deck like the original.</p>
            </div>
            </div>
            </div>

            {{-- Only where the Cloudflare source is set up, like the menu item, the You row and the tab --}}
            @if ($cloudOn)
            <div class="settings-panel" data-panel="source">
            <div class="settings-panel-scroll">
            <div class="add-song-form-group">
                <label>Where Search finds songs</label>
                <div class="settings-source-options" id="cloudSourceOptions">
                    <button type="button" class="settings-source-btn active" data-song-source="library" onclick="cloudMusic.setSource('library')">Your playlists</button>
                    <button type="button" class="settings-source-btn" data-song-source="cloud" onclick="cloudMusic.setSource('cloud')">Cloudflare</button>
                </div>
                <p class="settings-hint">Cloudflare plays your own MP3 and M4A files. They keep playing when the phone is locked or you switch apps. Your playlists work as before.</p>
            </div>

            <div class="add-song-form-group">
                <label>Cloudflare library</label>
                <div class="settings-status" id="cloudListStatus" role="status"></div>
                <div class="settings-source-options">
                    <button type="button" class="settings-source-btn" onclick="cloudMusic.reload()">Reload list</button>
                    <button type="button" class="settings-source-btn" onclick="document.getElementById('cloudUploadInput').click()">Upload files…</button>
                </div>
                <input type="file" id="cloudUploadInput" accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a" multiple hidden onchange="cloudMusic.upload(this)">
                <div class="settings-status" id="cloudUploadStatus" role="status" aria-live="polite"></div>
                <p class="settings-hint">Uploads go one after another. Files already in the bucket are skipped.</p>
            </div>

            <div class="add-song-form-group">
                <label>On this device</label>
                <div class="settings-status" id="cloudOfflineStatus" role="status" aria-live="polite"></div>
                <div class="settings-source-options">
                    <button type="button" class="settings-source-btn" id="cloudDownloadAllBtn" onclick="cloudMusic.downloadAll()">Download all</button>
                    <button type="button" class="settings-source-btn" id="cloudRemoveDownloadsBtn" onclick="cloudMusic.removeDownloads()">Remove downloads</button>
                </div>
                <p class="settings-hint">Downloaded songs play with no internet, also with the phone locked. Offline, Search lists them. To keep just one song, use the button next to it in Search. Logging out removes them from this device.</p>
                <p class="settings-hint" id="cloudIosNote" hidden>On iPhone, the browser removes downloads from sites you don't open for a week. The app on your Home Screen keeps them (add it in Safari: Share → Add to Home Screen).</p>
            </div>
            </div>
            </div>
            @endif

            <div class="settings-panel" data-panel="account">
            <div class="settings-panel-scroll">
            @if ($spotifyOn)
            <div class="add-song-form-group settings-spotify-group">
                <label>Spotify</label>
                <div id="spotifyNotConfigured" class="spotify-state" style="display:none">
                    <p class="settings-hint">Spotify isn't available right now.</p>
                </div>
                <div id="spotifyNotConnected" class="spotify-state" style="display:none">
                    <button type="button" class="spotify-connect-btn" onclick="connectSpotify()">
                        <span class="spotify-glyph">&#9835;</span> Connect Spotify
                    </button>
                </div>
                <div id="spotifyConnected" class="spotify-state" style="display:none">
                    <div class="spotify-user" id="spotifyUserInfo"></div>
                    <div class="spotify-connected-actions">
                        <button type="button" class="add-song-btn-save" onclick="showSpotifyImportModal()">Import playlist</button>
                        <button type="button" class="add-song-btn-cancel" onclick="disconnectSpotify()">Disconnect</button>
                    </div>
                </div>
                <p class="settings-hint" id="spotifyStatusNote" hidden></p>
            </div>
            @endif

            <div class="add-song-form-group settings-account-group">
                <label>Account</label>
                @if (auth()->user()->email)
                    <div class="settings-hint" id="settingsAccountEmail">{{ auth()->user()->email }}@if (auth()->user()->member_number) &middot; Member {{ auth()->user()->formattedMemberNumber() }}@endif</div>
                @elseif (auth()->user()->member_number !== null)
                    <div class="settings-hint" id="settingsAccountEmail">Member {{ auth()->user()->formattedMemberNumber() }} &middot; no email attached</div>
                @else
                    <div class="settings-hint" id="settingsAccountEmail">Signed in with Spotify</div>
                @endif

                <div class="settings-inline-form">
                    <input type="text" id="settingsNameInput" value="{{ auth()->user()->name }}" maxlength="100" placeholder="Display name" autocomplete="name">
                    <button type="button" class="add-song-btn-save" onclick="saveAccountName()">Save</button>
                </div>
                <div class="settings-status" id="settingsNameStatus"></div>

                @if (! auth()->user()->email && auth()->user()->member_number !== null)
                <details class="settings-password-details" id="settingsAttachEmailDetails">
                    <summary>Attach an email</summary>
                    <p class="settings-hint">Adds email login and password reset. Your member number and PIN keep working.</p>
                    <div class="add-song-form-group">
                        <input type="email" id="settingsAttachEmail" placeholder="you@example.com" autocomplete="email">
                    </div>
                    <div class="add-song-form-group">
                        <input type="password" id="settingsAttachEmailPin" placeholder="Current PIN or password" autocomplete="current-password">
                    </div>
                    <button type="button" class="add-song-btn-save" onclick="attachAccountEmail()">Attach email</button>
                    <div class="settings-status" id="settingsAttachEmailStatus"></div>
                </details>
                @endif

                @if ($acctHasLogin)
                <details class="settings-password-details" id="settingsPasswordDetails">
                    <summary>{{ auth()->user()->email ? 'Change password' : 'Change PIN to a password' }}</summary>
                    <div class="add-song-form-group">
                        <input type="password" id="settingsCurrentPassword" placeholder="{{ auth()->user()->email ? 'Current password' : 'Current PIN' }}" autocomplete="current-password">
                    </div>
                    <div class="add-song-form-group">
                        <input type="password" id="settingsNewPassword" placeholder="New password (at least 8 characters)" autocomplete="new-password">
                    </div>
                    <div class="add-song-form-group">
                        <input type="password" id="settingsNewPasswordConfirm" placeholder="Repeat new password" autocomplete="new-password">
                    </div>
                    <button type="button" class="add-song-btn-save" onclick="changeAccountPassword()">Update password</button>
                    <div class="settings-status" id="settingsPasswordStatus"></div>
                </details>
                @endif

                <form method="POST" action="{{ route('logout') }}" class="settings-logout-form">
                    @csrf
                    <button type="submit" class="add-song-btn-cancel">Log out</button>
                </form>
                {{-- Every layout reaches this (desktop, landscape, the app) --}}
                <p class="settings-hint" id="settingsVersion">Version {{ \App\Support\AppBuild::label() }}</p>
            </div>
            </div>
            </div>

            <div class="add-song-modal-buttons">
                <button type="button" class="add-song-btn-cancel" onclick="hideSettingsModal()">Close</button>
            </div>
        </div>
    </div>
