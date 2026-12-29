        {{-- Desktop avatar menu (desktop step 9; html.dv2 only, display:none
             everywhere else): the top right of the page, whatever page shows.
             desktop.js (desktopAccount) opens it; Log out submits the phone
             You page's logout form. --}}
        <div class="dv-acct" id="dvAcct">
            <button type="button" class="dv-acct-btn" id="dvAcctBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="dvAcctMenu" aria-label="Account: {{ $acctDisplay }}" title="{{ $acctDisplay }}">
                <span class="m-avatar" aria-hidden="true">{{ $acctInitial }}</span>
            </button>
            <div class="dv-acct-pop" id="dvAcctPop" hidden>
                <div class="dv-acct-who">
                    <span class="m-avatar" aria-hidden="true">{{ $acctInitial }}</span>
                    <span class="dv-acct-id">
                        <b id="dvAcctName">{{ $acctName !== '' ? $acctName : 'Your account' }}</b>
                        <small id="dvAcctSub"@if ($acctSub === '') hidden @endif>{{ $acctSub }}</small>
                    </span>
                </div>
                <div class="dv-acct-menu" id="dvAcctMenu" role="menu" aria-label="Account">
                    <button type="button" role="menuitem" data-dv-acct="stats" aria-haspopup="dialog">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V13"/><path d="M10 20V6"/><path d="M16 20V10"/><path d="M3 20h18"/></svg>
                        <span>Your listening</span>
                    </button>
                    <button type="button" role="menuitem" data-dv-acct="bring" aria-haspopup="dialog">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>
                        <span>Bring your music over</span>
                    </button>
                    <div class="dv-acct-sep" role="separator"></div>
                    <div class="dv-acct-group" role="group" aria-label="Settings">
                        <div class="dv-acct-label" aria-hidden="true">Settings</div>
                        <button type="button" role="menuitem" data-dv-acct="playback" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>
                            <span>Playback</span>
                        </button>
                        <button type="button" role="menuitem" data-dv-acct="appearance" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg>
                            <span>Appearance</span>
                        </button>
                        @if ($cloudOn)
                        <button type="button" role="menuitem" data-dv-acct="source" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/></svg>
                            <span>Music source</span>
                        </button>
                        @endif
                        <button type="button" role="menuitem" data-dv-acct="account" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>
                            <span>Account</span>
                        </button>
                    </div>
                    <button type="button" role="menuitem" data-dv-acct="keys" aria-haspopup="dialog" aria-keyshortcuts="Shift+?">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h1M10.5 10h1M14.5 10h1M18 10h-.5M7 14h10"/></svg>
                        <span>Keyboard shortcuts</span>
                    </button>
                    {{-- Only while the browser offers to install (beforeinstallprompt) --}}
                    <button type="button" role="menuitem" data-dv-acct="install" hidden>
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 7.5v6M9.4 11.2 12 13.8l2.6-2.6M8 20.5h8"/></svg>
                        <span>Install the app</span>
                    </button>
                    <div class="dv-acct-sep" role="separator"></div>
                    <button type="button" role="menuitem" data-dv-acct="logout">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15"/></svg>
                        <span>Log out</span>
                    </button>
                </div>
            </div>
        </div>
