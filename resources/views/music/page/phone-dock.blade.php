    <!-- Mobile dock: persistent bottom transport (phones only; .m-only is
         display:none outside the mobile media query). The .song-title /
         .song-artist spans ride setNowPlayingText's querySelectorAll fan-out,
         so every track change updates the dock with no extra wiring. -->
    <div role="region" aria-label="Player">
        <div id="mDock" class="m-only" role="toolbar" aria-label="Playback">
            <div id="mDockProgress"></div>
            <button type="button" id="mDockInfo">
                <span id="mDockArtWrap">
                    @if (!empty($current['cover']))
                    <img id="mDockArt" src="{{ $current['cover'] }}" alt="">
                    @else
                    <img id="mDockArt" src="" alt="" style="display:none;">
                    @endif
                    <span class="m-dock-hole"></span>
                </span>
                <span class="m-dock-meta">
                    <span class="song-title">{{ $current['title'] ?? 'Nothing playing' }}</span>
                    <span class="song-artist">{{ $current['artist'] ?? '' }}</span>
                </span>
            </button>
            <button type="button" id="mDockPlay" aria-label="Play or pause">
                <span class="m-ic-play"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.4 5.6a1.1 1.1 0 0 1 1.68-.94l9.6 6.4a1.1 1.1 0 0 1 0 1.88l-9.6 6.4a1.1 1.1 0 0 1-1.68-.94z"/></svg></span><span class="m-ic-pause"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><rect x="6.6" y="5" width="3.6" height="14" rx="1.5"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.5"/></svg></span>
            </button>
            <button type="button" id="mDockNext" aria-label="Next">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M5.4 6.3a1.1 1.1 0 0 1 1.7-.93l8 5.7a1.1 1.1 0 0 1 0 1.86l-8 5.7a1.1 1.1 0 0 1-1.7-.93z"/><rect x="16.6" y="5.4" width="2.4" height="13.2" rx="1.1"/></svg>
            </button>
        </div>
    </div>
