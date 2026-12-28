    <!-- Member Welcome: the one page-load right after instant signup. The
         PIN is only ever visible here, so there's no backdrop-dismiss. It is
         the setup's first step for a member: its button goes on into the
         setup wizard (#setupWizard) at "Where's your music now?" (in the
         app, into its first-run playlist wizard; script.js sets the chip's
         step count for each). -->
    <div class="add-song-modal" id="memberWelcomeModal">
        <div class="add-song-modal-backdrop"></div>
        <div class="add-song-modal-panel">
            <div class="add-song-modal-header">
                <div class="add-song-modal-icon">&#127911;</div>
                <h2 class="add-song-modal-title">Welcome to the club</h2>
            </div>
            <div class="wizard-step-chip" id="memberWelcomeStep">Step 1 of 3 &middot; Your member card</div>
            <div class="member-card">
                <div class="member-card-label">Music Player &middot; Member card</div>
                <div class="member-card-number" id="memberCardNumber">{{ session('member_card')['number'] }}</div>
                <div class="member-card-pin">PIN <span id="memberCardPin">{{ session('member_card')['pin'] }}</span></div>
                <button type="button" class="member-card-copy" onclick="copyMemberCard(this)">Copy card details</button>
            </div>
            <ul class="member-card-notes">
                <li>Your number and PIN get you back in. They're what the login page asks for.</li>
                <li>The PIN is shown only this once, so save it somewhere safe.</li>
                <li>You can attach an email later in Settings.</li>
            </ul>
            <div class="add-song-form-group">
                <label for="memberWelcomeName">What should we call you?</label>
                <input type="text" id="memberWelcomeName" maxlength="100" placeholder="Your name" autocomplete="name">
            </div>
            <div class="add-song-modal-buttons">
                <button type="button" class="add-song-btn-save" id="memberWelcomeContinue" onclick="finishMemberWelcome()">Continue &rarr;</button>
            </div>
        </div>
    </div>
