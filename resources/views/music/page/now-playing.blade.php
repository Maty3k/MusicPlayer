        <!-- Main record player area -->
        <div class="music-main">
            {{-- Phone-only Now Playing header: grab bar, collapse chevron,
                 "PLAYING FROM" context, song-options kebab --}}
            <div id="mNpHeader" class="m-only">
                <button type="button" id="mNpCollapse" aria-label="Close now playing"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/></svg></button>
                <div class="m-np-from">
                    <span class="m-np-from-label">Playing from</span>
                    <span id="mNpFromName"></span>
                </div>
                <button type="button" id="mNpKebab" aria-label="Song options"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></button>
                <div class="m-grab"></div>
            </div>
            {{-- Desktop Now Playing header (html.dv2, the player view's deck
                 mode; display:none everywhere else): back, the page heading --}}
            <div id="dvNpHead">
                <button type="button" class="dv-np-back" id="dvNpBack" aria-label="Back" title="Back (Esc)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg></button>
                <h1 class="dv-np-heading" id="dvNpHeading" tabindex="-1">Now Playing</h1>
            </div>
            <div class="music-main-backdrop" id="musicBackdrop">
                @if (!empty($current['cover']))
                <img src="{{ $current['cover'] }}" alt="" id="backdropImg">
                @else
                <img src="" alt="" id="backdropImg" style="display:none;">
                @endif
            </div>
            <div class="player-eq-visualizer" id="playerEqVis">
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
                <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
            <div class="turntable-area">
            <!-- Vinyl Sleeve - Song Info -->
            <div class="vinyl-sleeve" id="vinylSleeve">
                <div class="sleeve-art">
                    {{-- The ♪ is always there: a cover that fails to load falls back to it --}}
                    @if (!empty($current['cover']))
                        <img src="{{ $current['cover'] }}" alt="" id="sleeveArtImg">
                        <div class="sleeve-art-placeholder" id="sleeveArtPlaceholder" style="display:none;">&#9834;</div>
                    @else
                        <img src="" alt="" id="sleeveArtImg" style="display:none;">
                        <div class="sleeve-art-placeholder" id="sleeveArtPlaceholder">&#9834;</div>
                    @endif
                </div>
                <div class="sleeve-lyrics-zone">
                    <div class="sleeve-lyrics" id="sleeveLyrics">
                        <div class="lyrics-placeholder">Play a song to see lyrics</div>
                    </div>
                    <div class="lyrics-controls" id="lyricsControls">
                        <button type="button" class="lyrics-ctrl-btn" id="lyricsOffsetMinus" title="Lyrics show later (fix lyrics that run ahead)">&minus;</button>
                        <button type="button" class="lyrics-ctrl-sync" id="lyricsOffsetValue" title="Sync offset for this song — click to reset">0s</button>
                        <button type="button" class="lyrics-ctrl-btn" id="lyricsOffsetPlus" title="Lyrics show sooner (fix lyrics that lag behind)">+</button>
                        <button type="button" class="lyrics-ctrl-btn lyrics-ctrl-version" id="lyricsVersionBtn" title="Other lyrics" aria-label="Other lyrics"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h8M8 3v2M5.5 5c.8 3.4 3 6 6 7.5M10.5 5c-.8 3.4-3 6-6 7.5"/><path d="m12.5 21 4-10 4 10M14 17.5h5"/></svg></button>
                        <button type="button" class="lyrics-ctrl-btn lyrics-ctrl-toggle" id="lyricsToggleBtn" title="Lyrics on/off"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 17.4V6.2l8-1.7v11.2"/><circle cx="7.2" cy="17.4" r="2.3"/><circle cx="15.2" cy="15.7" r="2.3"/></svg></button>
                        <button type="button" class="lyrics-ctrl-btn m-only" id="mLyricsExpand" aria-label="Expand lyrics"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14.5 6-6 6 6"/></svg></button>
                    </div>
                </div>
                {{-- Phone-only now-playing line (desktop shows this in the control bay) --}}
                <div class="sleeve-mobile-nowplaying" aria-hidden="true">
                    <span class="song-title">{{ $current['title'] ?? 'No song playing' }}</span>
                    <span class="song-artist">{{ $current['artist'] ?? '' }}</span>
                </div>
                <div class="sleeve-progress">
                    <div class="sleeve-progress-times">
                        <span id="sleeveTimeElapsed">0:00</span>
                        <span id="sleeveTimeTotal">0:00</span>
                    </div>
                    <div class="sleeve-progress-bar" id="sleeveProgressBar">
                        <div class="sleeve-progress-fill" id="sleeveProgressFill"></div>
                        <div class="sleeve-progress-knob" id="sleeveProgressKnob"></div>
                    </div>
                </div>
                <div class="sleeve-catalog">
                    <span class="sleeve-side">SIDE A</span>
                    <span class="sleeve-track-num" id="sleeveTrackNum">TRACK {{ str_pad($currentIndex + 1, 2, '0', STR_PAD_LEFT) }}</span>
                </div>
            </div>

            {{-- Phone-only flat transport + volume for the Now Playing sheet
                 (the desktop control bay is mouse-sized and hidden on phones) --}}
            <div id="mTransport" class="m-only">
                <button type="button" id="mShuffleBtn" aria-pressed="false" aria-label="Shuffle">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22">
                        <path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>
                    </svg>
                </button>
                <button type="button" id="mPrevBtn" aria-label="Previous">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><rect x="5" y="5.4" width="2.4" height="13.2" rx="1.1"/><path d="M18.6 6.3a1.1 1.1 0 0 0-1.7-.93l-8 5.7a1.1 1.1 0 0 0 0 1.86l8 5.7a1.1 1.1 0 0 0 1.7-.93z"/></svg>
                </button>
                <button type="button" id="mPlayBtn" aria-label="Play or pause">
                    <span class="m-ic-play"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span><span class="m-ic-pause"><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg></span>
                </button>
                <button type="button" id="mNextBtn" aria-label="Next">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg>
                </button>
                <button type="button" id="mLoopBtn" data-mode="playlist" aria-pressed="true" aria-label="Loop mode">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22">
                        <path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>
                    </svg>
                    <span class="m-loop-one">1</span>
                </button>
            </div>
            {{-- Phone Now Playing: like, sleep timer, the queue, and the volume
                 slider on demand (portrait web shell; wired in phone.js) --}}
            <div id="mNpTools" class="m-only" role="group" aria-label="More for this song">
                <button type="button" id="mNpLike" aria-pressed="false" aria-label="Add to Favorites">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.07a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.8-8.85a5.5 5.5 0 0 0 0-7.78z"/></svg>
                </button>
                <button type="button" id="mNpSleep" aria-haspopup="dialog" aria-label="Sleep timer">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/></svg>
                    <span class="m-np-tool-label" id="mNpSleepLabel"></span>
                </button>
                <button type="button" id="mNpQueue" aria-label="Up next">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/></svg>
                    <span class="m-np-tool-badge" id="mNpQueueCount" hidden>0</span>
                </button>
                <button type="button" id="mNpVolume" aria-expanded="false" aria-controls="mVolume" aria-label="Volume">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>
                </button>
            </div>
            <div id="mVolume" class="m-only">
                <input type="range" id="mVolumeRange" min="0" max="100" value="100" aria-label="Volume">
            </div>

            <div class="record-player">
                <div class="record-player-body">
                    <div class="record-player-platter">
                        <div class="record" id="vinyl">
                            <div class="record-label">
                                @if (!empty($current['cover']))
                                    <img src="{{ $current['cover'] }}" alt="">
                                @else
                                    <div class="record-label-placeholder">&#9834;</div>
                                @endif
                            </div>
                            <div class="record-hole"></div>
                        </div>
                    </div>
                    <div class="tonearm" id="tonearm"></div>
                    <div class="tonearm-base"></div>
                    <div class="tonearm-rest" onclick="restartSong()" title="Restart song"></div>
                    <div class="tonearm-counterweight"></div>
                    <div class="record-player-right">
                        <div class="rp-song-info song-info">
                            <div class="sleeve-now-playing">NOW PLAYING</div>
                            <div class="song-title">{{ $current['title'] ?? 'No song playing' }}</div>
                            <div class="song-artist">{{ $current['artist'] ?? '' }}</div>
                            <div class="song-album">{{ $current['album'] ?? '' }}</div>
                        </div>
                        <div class="record-player-controls">
                            <button class="rp-btn" onclick="prevSong()" title="Previous"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="5" y="5.4" width="2.4" height="13.2" rx="1.1"/><path d="M18.6 6.3a1.1 1.1 0 0 0-1.7-.93l-8 5.7a1.1 1.1 0 0 0 0 1.86l8 5.7a1.1 1.1 0 0 0 1.7-.93z"/></svg></button>
                            <button class="rp-btn rp-play" id="playBtn" onclick="toggleMusic()" aria-label="Play/Pause"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></button>
                            <button class="rp-btn" onclick="nextSong()" title="Next"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg></button>
                        </div>
                        <div class="pitch-slider" id="pitchSlider">
                            <div class="pitch-track" id="pitchTrack">
                                <div class="pitch-thumb" id="pitchThumb"></div>
                                <div class="pitch-detent"></div>
                            </div>
                            <div class="pitch-value" id="pitchValue">0%</div>
                            <div class="pitch-label">PITCH</div>
                        </div>
                        {{-- Desktop Now Playing: the turntable extras beside pitch
                             (html.dv2 only; the ⋯ menu is #dvNpMenu, in #dvBar) --}}
                        <div class="dv-np-extras" id="dvNpExtras" role="group" aria-label="Turntable extras">
                            <button type="button" class="dv-np-x" id="dvNpCrackle" aria-pressed="false" title="Vinyl crackle between songs">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/></svg>
                                <span>Crackle</span>
                            </button>
                            <button type="button" class="dv-np-x dv-np-more" id="dvNpMore" aria-haspopup="menu" aria-expanded="false" aria-controls="dvNpMenu" aria-label="More" title="More">
                                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
                            </button>
                        </div>
                        <div class="record-player-volume">
                            <div class="volume-knob-wrapper" id="volumeKnobWrapper" title="Drag to adjust volume">
                                <div class="volume-knob" id="volumeKnob">
                                    <div class="knob-indicator"></div>
                                </div>
                                <div class="knob-ring"></div>
                            </div>
                            <span class="volume-label" id="volumeLabel">100</span>
                        </div>
                    </div>
                    <input type="range" class="volume-slider" id="volumeSlider" min="0" max="100" value="100" style="display:none;">
                    <div class="record-player-led" id="bigPlayerLed"></div>
                </div>
            </div>

            {{-- Desktop Now Playing: the song under the turntable (html.dv2
                 only). The .song-* spans ride setNowPlayingText's fan-out. --}}
            <div id="dvNpInfo">
                <h2 class="dv-np-song"><span class="song-title">{{ $current['title'] ?? '' }}</span></h2>
                <p class="dv-np-by"><span class="song-artist">{{ $current['artist'] ?? '' }}</span><span class="song-album">{{ $current['album'] ?? '' }}</span></p>
                <p class="dv-np-from">Playing from <span id="dvNpFromName"></span></p>
            </div>

            </div><!-- End turntable-area -->

            <!-- Hidden YouTube Player -->
            <div class="youtube-player-container" id="youtubeContainer">
                <div id="youtubePlayer"></div>
            </div>
        </div>
