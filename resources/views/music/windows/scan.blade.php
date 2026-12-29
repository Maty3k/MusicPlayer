    <!-- Song Scanner Modal (reuses .add-song-modal shell; scan-specific inner steps) -->
    <div class="add-song-modal scan-modal" id="scanModal">
        <div class="add-song-modal-backdrop" onclick="hideScanModal()"></div>
        <div class="add-song-modal-panel">
            <button class="add-song-modal-close" onclick="hideScanModal()">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22">
                        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                    </svg>
                </div>
                <h2 class="add-song-modal-title">Song Scanner</h2>
            </div>

            <!-- Step 1: Folder Picker -->
            <div class="scan-step" id="scanStep1">
                <p class="scan-step-desc">Select a folder with album cover images or audio files to identify and add songs.</p>
                <button class="scan-folder-btn" onclick="document.getElementById('scanFolderInput').click()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="24" height="24">
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                    </svg>
                    <span>Choose Folder</span>
                </button>
                <input type="file" id="scanFolderInput" webkitdirectory multiple style="display:none" onchange="handleScanFiles(this.files)">
                <div class="scan-or-divider">or drop files</div>
                <button class="scan-files-btn" onclick="document.getElementById('scanFilesInput').click()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="18" height="18">
                        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" stroke="currentColor"/><polyline points="13 2 13 9 20 9" stroke="currentColor"/>
                    </svg>
                    <span>Select Files</span>
                </button>
                <input type="file" id="scanFilesInput" multiple accept="image/*,audio/*" style="display:none" onchange="handleScanFiles(this.files)">
                <div class="scan-or-divider">or snap a cover</div>
                <div class="scan-capture-row">
                    <button class="scan-capture-btn" onclick="document.getElementById('scanCameraInput').click()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18">
                            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                            <circle cx="12" cy="13" r="4"/>
                        </svg>
                        <span>Camera</span>
                    </button>
                    <button class="scan-capture-btn" onclick="document.getElementById('scanGalleryInput').click()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                            <circle cx="8.5" cy="8.5" r="1.5"/>
                            <polyline points="21 15 16 10 5 21"/>
                        </svg>
                        <span>Gallery</span>
                    </button>
                </div>
                <input type="file" id="scanCameraInput" accept="image/*" capture="environment" style="display:none" onchange="handleScanFiles(this.files)">
                <input type="file" id="scanGalleryInput" accept="image/*" multiple style="display:none" onchange="handleScanFiles(this.files)">
            </div>

            <!-- Step 2: Progress -->
            <div class="scan-step" id="scanStep2" style="display:none">
                <div class="scan-progress-label" id="scanProgressLabel">Scanning files...</div>
                <div class="scan-progress-bar">
                    <div class="scan-progress-fill" id="scanProgressFill"></div>
                </div>
                <div class="scan-progress-detail" id="scanProgressDetail"></div>
            </div>

            <!-- Step 3: Results -->
            <div class="scan-step" id="scanStep3" style="display:none">
                <div class="scan-results-header">
                    <span class="scan-results-count" id="scanResultsCount">0 songs found</span>
                    <label class="scan-select-all">
                        <input type="checkbox" id="scanSelectAll" checked onchange="toggleScanSelectAll(this.checked)">
                        Select all
                    </label>
                </div>
                <div class="scan-results-list" id="scanResultsList"></div>
                <div class="add-song-modal-buttons">
                    <button type="button" class="add-song-btn-cancel" onclick="resetScanModal()">Scan Again</button>
                    <button type="button" class="add-song-btn-save" id="scanAddBtn" onclick="scanAddSelected()">Add Selected</button>
                </div>
            </div>
        </div>
    </div>
