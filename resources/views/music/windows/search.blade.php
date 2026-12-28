    {{-- Global library search — searches every playlist via searchLibrary --}}
    <div class="add-song-modal" id="searchModal">
        <div class="add-song-modal-backdrop" onclick="hideSearchModal()"></div>
        <div class="add-song-modal-panel search-panel">
            <button type="button" class="add-song-modal-close" onclick="hideSearchModal()" aria-label="Close">&times;</button>
            <div class="search-modal-input-wrap">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>
                <input type="search" id="librarySearchInput" placeholder="Search your whole library" autocomplete="off" oninput="runLibrarySearch()">
            </div>
            <div id="searchResults" class="search-results"></div>
        </div>
    </div>
