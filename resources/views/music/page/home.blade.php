        <!-- Vinyl Collection Room -->
        <div class="vinyl-crate-view" id="vinylCrateView">
            <!-- Room background: only its vignette (.room-bg::after) is left -->
            <div class="room-bg"></div>

            <!-- Main Content -->
            <div class="room-content">
                <!-- Left Side - Turntable setup -->
                <div class="room-left">
                    <div class="setup-stand">
                        <div class="mini-turntable" onclick="selectPlaylistFromCrate('{{ $activePlaylistId }}')" title="{{ $activePlaylist['name'] ?? 'Now Playing' }}">
                            <div class="turntable-base">
                                <div class="turntable-platter">
                                    <div class="mini-strobe-dots"></div>
                                    <div class="platter-vinyl" id="platterVinyl">
                                        <div class="platter-label" id="platterLabel" style="--label-color: {!! nt_safe_css_color($activePlaylist['color'] ?? '#d4a574') !!}">
                                            @if (!empty($current['cover']))
                                            <img src="{{ $current['cover'] }}" alt="">
                                            @endif
                                        </div>
                                    </div>
                                </div>
                                <div class="turntable-arm" id="miniTonearm"></div>
                                <div class="mini-tonearm-base"></div>
                                <div class="mini-pitch-slider" onclick="event.stopPropagation()">
                                    <div class="mini-pitch-track" id="miniPitchTrack">
                                        <div class="mini-pitch-thumb" id="miniPitchThumb"></div>
                                        <div class="mini-pitch-detent"></div>
                                    </div>
                                    <div class="mini-pitch-value" id="miniPitchValue">0%</div>
                                </div>
                                <div class="turntable-led" id="turntableLed"></div>
                            </div>
                        </div>
                        <div class="stand-shelf">
                            <div class="amp-unit">
                                <div class="amp-display"><span class="amp-display-text" id="ampDisplayText">{{ implode(' - ', array_filter([$current['artist'] ?? '', $current['title'] ?? ''])) ?: 'No song' }}</span></div>
                                <div class="amp-knobs">
                                    <span onclick="prevSong()" title="Previous"></span><span onclick="toggleMusic()" title="Play/Pause"></span><span onclick="nextSong()" title="Next"></span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="side-table">
                        <div class="loop-btn" id="loopCoaster" data-loop="playlist" onclick="toggleLoopMode()">
                            <div class="loop-btn-icon" id="loopIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M17 2l4 4-4 4"/>
                                    <path d="M3 11v-1a4 4 0 0 1 4-4h14"/>
                                    <path d="M7 22l-4-4 4-4"/>
                                    <path d="M21 13v1a4 4 0 0 1-4 4H3"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="loopLabel">loop all</div>
                        </div>
                        <div class="loop-btn shuffle-btn" id="shuffleBtn" data-shuffle="shuffle" onclick="toggleShuffle()">
                            <div class="loop-btn-icon" id="shuffleIcon">
                                <svg class="loop-svg shuffle-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M16 3h5v5"/>
                                    <path d="M4 20L21 3"/>
                                    <path d="M21 16v5h-5"/>
                                    <path d="M15 15l6 6"/>
                                    <path d="M4 4l5 5"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="shuffleLabel">shuffle on</div>
                        </div>
                        <div class="loop-btn make-gif-btn" id="makeGifBtn" onclick="openVinylGifModal()" title="Make a spinning vinyl GIF">
                            <div class="loop-btn-icon" id="makeGifIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="9"/>
                                    <circle cx="12" cy="12" r="3.5"/>
                                    <circle cx="12" cy="12" r="0.8" fill="currentColor"/>
                                    <path d="M12 3 A9 9 0 0 1 21 12" stroke-width="2.4"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="makeGifLabel">make gif</div>
                        </div>
                        <div class="loop-btn crackle-btn" id="crackleBtn" data-crackle="off" onclick="toggleCrackle()">
                            <div class="loop-btn-icon" id="crackleIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="10"/>
                                    <circle cx="12" cy="12" r="6"/>
                                    <circle cx="12" cy="12" r="2"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="crackleLabel">crackle</div>
                        </div>
                        <div class="loop-btn sleep-btn" id="sleepBtn" data-sleep="off" onclick="toggleSleepMenu(event)" title="Sleep timer">
                            <div class="loop-btn-icon" id="sleepIcon">
                                <svg class="loop-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>
                                </svg>
                            </div>
                            <div class="loop-btn-label" id="sleepLabel">sleep</div>
                            <div class="sleep-menu" id="sleepMenu" onclick="event.stopPropagation()" hidden>
                                <button type="button" onclick="setSleepTimer(15)">15 min</button>
                                <button type="button" onclick="setSleepTimer(30)">30 min</button>
                                <button type="button" onclick="setSleepTimer(45)">45 min</button>
                                <button type="button" onclick="setSleepTimer(60)">60 min</button>
                                <button type="button" onclick="setSleepTimer('end')">End of track</button>
                                <button type="button" class="sleep-off" onclick="setSleepTimer(0)">Off</button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Center - Records -->
                <div class="room-center" id="roomCenter">
                    {{-- Phone tabs: Home and Library headers over the same crate
                         (shown per tab by the phone CSS; .m-only keeps them off
                         desktop, landscape and the app) --}}
                    <header class="m-tab-head m-only" id="mHomeHead">
                        <h1 class="m-tab-title" id="mGreeting">Hello</h1>
                        {{-- Full screen on a tap, when the You page's "Button on
                             Home" is on (browser tabs only; phone.js shows it) --}}
                        <button type="button" class="m-icon-btn m-fs-btn" id="mFsBtn" aria-label="Full screen" data-keeps-gesture hidden>
                            <svg class="m-fs-enter" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/></svg>
                            <svg class="m-fs-exit" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20"/></svg>
                        </button>
                        <button type="button" class="m-avatar-btn" id="mAvatarBtn" aria-label="You: your listening and settings">
                            <span class="m-avatar" id="mAvatar">{{ $acctInitial }}</span>
                        </button>
                    </header>
                    <header class="m-tab-head m-only" id="mLibraryHead">
                        <h1 class="m-tab-title">Library</h1>
                        <button type="button" class="m-icon-btn" id="mLibraryNew" aria-label="Add to your library" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        </button>
                    </header>
                    <div class="greeting-text">
                        <h1>My Collection</h1>
                        <p>pick something to play</p>
                    </div>

                    @php
                    // ---- Conveyor precompute: gather one render-record per playlist ----
                    // NOTE: keeps $totalTracks / $usedCovers so the <div class="collection-stats">
                    // block that follows (tracks / playlists / vibes) still works unchanged.
                    $totalTracks = 0;
                    $usedCovers = [];
                    $cards = [];
                    foreach ($playlists as $playlistId => $playlist) {
                        $playlistSongs = $playlist['songs'] ?? [];
                        $songCount = count($playlistSongs);
                        $totalTracks += $songCount;
                        $playlistColor = $playlist['color'] ?? '#d4a574';

                        // Find cover for this playlist
                        $coverUrl = '';
                        $coverSong = null;
                        $coverSongIdx = $playlist['coverSongIndex'] ?? null;
                        if ($coverSongIdx !== null && isset($playlistSongs[$coverSongIdx]) && !empty($playlistSongs[$coverSongIdx]['cover'])) {
                            $coverUrl = $playlistSongs[$coverSongIdx]['cover'];
                            $coverSong = $playlistSongs[$coverSongIdx];
                        } else {
                            foreach ($playlistSongs as $song) {
                                $songCover = $song['cover'] ?? '';
                                if ($songCover && !in_array($songCover, $usedCovers)) {
                                    $coverUrl = $songCover;
                                    $coverSong = $song;
                                    $usedCovers[] = $songCover;
                                    break;
                                }
                            }
                            if (!$coverUrl && !empty($playlistSongs[0]['cover'])) {
                                $coverUrl = $playlistSongs[0]['cover'];
                                $coverSong = $playlistSongs[0];
                            }
                        }
                        $cards[] = [
                            'id'        => $playlistId,
                            'playlist'  => $playlist,
                            'songCount' => $songCount,
                            'color'     => $playlistColor,
                            'coverUrl'  => $coverUrl,
                            'firstSong' => $coverSong ?? $playlistSongs[0] ?? null,
                        ];
                    }

                    // Interleave into two rows so they stay balanced even with odd totals.
                    // The creation index rides along so the phone grid can restore
                    // true creation order via CSS order:var(--ord).
                    $row1 = $row2 = [];
                    foreach ($cards as $i => $c) {
                        $c['ord'] = $i;
                        if ($i % 2 === 0) $row1[] = $c;
                        else              $row2[] = $c;
                    }

                    $renderCard = function ($c) use ($activePlaylistId) {
                        $playlistId = $c['id'];
                        $playlist   = $c['playlist'];
                        $songCount  = $c['songCount'];
                        // Validate before it is interpolated raw into style="" attributes below.
                        $color      = nt_safe_css_color($c['color'] ?? '#d4a574');
                        $coverUrl   = $c['coverUrl'];
                        $firstSong  = $c['firstSong'];
                        // Card source for the Local/Spotify filter: an explicit
                        // 'source' field wins; otherwise a playlist is Spotify only
                        // if it has songs and every one carries a spotify_id (which
                        // survives YouTube resolution — that only ADDS youtube_id).
                        $plSongs = $playlist['songs'] ?? [];
                        if (($playlist['source'] ?? '') === 'spotify') {
                            $source = 'spotify';
                        } elseif (!empty($plSongs) && count(array_filter($plSongs, fn($s) => !empty($s['spotify_id']))) === count($plSongs)) {
                            $source = 'spotify';
                        } else {
                            $source = 'user';
                        }

                        $pid        = htmlspecialchars($playlistId);
                        $ord        = (int) ($c['ord'] ?? 0);
                        $nowPlaying = ($playlistId === $activePlaylistId ? ' now-playing' : '') . ($songCount === 0 ? ' is-empty' : '');
                        $plName     = htmlspecialchars($playlist['name']);
                        $countText  = $songCount . ($songCount === 1 ? ' song' : ' songs');
                        $vinylImg   = $coverUrl ? '<img src="' . htmlspecialchars($coverUrl) . '" alt="">' : '';
                        $coverMain  = $coverUrl ? '<img src="' . htmlspecialchars($coverUrl) . '" alt="" class="cover-main">' : '';
                        $preview    = '';
                        if ($firstSong) {
                            $preview = '<span class="preview-track">' . htmlspecialchars(substr($firstSong['title'], 0, 48)) . (strlen($firstSong['title']) > 48 ? '...' : '') . '</span>';
                        }
                        echo <<<HTML
                        <div class="record-card{$nowPlaying}"
                             data-playlist="{$pid}"
                             data-source="{$source}"
                             style="--card-color: {$color}; --ord: {$ord}"
                             onclick="selectPlaylistFromCrate('{$pid}')">
                            <div class="record-card-vinyl">
                                <div class="vinyl-peek">
                                    <div class="vinyl-grooves"></div>
                                    <div class="vinyl-shine"></div>
                                    <div class="vinyl-label">{$vinylImg}</div>
                                    <div class="vinyl-hole"></div>
                                </div>
                            </div>
                            <div class="record-card-cover" role="button" tabindex="0" aria-label="{$plName}, {$countText}">
                                <div class="cover-art" style="background: linear-gradient(135deg, {$color} 0%, {$color}99 100%);">
                                    {$coverMain}
                                    <div class="cover-overlay"></div>
                                    <div class="cover-texture"></div>
                                </div>
                                <div class="cover-badge" style="--pl-color: {$color};">{$songCount}</div>
                                <div class="cover-info">
                                    <div class="cover-title">{$plName}</div>
                                    <div class="cover-preview">{$preview}</div>
                                </div>
                                <div class="cover-glow"></div>
                            </div>
                            <div class="play-hint"><span><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span></div>
                            <button class="playlist-edit-btn" onclick="event.stopPropagation(); showPlaylistEditModal('{$pid}')" title="Edit playlist">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14">
                                    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
                                </svg>
                            </button>
                            <div class="card-reflection"></div>
                            <div class="card-caption m-only">
                                <span class="card-caption-text">
                                    <span class="card-caption-title">{$plName}</span>
                                    <span class="card-caption-meta"><span class="card-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="card-caption-count">{$countText}</span></span>
                                </span>
                                <button type="button" class="card-more" onclick="event.stopPropagation(); showPlaylistEditModal('{$pid}')" aria-label="Edit {$plName}">
                                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
                                </button>
                            </div>
                        </div>
                        HTML;
                    };
                    @endphp
                    <div class="collection-toolbar">
                        <div class="source-filter" id="sourceFilter">
                            <button class="source-filter-btn active" data-source-filter="all"     onclick="setSourceFilter('all')">All</button>
                            <button class="source-filter-btn"        data-source-filter="user"    onclick="setSourceFilter('user')">Local</button>
                            <button class="source-filter-btn"        data-source-filter="spotify" onclick="setSourceFilter('spotify')">Spotify</button>
                        </div>
                        <button class="new-playlist-btn" onclick="showPlaylistCreateModal()" title="New playlist">+ New<span class="new-playlist-word"> playlist</span></button>
                        <button class="new-playlist-btn crate-search-btn" onclick="showSearchModal()" title="Search your whole library"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>Search</button>
                        <button class="new-playlist-btn crate-stats-btn" onclick="showStatsModal()" title="Your listening stats"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><path d="M4 20V13"/><path d="M10 20V6"/><path d="M16 20V10"/><path d="M3 20h18"/></svg>Stats</button>
                        <button class="new-playlist-btn crate-settings-btn" onclick="showSettingsModal()" title="Settings"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><path d="M4 7.5h7M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="14.5" cy="7.5" r="2.2"/><circle cx="8" cy="16.5" r="2.2"/></svg>Settings</button>
                    </div>
                    @if ($totalTracks === 0)
                    {{-- Desktop only (hidden elsewhere by CSS): first-run nudge while the crate has no songs --}}
                    <div class="crate-empty-hint" id="crateEmptyHint">
                        <div class="crate-empty-disc" aria-hidden="true"></div>
                        <div class="crate-empty-copy">
                            <p class="crate-empty-title">Start your collection</p>
                            <p class="crate-empty-text">Where&rsquo;s your music now? Bring it over from Spotify, Apple Music, YouTube or your files, or add songs one by one.</p>
                        </div>
                        <div class="crate-empty-actions">
                            {{-- "Where's your music now?" (script.js showBringMusicModal) --}}
                            <button type="button" class="is-primary" id="crateEmptyBring" onclick="showBringMusicModal()" aria-haspopup="dialog">Bring your music over</button>
                            <button type="button" onclick="showAddSongModal()">Add a song</button>
                        </div>
                    </div>
                    @endif
                    {{-- Recently played songs — a Spotify-style "jump back in"
                         shelf. Filled + shown by updateRecentSongs() from the
                         injected `recentSongs`; stays hidden when empty. --}}
                    <div class="recent-songs hidden" id="recentSongsShelf">
                        <div class="recent-songs-label">Jump back in</div>
                        <div class="recent-songs-track" id="recentSongsTrack"></div>
                    </div>
                    {{-- Phone Home: recently opened playlists, filled by the phone shell --}}
                    <div class="m-recent-playlists m-only" id="mRecentPlaylists"></div>
                    <section class="crate-shelf">
                    <div class="recent-songs-label">Your playlists</div>
                    <div class="records-conveyor" id="recordsConveyor">
                        <div class="conveyor-rows">
                            <div class="conveyor-row" data-row="1">
                                <div class="conveyor-track">
                                    @php foreach ($row1 as $c) $renderCard($c); @endphp
                                    {{-- Marquee loop clones: display:contents on desktop, hidden on phones --}}
                                    <div class="conveyor-dupes" aria-hidden="true">
                                        @php foreach ($row1 as $c) $renderCard($c); @endphp
                                    </div>
                                </div>
                            </div>
                            <div class="conveyor-row" data-row="2">
                                <div class="conveyor-track">
                                    @php foreach ($row2 as $c) $renderCard($c); @endphp
                                    <div class="conveyor-dupes" aria-hidden="true">
                                        @php foreach ($row2 as $c) $renderCard($c); @endphp
                                    </div>
                                </div>
                            </div>
                            {{-- Desktop only (hidden elsewhere by CSS): an empty sleeve at the end of the grid --}}
                            <button type="button" class="crate-new-tile" onclick="showPlaylistCreateModal()">
                                <span class="crate-new-tile-icon" aria-hidden="true">+</span>
                                <span class="crate-new-tile-label">New playlist</span>
                            </button>
                            {{-- Desktop only, next to it: "Where's your music now?" any time --}}
                            <button type="button" class="crate-new-tile crate-bring-tile" id="crateBringTile" onclick="showBringMusicModal()" aria-haspopup="dialog">
                                <span class="crate-new-tile-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                                <span class="crate-new-tile-label">Bring your music over</span>
                            </button>
                        </div>
                    </div>
                    </section>

                    <div class="collection-stats">
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.6"/><circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none"/></svg></span>
                            <span class="stat-num">{{ $totalTracks }}</span>
                            <span class="stat-text">{{ Str::plural('track', $totalTracks) }}</span>
                        </div>
                        <div class="stat-divider"></div>
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="6" width="17" height="13" rx="1.5"/><path d="M7 6v13M12 6v13M17 6v13" opacity="0.65"/></svg></span>
                            <span class="stat-num">{{ count($playlists) }}</span>
                            <span class="stat-text">{{ Str::plural('playlist', count($playlists)) }}</span>
                        </div>
                        <div class="stat-divider"></div>
                        <div class="stat-item">
                            <span class="stat-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 3.5c.7 4.6 2.9 6.8 7.5 7.5-4.6.7-6.8 2.9-7.5 7.5-.7-4.6-2.9-6.8-7.5-7.5 4.6-.7 6.8-2.9 7.5-7.5z"/><path d="M18.5 15.5c.3 1.9 1.2 2.8 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.2 2.7-1.1 3-3z" opacity="0.65"/></svg></span>
                            <span class="stat-num stat-num-infinity">&#8734;</span>
                            <span class="stat-text">vibes</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
