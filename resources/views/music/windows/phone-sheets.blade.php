    {{-- Phone: the playlist screen's ⋯ (everything about the playlist on
         screen, which is always the active one). Opened and registered for
         back by the phone shell in phone.js; rows it can't use are hidden. --}}
    <div class="add-song-modal m-menu-sheet" id="mPlaylistSheet" role="dialog" aria-modal="true" aria-labelledby="mPlaylistSheetTitle">
        <div class="add-song-modal-backdrop" data-m-pl-close></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" data-m-pl-close aria-label="Close">&times;</button>
            <h2 class="m-sheet-title" id="mPlaylistSheetTitle">Playlist</h2>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="add">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>
                <span class="m-sheet-text"><b>Add songs</b></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="import">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                <span class="m-sheet-text"><b>Import into this playlist</b><small id="mPlSheetImportSub">{{ $spotifyOn ? 'From a Spotify or YouTube link, or a list' : 'From a YouTube link, or a list' }}</small></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="reorder">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16"/><path d="m4 7 3-3 3 3"/><path d="M17 20V4"/><path d="m14 17 3 3 3-3"/></svg></span>
                <span class="m-sheet-text"><b>Reorder songs</b></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="edit">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></span>
                <span class="m-sheet-text"><b>Edit details</b><small id="mPlSheetEditSub">Name, colour and cover</small></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="share" data-keeps-gesture>
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/><path d="M5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12"/></svg></span>
                <span class="m-sheet-text"><b>Share</b><small id="mPlSheetShareSub">A link anyone can open</small></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="queue">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/></svg></span>
                <span class="m-sheet-text"><b>Up next</b><small id="mPlSheetQueueSub">Nothing queued</small></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact" data-m-pl="offline">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v8"/><path d="m8.5 12 3.5 3.5 3.5-3.5"/></svg></span>
                <span class="m-sheet-text"><b>Save for offline</b><small id="mPlSheetOfflineSub">Keep the uploaded songs on this phone</small></span>
            </button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sheet-danger" data-m-pl="delete">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/></svg></span>
                <span class="m-sheet-text"><b>Delete playlist</b></span>
            </button>
        </div>
    </div>
    {{-- Phone Search: add a song found on YouTube to one of your playlists.
         Rows are filled by phone.js when it opens. --}}
    <div class="add-song-modal m-menu-sheet" id="mAddToSheet" role="dialog" aria-modal="true" aria-labelledby="mAddToTitle">
        <div class="add-song-modal-backdrop" data-m-addto-close></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" data-m-addto-close aria-label="Close">&times;</button>
            <h2 class="m-sheet-title" id="mAddToTitle">Add to playlist</h2>
            <p class="m-sleep-status m-addto-song"></p>
            <div class="m-addto-list"></div>
        </div>
    </div>
    {{-- Phone: how to install the app when the browser offers no prompt.
         Opened and registered for back by the phone shell in phone.js. --}}
    <div class="add-song-modal m-menu-sheet" id="mInstallSheet" role="dialog" aria-modal="true" aria-labelledby="mInstallSheetTitle">
        <div class="add-song-modal-backdrop" data-m-install-close></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" data-m-install-close aria-label="Close">&times;</button>
            <h2 class="m-sheet-title" id="mInstallSheetTitle">Install the app</h2>
            <p class="m-sleep-status">Installed, it opens from its own icon without the browser's address bar and toolbar.</p>
            <ol class="m-install-steps" id="mInstallSteps">
                <li>Open the browser menu <b>⋮</b>.</li>
                <li>Tap <b>Install app</b>, or <b>Add to Home screen</b> and then <b>Install</b>.</li>
                <li>Open Music from the new icon. You can remove the old one.</li>
            </ol>
            {{-- Brave on iPhone has no Add to Home Screen (phone.js shows this there) --}}
            <p class="m-sleep-status" id="mInstallBrave" hidden>Brave can't add apps to the Home Screen. Open <b>{{ request()->getHttpHost() }}</b> in Safari, then:</p>
            <ol class="m-install-steps" id="mInstallStepsIos" hidden>
                <li>In <b>Safari</b>, tap <b>⋯</b> (or <b>Share</b>) next to the address bar, then <b>Share</b>.</li>
                <li>Scroll to <b>Add to Home Screen</b>, keep <b>Open as Web App</b> on, and tap <b>Add</b>.</li>
                <li>Open Music from the new icon.</li>
                <li>The app keeps its own data: log in there, then download your songs again.</li>
            </ol>
        </div>
    </div>
    {{-- Phone: Now Playing's sleep timer (the same timer as desktop's coaster
         and Settings). Opened and registered for back by phone.js. --}}
    <div class="add-song-modal m-menu-sheet" id="mSleepSheet" role="dialog" aria-modal="true" aria-labelledby="mSleepSheetTitle">
        <div class="add-song-modal-backdrop" data-m-sleep-close></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" data-m-sleep-close aria-label="Close">&times;</button>
            <h2 class="m-sheet-title" id="mSleepSheetTitle">Sleep timer</h2>
            <p class="m-sleep-status" id="mSleepStatus">Fades the music out and pauses.</p>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="15"><span class="m-sheet-text"><b>15 minutes</b></span></button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="30"><span class="m-sheet-text"><b>30 minutes</b></span></button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="45"><span class="m-sheet-text"><b>45 minutes</b></span></button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="60"><span class="m-sheet-text"><b>1 hour</b></span></button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="end"><span class="m-sheet-text"><b>End of this song</b></span></button>
            <button type="button" class="m-sheet-row m-sheet-compact m-sleep-opt" data-m-sleep="0" id="mSleepOff"><span class="m-sheet-text"><b>Turn off</b></span></button>
        </div>
    </div>
    {{-- Phone: the Library "+" (a new playlist, or bring one over). Opened
         and registered for back by the phone shell in phone.js. --}}
    <div class="add-song-modal m-menu-sheet" id="mAddSheet" role="dialog" aria-modal="true" aria-labelledby="mAddSheetTitle">
        <div class="add-song-modal-backdrop" data-m-add-close></div>
        <div class="add-song-modal-panel">
            <button type="button" class="add-song-modal-close" data-m-add-close aria-label="Close">&times;</button>
            <h2 class="m-sheet-title" id="mAddSheetTitle">Add to your library</h2>
            <button type="button" class="m-sheet-row" data-m-add="playlist">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M18 14v6M15 17h6"/></svg></span>
                <span class="m-sheet-text"><b>New playlist</b><small>Start one and fill it up</small></span>
            </button>
            <button type="button" class="m-sheet-row" data-m-add="songs">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg></span>
                <span class="m-sheet-text"><b>Add songs</b><small>Search, a link, or files on this phone</small></span>
            </button>
            <button type="button" class="m-sheet-row" data-m-add="import">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></span>
                <span class="m-sheet-text"><b>Import a playlist</b><small>{{ $spotifyOn ? 'Spotify, YouTube or a pasted list' : 'A YouTube link or a pasted list' }}</small></span>
            </button>
            <button type="button" class="m-sheet-row" data-m-add="bring" aria-haspopup="dialog">
                <span class="m-sheet-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg></span>
                <span class="m-sheet-text"><b>Bring your music over</b><small>From Spotify, Apple Music, YouTube or files</small></span>
            </button>
        </div>
    </div>
