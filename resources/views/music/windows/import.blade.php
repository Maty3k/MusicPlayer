    <!-- Spotify Import Modal -->
    <div class="add-song-modal" id="spotifyImportModal" role="dialog" aria-modal="true" aria-labelledby="importModalTitle">
        <div class="add-song-modal-backdrop" onclick="hideSpotifyImportModal()"></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" onclick="hideSpotifyImportModal()" aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon">&#9834;</div>
                <h2 class="add-song-modal-title" id="importModalTitle">Import songs</h2>
            </div>

            <div class="import-tabs" id="importTabs">
                <button type="button" class="import-tab active" data-tab="paste" onclick="setImportTab('paste')">Paste a list</button>
                <button type="button" class="import-tab" data-tab="youtube" onclick="setImportTab('youtube')">YouTube link</button>
                @if ($spotifyOn)
                <button type="button" class="import-tab" data-tab="spotify" onclick="setImportTab('spotify')">Spotify link</button>
                @endif
            </div>

            <div class="import-pane" id="importPastePane">
                <div class="add-song-form-group">
                    <label for="pasteImportInput">One song per line &mdash; &ldquo;Artist &ndash; Title&rdquo;</label>
                    <textarea id="pasteImportInput" class="import-textarea" rows="6" placeholder="Laufey &ndash; From the Start&#10;Don Toliver &ndash; No Pole&#10;Clairo &ndash; Pretty Girl"></textarea>
                </div>
                <p class="settings-hint">Paste from anywhere &mdash; a whole playlist is fine. Each line is matched to a YouTube video you can review before adding; a long list takes a few minutes.</p>
                <div class="add-song-modal-buttons">
                    <button type="button" class="add-song-btn-save" onclick="resolvePasteList()">Find matches</button>
                </div>
            </div>

            <div class="import-pane" id="importYoutubePane" style="display:none">
                <div class="add-song-form-group">
                    <label for="youtubeImportUrl">YouTube playlist URL</label>
                    <div class="spotify-import-url-row">
                        <input type="text" id="youtubeImportUrl" placeholder="https://youtube.com/playlist?list=...">
                        <button type="button" class="add-song-btn-save" onclick="fetchYoutubePlaylist()">Fetch</button>
                    </div>
                </div>
                <p class="settings-hint">Paste a public YouTube playlist link &mdash; every track imports with no setup. Review the list before adding.</p>
            </div>

            <div class="import-pane" id="importSpotifyPane" style="display:none">
                @if ($spotifyOn)
                <div class="add-song-form-group">
                    <label for="spotifyImportUrl">Public playlist URL</label>
                    <div class="spotify-import-url-row">
                        <input type="text" id="spotifyImportUrl" placeholder="https://open.spotify.com/playlist/...">
                        <button type="button" class="add-song-btn-save" onclick="fetchSpotifyPlaylistUrl()">Fetch</button>
                    </div>
                </div>
                <p class="settings-hint" id="spotifyImportHint">Paste any public Spotify playlist link. With Spotify Premium connected, songs play through Spotify; otherwise each plays a matching YouTube video.</p>
                <details class="settings-password-details import-profile-details" id="spotifyProfileDetails">
                    <summary>Import everything from a profile</summary>
                    <div class="add-song-form-group">
                        <label for="spotifyProfileUrl">Public profile</label>
                        <div class="spotify-import-url-row">
                            <input type="text" id="spotifyProfileUrl" placeholder="https://open.spotify.com/user/...">
                            <button type="button" class="add-song-btn-save" id="spotifyProfileImportBtn" onclick="importSpotifyProfile()">Import all</button>
                        </div>
                        <p class="settings-hint">Every playlist that profile has made public, each as its own playlist here. No Spotify sign-in needed. Liked Songs and private playlists need Connect Spotify (Settings → Account) or "Continue with Spotify".</p>
                        <div class="settings-hint spotify-import-all-status" id="spotifyProfileImportStatus" style="display:none" aria-live="polite"></div>
                    </div>
                </details>
                <div id="spotifyUserPlaylists" class="add-song-form-group" style="display:none">
                    <label>Your playlists</label>
                    <div class="spotify-import-all">
                        <button type="button" class="add-song-btn-save" id="spotifyImportAllBtn" onclick="importEntireSpotifyLibrary()">Import everything</button>
                        <p class="settings-hint">Liked Songs plus every playlist, each as its own playlist here. Run it again any time to sync them with Spotify.</p>
                    </div>
                    <div class="settings-hint spotify-import-all-status" id="spotifyImportAllStatus" style="display:none" aria-live="polite"></div>
                    <div class="spotify-playlists-list" id="spotifyPlaylistsList"></div>
                </div>
                @endif
            </div>

            <div id="spotifyImportLoading" class="spotify-import-loading" style="display:none">
                <span class="spotify-spinner"></span> <span id="spotifyImportLoadingText">Loading tracks&hellip;</span>
            </div>

            <div id="spotifyImportPreview" class="spotify-import-preview" style="display:none">
                <div class="spotify-import-info" id="spotifyImportInfo"></div>
                <div class="spotify-import-tracks import-checklist" id="spotifyImportTracks"></div>
                {{-- Where the import lands: set up by setImportTarget() in playlist-import.js --}}
                <div class="import-target" role="radiogroup" aria-label="Save to">
                    <div class="import-target-label">Save to</div>
                    <div class="import-target-options">
                        <label class="import-target-option"><input type="radio" name="importTarget" value="new" onchange="updateImportTarget()"><span>New playlist</span></label>
                        <label class="import-target-option"><input type="radio" name="importTarget" value="current" onchange="updateImportTarget()"><span id="importTargetCurrent">Current playlist</span></label>
                    </div>
                    <div class="add-song-form-group import-target-name-group" id="importTargetNameGroup">
                        <input type="text" id="importTargetName" maxlength="90" placeholder="Playlist name" aria-label="New playlist name">
                    </div>
                </div>
                <div class="add-song-modal-buttons">
                    <button type="button" class="add-song-btn-cancel" onclick="resetImportPreview()">Back</button>
                    <button type="button" class="add-song-btn-save" id="importAddBtn" onclick="confirmImportSelection()">Add songs</button>
                </div>
            </div>
        </div>
    </div>
