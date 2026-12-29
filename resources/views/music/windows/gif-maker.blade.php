    <!-- Vinyl GIF Maker modal -->
    <div class="vgm-modal" id="vinylGifModal">
        <div class="vgm-backdrop" onclick="closeVinylGifModal()"></div>
        <div class="vgm-panel" role="dialog" aria-modal="true" aria-labelledby="vgmTitle">
            <button class="vgm-close" onclick="closeVinylGifModal()" title="Close" aria-label="Close">&times;</button>
            <div class="vgm-header">
                <div class="vgm-header-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"/>
                        <circle cx="12" cy="12" r="4"/>
                        <circle cx="12" cy="12" r="1" fill="currentColor"/>
                    </svg>
                </div>
                <div class="vgm-header-text">
                    <h2 id="vgmTitle">Vinyl GIF Maker</h2>
                    <p>Spin a cover into a shareable GIF</p>
                </div>
            </div>

            <div class="vgm-body">
                <!-- Left: Preview -->
                <div class="vgm-preview-side">
                    <div class="vgm-preview-stage">
                        <canvas id="vgmPreviewCanvas" width="480" height="480"></canvas>
                        <img id="vgmResultImg" class="vgm-result-img" alt="Generated vinyl GIF" style="display:none">
                        <div class="vgm-preview-empty" id="vgmPreviewEmpty">
                            <div class="vgm-preview-empty-icon">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="9"/>
                                    <circle cx="12" cy="12" r="3"/>
                                </svg>
                            </div>
                            <p>Load a cover to start</p>
                        </div>
                    </div>
                    <div class="vgm-progress" id="vgmProgress">
                        <div class="vgm-progress-bar"><div class="vgm-progress-fill" id="vgmProgressFill"></div></div>
                        <div class="vgm-progress-text" id="vgmProgressText">Encoding 0%</div>
                    </div>
                    <div class="vgm-result-meta" id="vgmResultMeta" style="display:none"></div>
                    <div class="vgm-result-actions" id="vgmResultActions" style="display:none">
                        <a class="vgm-btn vgm-btn-primary" id="vgmDownloadLink" download>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:6px">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/>
                                <line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                            Download GIF
                        </a>
                        <button class="vgm-btn vgm-btn-ghost" onclick="vgmMakeAnother()">Make another</button>
                    </div>
                </div>

                <!-- Right: Controls -->
                <div class="vgm-controls-side">
                    <!-- Source Tabs -->
                    <div class="vgm-section">
                        <div class="vgm-section-title">Cover Source</div>
                        <div class="vgm-tab-toggle">
                            <button class="vgm-tab active" data-source-tab="youtube" onclick="vgmSwitchSourceTab('youtube')">URL</button>
                            <button class="vgm-tab" data-source-tab="search"  onclick="vgmSwitchSourceTab('search')">Search</button>
                            <button class="vgm-tab" data-source-tab="upload"  onclick="vgmSwitchSourceTab('upload')">Upload</button>
                        </div>

                        <div class="vgm-source-panel" data-source-panel="youtube">
                            <div class="vgm-input-row">
                                <input type="text" id="vgmYoutubeUrl" placeholder="Paste YouTube URL or video ID" autocomplete="off">
                                <button class="vgm-btn vgm-btn-secondary" onclick="vgmLoadYoutubeThumb()">Load</button>
                            </div>
                            <div class="vgm-thumb-variants" id="vgmThumbVariants"></div>
                        </div>

                        <div class="vgm-source-panel" data-source-panel="search" style="display:none">
                            <div class="vgm-input-row">
                                <input type="text" id="vgmSearchQuery" placeholder="Search album / artist (iTunes)…" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault(); vgmSearchYoutube();}">
                                <button class="vgm-btn vgm-btn-secondary" onclick="vgmSearchYoutube()">Search</button>
                            </div>
                            <div class="vgm-thumb-variants" id="vgmSearchResults"></div>
                        </div>

                        <div class="vgm-source-panel" data-source-panel="upload" style="display:none">
                            <label class="vgm-upload-drop" id="vgmUploadDrop">
                                <input type="file" id="vgmUploadInput" accept="image/*" style="display:none" onchange="vgmHandleUpload(event)">
                                <span class="vgm-upload-icon">&#8682;</span>
                                <span class="vgm-upload-text">Click to upload an image</span>
                            </label>
                            <div class="vgm-cropper" id="vgmCropper" style="display:none">
                                <div class="vgm-cropper-stage">
                                    <canvas id="vgmCropperCanvas" width="280" height="280"></canvas>
                                    <div class="vgm-cropper-overlay" id="vgmCropperOverlay"></div>
                                </div>
                                <div class="vgm-cropper-controls">
                                    <label class="vgm-slider-label">Zoom</label>
                                    <input type="range" id="vgmCropZoom" min="1" max="3" step="0.01" value="1">
                                    <button class="vgm-btn vgm-btn-secondary vgm-btn-small" onclick="vgmApplyCrop()">Use this crop</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Vinyl Style -->
                    <div class="vgm-section">
                        <div class="vgm-section-title">Vinyl Style</div>
                        <div class="vgm-style-grid" id="vgmStyleGrid">
                            <button class="vgm-style-chip active" data-style="classic" onclick="vgmSelectStyle('classic')"><span class="vgm-chip-swatch vgm-swatch-classic"></span><span>Classic</span></button>
                            <button class="vgm-style-chip" data-style="colored" onclick="vgmSelectStyle('colored')"><span class="vgm-chip-swatch vgm-swatch-colored"></span><span>Colored</span></button>
                            <button class="vgm-style-chip" data-style="picture" onclick="vgmSelectStyle('picture')"><span class="vgm-chip-swatch vgm-swatch-picture"></span><span>Picture Disc</span></button>
                            <button class="vgm-style-chip" data-style="gold" onclick="vgmSelectStyle('gold')"><span class="vgm-chip-swatch vgm-swatch-gold"></span><span>Gold Label</span></button>
                            <button class="vgm-style-chip" data-style="translucent" onclick="vgmSelectStyle('translucent')"><span class="vgm-chip-swatch vgm-swatch-translucent"></span><span>Translucent</span></button>
                            <button class="vgm-style-chip" data-style="aura" onclick="vgmSelectStyle('aura')"><span class="vgm-chip-swatch vgm-swatch-aura"></span><span>Aura</span></button>
                        </div>
                        <label class="vgm-toggle-row" title="Toggle the small hole at the center of the vinyl">
                            <input type="checkbox" id="vgmShowHole" checked onchange="vgmSetShowHole(this.checked)">
                            <span class="vgm-toggle-switch"></span>
                            <span class="vgm-toggle-label">Center hole</span>
                        </label>
                        <div class="vgm-color-row" id="vgmColorRow" style="display:none">
                            <span class="vgm-color-row-label">Vinyl color</span>
                            <div class="vgm-color-swatches" id="vgmColorSwatches">
                                <button class="vgm-color-swatch active" data-color="#d4476b" style="background:#d4476b"></button>
                                <button class="vgm-color-swatch" data-color="#e8a838" style="background:#e8a838"></button>
                                <button class="vgm-color-swatch" data-color="#5cba5c" style="background:#5cba5c"></button>
                                <button class="vgm-color-swatch" data-color="#7eb8da" style="background:#7eb8da"></button>
                                <button class="vgm-color-swatch" data-color="#9b7ed9" style="background:#9b7ed9"></button>
                                <button class="vgm-color-swatch" data-color="#f0f0f0" style="background:#f0f0f0"></button>
                                <label class="vgm-color-wheel" title="Custom color">
                                    <input type="color" id="vgmColorPicker" value="#d4476b">
                                </label>
                            </div>
                        </div>
                    </div>

                    <!-- Caption -->
                    <div class="vgm-section">
                        <div class="vgm-section-title">Caption (optional)</div>
                        <input type="text" id="vgmCaption" class="vgm-text-input" placeholder="e.g. Late Night Mix" maxlength="60" oninput="vgmRedrawPreview()">
                    </div>

                    <!-- Spin Speed -->
                    <div class="vgm-section">
                        <div class="vgm-section-title">
                            <span>Spin Speed</span>
                            <span class="vgm-speed-value" id="vgmSpeedValue">1.0&times;</span>
                        </div>
                        <div class="vgm-speed-row">
                            <span class="vgm-speed-tick">0.5&times;</span>
                            <input type="range" id="vgmSpeed" class="vgm-speed-slider" aria-label="Spin speed" min="0.5" max="2.5" step="0.1" value="1">
                            <span class="vgm-speed-tick">2.5&times;</span>
                        </div>
                    </div>

                    <!-- Quality -->
                    <div class="vgm-section">
                        <div class="vgm-section-title">Quality</div>
                        <div class="vgm-quality-grid">
                            <button class="vgm-quality-chip" data-quality="small" onclick="vgmSelectQuality('small')">
                                <span class="vgm-quality-name">Small</span>
                                <span class="vgm-quality-meta">320 &middot; 24 fr</span>
                            </button>
                            <button class="vgm-quality-chip active" data-quality="medium" onclick="vgmSelectQuality('medium')">
                                <span class="vgm-quality-name">Medium</span>
                                <span class="vgm-quality-meta">460 &middot; 36 fr</span>
                            </button>
                            <button class="vgm-quality-chip" data-quality="large" onclick="vgmSelectQuality('large')">
                                <span class="vgm-quality-name">Large</span>
                                <span class="vgm-quality-meta">560 &middot; 48 fr</span>
                            </button>
                        </div>
                    </div>

                    <!-- Actions -->
                    <div class="vgm-actions">
                        <button class="vgm-btn vgm-btn-ghost" onclick="closeVinylGifModal()">Cancel</button>
                        <button class="vgm-btn vgm-btn-primary" id="vgmGenerateBtn" onclick="vgmGenerateGif()" disabled>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:6px">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/>
                                <line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                            Generate GIF
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
