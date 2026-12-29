    <!-- Add Song Modal -->
    <div class="add-song-modal m-menu-sheet" id="addSongModal" role="dialog" aria-modal="true" aria-labelledby="addSongModalTitle">
        <div class="add-song-modal-backdrop" onclick="hideAddSongModal()"></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" onclick="hideAddSongModal()" aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon">&#9834;</div>
                <h2 class="add-song-modal-title" id="addSongModalTitle">Add songs</h2>
            </div>
            {{-- Phone: where the songs go. Starts on the open playlist; the
                 picker (phone.js) can send them anywhere without opening it. --}}
            <div class="m-add-to m-only" id="mAddTo">
                <span class="m-add-to-label" id="mAddToLabel">To</span>
                <button type="button" class="m-add-to-btn" id="mAddToBtn" aria-haspopup="dialog" aria-describedby="mAddToLabel">
                    <span class="m-add-to-name" id="mAddToName">Favorites</span>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5"/></svg>
                </button>
            </div>
            <div class="wizard-step-chip" id="addSongWizardStep" style="display:none">Step 3 of 3 &middot; Your first song</div>
            <p class="playlist-wizard-hint" id="addSongWizardHint" style="display:none">
                What do you love? Search it, tap it, and the needle drops.
            </p>
            <div class="add-song-form-group">
                <label for="addSongSearch">Search</label>
                <input type="text" id="addSongSearch" placeholder="Search songs or paste a link" autocomplete="off" oninput="onAddSearchInput()" onkeydown="onAddSearchKeydown(event)">
            </div>
            <div class="add-song-search-results" id="addSongSearchResults"></div>
            <div class="m-sr-only" id="mAddStatus" role="status" aria-live="polite"></div>
            {{-- Bulk import: paste a whole list or a Spotify playlist link
                 instead of searching one song at a time. --}}
            <button type="button" class="bulk-import-btn" onclick="hideAddSongModal(); showSpotifyImportModal();">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
                    <path d="M4 6h16M4 12h16M4 18h10"/><path d="M17 15l3 3-3 3" transform="translate(0 -3)"/>
                </svg>
                <span>Import many at once &mdash; paste a list or Spotify link</span>
            </button>
            {{-- Phone (web): the other ways in, shown while the search field
                 is empty (wired in phone.js). --}}
            <div class="m-add-rows m-only" id="mAddRows">
                <button type="button" class="m-sheet-row" data-m-addsong="import">
                    <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                    <span class="m-sheet-text"><b>Import a playlist</b><small>{{ $spotifyOn ? 'YouTube, Spotify or a pasted list' : 'A YouTube link or a pasted list' }}</small></span>
                </button>
                <button type="button" class="m-sheet-row" data-m-addsong="files">
                    <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg></span>
                    <span class="m-sheet-text"><b>From files on this phone</b><small>MP3s and other audio files</small></span>
                </button>
                @if ($geminiOn)
                <button type="button" class="m-sheet-row" data-m-addsong="snap">
                    <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/></svg></span>
                    <span class="m-sheet-text"><b>Snap a record cover</b><small>Finds the songs on the album</small></span>
                </button>
                @endif
            </div>
            {{-- The app shell's phone: a direct path to the hidden multi-file
                 input (the web phone uses "From files on this phone"). --}}
            <button type="button" id="mUploadBtn" class="m-only upload-audio-btn" onclick="document.getElementById('addSongFile').click()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="17 8 12 3 7 8"/>
                    <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                <span>Upload audio files from this phone</span>
            </button>
            <details class="add-song-manual" id="addSongManualDetails">
                <summary>Enter details manually</summary>
            <form id="addSongForm" onsubmit="addSongToPlaylist(event)">
                <div class="add-song-form-group">
                    <label for="addSongYoutube" id="addSongSourceLabel">YouTube URL or ID</label>
                    <input type="text" id="addSongYoutube" placeholder="https://youtube.com/watch?v=... or video ID" required>
                </div>
                <div class="add-song-form-group" id="addSongUploadGroup" style="display:none">
                    <button type="button" class="upload-audio-btn" onclick="document.getElementById('addSongFile').click()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="17 8 12 3 7 8"/>
                            <line x1="12" y1="3" x2="12" y2="15"/>
                        </svg>
                        <span>Or upload audio files</span>
                    </button>
                    <p class="upload-hint">Pick several to import them all — or just drop files anywhere on the page.</p>
                    <input type="file" id="addSongFile" multiple accept="audio/*,.mp3,.m4a,.ogg,.opus,.wav,.flac" style="display:none" onchange="handleAudioUpload(this.files)">
                    <div class="upload-progress" id="uploadProgress" style="display:none">
                        <div class="upload-progress-fill" id="uploadProgressFill"></div>
                    </div>
                    <div class="upload-status" id="uploadStatus"></div>
                </div>
                <div class="add-song-form-group">
                    <label for="addSongTitle">Title</label>
                    <input type="text" id="addSongTitle" placeholder="Song title" required>
                </div>
                <div class="add-song-form-group">
                    <label for="addSongArtist">Artist</label>
                    <input type="text" id="addSongArtist" placeholder="Artist name">
                </div>
                <div class="add-song-form-group">
                    <label for="addSongAlbum">Album</label>
                    <input type="text" id="addSongAlbum" placeholder="Album name">
                </div>
                <div class="add-song-form-group">
                    <label for="addSongCover">Cover URL</label>
                    <input type="text" id="addSongCover" placeholder="https://... (optional)">
                </div>
                <div class="add-song-modal-buttons">
                    <button type="submit" class="add-song-btn-save">Add to Playlist</button>
                </div>
            </form>
            </details>
        </div>
    </div>
