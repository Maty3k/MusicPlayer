    {{-- Desktop keyboard shortcuts (desktop step 10; html.dv2 only): "?"
         and the avatar menu open it (desktop.js desktopKeys). On a Mac the
         Ctrl keys read ⌘. --}}
    <div class="add-song-modal dv-keys-modal" id="dvKeysModal" role="dialog" aria-modal="true" aria-labelledby="dvKeysTitle">
        <div class="add-song-modal-backdrop" data-dv-keys-close></div>
        <div class="add-song-modal-panel dv-keys-panel">
            <button type="button" class="add-song-modal-close" data-dv-keys-close aria-label="Close">&times;</button>
            <div class="add-song-modal-header">
                <h2 class="add-song-modal-title" id="dvKeysTitle">Keyboard shortcuts</h2>
            </div>
            <p class="dv-keys-note">They work anywhere except while you type in a field.</p>
            <div class="dv-keys-cols">
                <div class="dv-keys-group">
                    <h3>Playback</h3>
                    <dl class="dv-keys-list">
                        <div><dt>Play or pause</dt><dd><kbd>Space</kbd></dd></div>
                        <div><dt>Next song</dt><dd><kbd class="dv-key-mod">Ctrl</kbd> <kbd>→</kbd></dd></div>
                        <div><dt>Previous song</dt><dd><kbd class="dv-key-mod">Ctrl</kbd> <kbd>←</kbd></dd></div>
                        <div><dt>Forward 5 seconds</dt><dd><kbd>Shift</kbd> <kbd>→</kbd></dd></div>
                        <div><dt>Back 5 seconds</dt><dd><kbd>Shift</kbd> <kbd>←</kbd></dd></div>
                        <div><dt>Volume up / down</dt><dd><kbd class="dv-key-mod">Ctrl</kbd> <kbd>↑</kbd> <kbd>↓</kbd></dd></div>
                        <div><dt>Mute</dt><dd><kbd>M</kbd></dd></div>
                        <div><dt>Like the song</dt><dd><kbd>L</kbd></dd></div>
                        <div><dt>Shuffle</dt><dd><kbd>S</kbd></dd></div>
                        <div><dt>Repeat</dt><dd><kbd>R</kbd></dd></div>
                    </dl>
                </div>
                <div class="dv-keys-group">
                    <h3>Go to</h3>
                    <dl class="dv-keys-list">
                        <div><dt>Search</dt><dd><kbd>/</kbd> or <kbd class="dv-key-mod">Ctrl</kbd> <kbd>K</kbd></dd></div>
                        <div><dt>Now Playing</dt><dd><kbd>N</kbd></dd></div>
                        <div><dt>Up next</dt><dd><kbd>Q</kbd></dd></div>
                        <div><dt>Lyrics</dt><dd><kbd>Y</kbd></dd></div>
                        <div><dt>Keyboard shortcuts</dt><dd><kbd>?</kbd></dd></div>
                        <div><dt>Close or go back</dt><dd><kbd>Esc</kbd></dd></div>
                    </dl>
                    <h3>In lists and menus</h3>
                    <dl class="dv-keys-list">
                        <div><dt>Move</dt><dd><kbd>↑</kbd> <kbd>↓</kbd></dd></div>
                        <div><dt>Play a song</dt><dd><kbd>Enter</kbd></dd></div>
                        <div><dt>Move a song</dt><dd><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd></dd></div>
                    </dl>
                </div>
            </div>
        </div>
    </div>
