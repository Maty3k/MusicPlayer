    <!-- Playlist Edit Modal -->
    <div class="add-song-modal" id="playlistEditModal" role="dialog" aria-modal="true" aria-labelledby="playlistEditModalTitle">
        <div class="add-song-modal-backdrop" onclick="hidePlaylistEditModal()"></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" onclick="hidePlaylistEditModal()" aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon">&#127912;</div>
                <h2 class="add-song-modal-title" id="playlistEditModalTitle">Edit Playlist</h2>
            </div>
            <input type="hidden" id="playlistEditId" value="">
            {{-- The app (?app=1) keeps its first-run wizard here: name the
                 first playlist, then the first song (the web has #setupWizard) --}}
            <div class="wizard-step-chip" id="playlistWizardStep" style="display:none">Step 2 of 3 &middot; Your first playlist</div>
            <p class="playlist-wizard-hint" id="playlistWizardHint" style="display:none">
                Every collection starts with one playlist — name yours and pick
                a sleeve color. You can add more from the crate anytime.
            </p>
            <div class="add-song-form-group">
                <label for="playlistEditName">Playlist Name</label>
                <input type="text" id="playlistEditName" placeholder="Playlist name" maxlength="30">
            </div>
            <div class="add-song-form-group">
                <label>Color</label>
                <div class="color-swatch-grid" id="colorSwatchGrid">
                    <div class="color-swatch" data-color="#d4a574" style="background:#d4a574" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#e85d75" style="background:#e85d75" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#7eb8da" style="background:#7eb8da" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#9b7ed9" style="background:#9b7ed9" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#5cba5c" style="background:#5cba5c" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#e8a838" style="background:#e8a838" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#e86d5e" style="background:#e86d5e" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#d474b4" style="background:#d474b4" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#5bbfbf" style="background:#5bbfbf" onclick="selectPlaylistColor(this)"></div>
                    <div class="color-swatch" data-color="#8b9dc3" style="background:#8b9dc3" onclick="selectPlaylistColor(this)"></div>
                </div>
            </div>
            <div class="add-song-form-group" id="coverArtGroup">
                <label>Cover Art</label>
                <div class="cover-picker-grid" id="coverPickerGrid"></div>
            </div>
            <div class="add-song-form-group" id="shareGroup">
                <label>Share</label>
                <button type="button" class="share-create-btn" id="shareCreateBtn" onclick="sharePlaylist()">Create a share link</button>
                <div class="share-link-row" id="shareLinkRow" style="display:none">
                    <input type="text" id="shareLinkInput" readonly onclick="this.select()">
                    <button type="button" class="share-copy-btn" onclick="copyShareLink()">Copy</button>
                    <button type="button" class="share-stop-btn" onclick="stopSharing()" title="Stop sharing">Stop</button>
                </div>
                <p class="settings-hint">Anyone with the link can view this playlist and add a copy to their own library. Your uploaded files are never shared.</p>
            </div>
            <div class="add-song-modal-buttons">
                <button type="button" class="playlist-delete-btn" id="playlistDeleteBtn" onclick="deleteCurrentPlaylist()">Delete</button>
                <button type="button" class="add-song-btn-cancel" onclick="hidePlaylistEditModal()">Cancel</button>
                <button type="button" class="add-song-btn-save" id="playlistEditSaveBtn" onclick="savePlaylistEdit()">Save Changes</button>
            </div>
        </div>
    </div>
