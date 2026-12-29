    {{-- Desktop side panel (desktop step 8): Up next and Lyrics on the right
         of the page, above the bar (html.dv2 only; display:none everywhere
         else). After the page and before the bar in the markup, so Tab goes
         sidebar, page, side panel, bar (desktop step 10). The bar's queue and lyrics buttons open it on their tab.
         desktop.js (desktopPanel) moves #queueBody in here on the desktop
         and the sleeve's lyrics (.sleeve-lyrics-zone) while the Lyrics tab
         shows and Now Playing doesn't. --}}
    <aside id="dvPanel" aria-label="Up next and lyrics" data-tab="queue">
        <div class="dv-panel-box">
            <div class="dv-panel-head">
                <div class="dv-panel-tabs" role="tablist" aria-label="Side panel">
                    <button type="button" role="tab" class="dv-panel-tab" id="dvPanelTabQueue" aria-controls="dvPanelQueue" aria-selected="true">Up next</button>
                    <button type="button" role="tab" class="dv-panel-tab" id="dvPanelTabLyrics" aria-controls="dvPanelLyrics" aria-selected="false" tabindex="-1">Lyrics</button>
                </div>
                <button type="button" class="dv-panel-close" id="dvPanelClose" aria-label="Close side panel" title="Close">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
                </button>
            </div>
            <div class="dv-panel-body" id="dvPanelQueue" role="tabpanel" aria-labelledby="dvPanelTabQueue" tabindex="-1"></div>
            <div class="dv-panel-body" id="dvPanelLyrics" role="tabpanel" aria-labelledby="dvPanelTabLyrics" tabindex="-1" hidden>
                <p class="dv-panel-note" id="dvPanelLyricsNote" hidden>The lyrics are on the Now Playing page.</p>
            </div>
        </div>
    </aside>
