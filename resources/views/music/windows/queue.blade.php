    {{-- Up-next queue — filled + opened by openQueueModal() --}}
    <div class="add-song-modal" id="queueModal" role="dialog" aria-modal="true" aria-labelledby="queueModalTitle">
        <div class="add-song-modal-backdrop" onclick="hideQueueModal()"></div>
        <div class="add-song-modal-panel queue-panel">
            <button type="button" class="add-song-modal-close" onclick="hideQueueModal()" aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 15l4 3-4 3"/><path d="M21 18h-6"/></svg></div>
                <h2 class="add-song-modal-title" id="queueModalTitle">Up next</h2>
            </div>
            <div id="queueBody"></div>
        </div>
    </div>
