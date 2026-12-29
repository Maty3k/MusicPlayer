            <!-- Sidebar with song list -->
            <div class="music-sidebar" id="musicSidebar">
            <div class="sidebar-resize-handle" id="sidebarResizeHandle"></div>
            <button class="sidebar-collapse-btn" id="sidebarCollapseBtn" title="Collapse sidebar">&#8249;</button>

            {{-- Phone playlist screen: a compact top bar (portrait web shell only,
                 wired by the phone shell in phone.js). The title slides in once
                 the big one scrolls away; Done ends reorder mode. --}}
            <div class="m-pl-bar m-only" id="mPlBar">
                <button type="button" class="m-icon-btn m-pl-back" id="mPlBack" aria-label="Back">
                    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>
                </button>
                <span class="m-pl-bar-title" id="mPlBarTitle" aria-hidden="true"></span>
                <button type="button" class="m-icon-btn m-pl-find" id="mPlFind" aria-label="Find in this playlist" aria-expanded="false">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m20 20-4.4-4.4"/></svg>
                </button>
                <button type="button" class="m-icon-btn m-pl-more" id="mPlMore" aria-label="Playlist options" aria-haspopup="dialog">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
                </button>
                <button type="button" class="m-pl-done" id="mPlDone">Done</button>
            </div>

            <button class="back-to-crate" id="backToCrate" onclick="showPlaylistPicker()">
                <span class="back-arrow">&#8592;</span>
                <span class="back-text">Crate</span>
            </button>

            <div class="sidebar-header-area">
                {{-- Desktop (html.dv2) playlist page header: cover, name, count
                     (display:none everywhere else; desktop.js desktopPlaylist
                     fills it from #playlistTitle and the list on screen) --}}
                <div class="dv-pl-head" id="dvPlHead">
                    <div class="dv-pl-cover" id="dvPlCover" aria-hidden="true"></div>
                    <div class="dv-pl-info">
                        <p class="dv-pl-kicker">Playlist</p>
                        <h1 class="dv-pl-name" id="dvPlName">{{ $activePlaylist['name'] ?? 'My Records' }}</h1>
                        <p class="dv-pl-meta" id="dvPlMeta"></p>
                    </div>
                </div>
                <div class="sidebar-header-row">
                    <div class="music-sidebar-title" id="playlistTitle">{{ $activePlaylist['name'] ?? 'My Records' }}</div>
                    <button class="add-song-btn queue-btn" onclick="openQueueModal()" title="Up next queue">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/><path d="M21 18h-6"/></svg>
                        <span class="queue-count-badge" id="queueCountBadge" style="display:none">0</span>
                    </button>
                    <button class="add-song-btn settings-gear-btn" onclick="showSettingsModal()" title="Settings &amp; Spotify"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7.5h7M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="14.5" cy="7.5" r="2.2"/><circle cx="8" cy="16.5" r="2.2"/></svg></button>
                        <button class="scan-songs-btn" onclick="showScanModal()" title="Scan for songs">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
                                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                            </svg>
                        </button>
                    <button class="scan-songs-btn offline-toggle-btn" id="offlineBtn" onclick="toggleOfflinePlaylist()" title="Save playlist for offline">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                    </button>
                    <button class="add-song-btn" onclick="showAddSongModal()" title="Add a song">+</button>
                </div>
                <div class="sidebar-track-count">{{ count($songs) }} {{ count($songs) === 1 ? 'song' : 'songs' }}</div>
                {{-- Desktop (html.dv2) only: plays the list on screen; one that's
                     only being shown becomes the playing one (desktop.js) --}}
                <button type="button" class="dv-pl-play" id="dvPlPlay">
                    <svg class="dv-pl-ic-play" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg>
                    <svg class="dv-pl-ic-pause" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg>
                    <span class="dv-pl-play-label">Play</span>
                </button>
                {{-- Desktop (html.dv2) only, beside Play: shuffle (the global
                     mode), the playlist's ⋯ menu, and Done for reorder mode --}}
                <button type="button" class="dv-pl-tool" id="dvPlShuffle" aria-pressed="false" aria-label="Shuffle" title="Shuffle">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h4v4"/><path d="M4 20 20 4"/><path d="M20 16v4h-4"/><path d="m15 15 5 5"/><path d="m4 4 5 5"/></svg>
                    <span class="dv-pl-dot" aria-hidden="true"></span>
                </button>
                <div class="dv-pl-more-wrap" id="dvPlMoreWrap">
                    <button type="button" class="dv-pl-tool" id="dvPlMore" aria-haspopup="menu" aria-expanded="false" aria-controls="dvPlMenu" aria-label="More options for this playlist" title="More options">
                        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
                    </button>
                    <div class="dv-pl-menu" id="dvPlMenu" role="menu" aria-label="Playlist options" hidden>
                        <button type="button" role="menuitem" data-dv-pl="add" aria-haspopup="dialog">Add songs</button>
                        <button type="button" role="menuitem" data-dv-pl="import" aria-haspopup="dialog">Import into this playlist</button>
                        <button type="button" role="menuitem" data-dv-pl="reorder">Reorder songs</button>
                        <button type="button" role="menuitem" data-dv-pl="edit" aria-haspopup="dialog">Edit details</button>
                        <button type="button" role="menuitem" data-dv-pl="share">Share</button>
                        <button type="button" role="menuitem" data-dv-pl="queue" aria-haspopup="dialog">Up next</button>
                        <button type="button" role="menuitem" data-dv-pl="offline">Save for offline</button>
                        <div class="dv-pl-menu-sep" role="separator"></div>
                        <button type="button" role="menuitem" data-dv-pl="delete" class="dv-pl-menu-danger">Delete playlist</button>
                    </div>
                </div>
                <button type="button" class="dv-pl-done" id="dvPlDone" hidden>Done</button>
                {{-- Phone-only hero actions + find-in-playlist (hidden by .m-only off-phone) --}}
                <div class="m-hero-actions m-only">
                    <button type="button" class="m-pl-add" id="mPlAdd">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        Add songs
                    </button>
                    <button type="button" id="mShuffleChip" aria-pressed="false">
                        <svg class="m-shuffle-ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h4v4"/><path d="M4 20 20 4"/><path d="M20 16v4h-4"/><path d="m15 15 5 5"/><path d="m4 4 5 5"/></svg>
                        <span class="m-shuffle-label">Shuffle</span>
                    </button>
                    <button type="button" id="mPlayAll">
                        <span class="m-when-paused"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg><span class="m-play-label">Play</span></span>
                        <span class="m-when-playing"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg><span class="m-play-label">Pause</span></span>
                    </button>
                </div>
                <input class="crate-filter" type="search" id="mFilterInput" placeholder="Find in these songs" autocomplete="off" aria-label="Find in these songs">
                <div class="m-filter-empty m-only" id="mFilterEmpty" role="status"></div>
            </div>
            {{-- Desktop (html.dv2) only: the song table's column labels --}}
            <div class="dv-pl-cols" id="dvPlCols" aria-hidden="true">
                <span class="dv-col-num">#</span>
                <span class="dv-col-title">Title</span>
                <span class="dv-col-album">Album</span>
                <span class="dv-col-dur"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></span>
            </div>
            <ul class="song-list" id="songList">
                @if (count($songs) === 0)
                <li class="song-list-empty">
                    <div class="song-list-empty-icon">&#9834;</div>
                    <div class="song-list-empty-text">This playlist is empty</div>
                    <div class="song-list-empty-sub">Search for songs to add, or bring some over from Spotify or YouTube.</div>
                    <div class="song-list-empty-actions">
                        <button class="song-list-empty-add" onclick="showAddSongModal()">+ Add songs</button>
                        <button class="song-list-empty-import" onclick="showSpotifyImportModal({ into: 'current' })">Import</button>
                    </div>
                </li>
                @endif
                @foreach ($songs as $index => $song)
                <li class="song-list-item {{ $index === $currentIndex ? 'active' : '' }}"
                    data-index="{{ $index }}"
                    data-src="{{ !empty($song['mp3_url']) ? 'mp3' : (!empty($song['youtube_id']) ? 'yt' : 'spotify') }}"
                    onclick="switchSong({{ $index }})">
                    <div class="song-list-vinyl">
                        @if (!empty($song['cover']))
                        <img class="song-list-cover" src="{{ $song['cover'] }}" alt="">
                        @else
                        <div class="song-list-cover song-list-cover-empty">&#9834;</div>
                        @endif
                    </div>
                    <div class="song-list-info">
                        <div class="song-list-title">{{ $song['title'] }}</div>
                        <div class="song-list-artist">{{ $song['artist'] }}</div>
                        <div class="song-list-playing-indicator">
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                    <span class="song-list-num">{{ str_pad($index + 1, 2, '0', STR_PAD_LEFT) }}</span>
                    <div class="song-actions">
                        <button class="song-send-btn" onclick="event.stopPropagation(); showSendMenu(this, {{ $index }})" title="Send to playlist">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="13" height="13">
                                <path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>
                            </svg>
                        </button>
                        <button class="song-delete-btn" onclick="event.stopPropagation(); deleteSong({{ $index }})" title="Remove song">&times;</button>
                    </div>
                </li>
                @endforeach
            </ul>
        </div>
