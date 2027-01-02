# Testing by hand

What the [browser suites](tests/browser/README.md) can't check, because it
needs a real phone, a headset, a screen reader, another browser or real
sound. The suites run in Chrome, with stand-ins for YouTube, on every push;
what they check isn't repeated here.

A merge to `main` goes live, so before merging a change go through the part
it touches, and before a bigger release go through all of it. If something
here can be checked by a suite after all, add it there and delete the line.

You need an account with a playlist that has a few YouTube songs and at least
two uploaded MP3s. Open the site once with `?debug=1` to see what the media
keys do (`media key:` and `media keeper:` lines); `?debug=0` turns it off.

## Android phone (Chrome or Brave)

### Locked, and with a headset

- [ ] Play a YouTube song and lock the phone: the music goes on. The lock
  screen and the notification show our title and cover, with previous, play /
  pause and next. The same with an uploaded MP3, whose position also moves
  and can be dragged.
- [ ] Still locked: a song that ends is followed by the next one.
- [ ] Change songs twice from the lock screen: title and cover follow both
  times.
- [ ] Headset (AirPods or Bluetooth buttons): one press pauses and resumes,
  two skip to the next song, three go back. Try it with the screen on, and
  after it has been off for 5 minutes.
- [ ] Pause from the headset, wait a minute, resume: the same song goes on
  from there.
- [ ] Skip twice quickly from the headset: it moves two songs on, and neither
  starts over.
- [ ] Set the sleep timer to 15 minutes and lock the phone: the music fades
  out and stops on time.

### Fingers, keyboard and turning the phone

- [ ] With a thumb: scroll a long playlist, swipe the mini player sideways,
  drag Now Playing down, drag along the progress bar, drag a song to another
  place in Reorder songs. Each does only that; nothing else scrolls, opens or
  plays.
- [ ] The phone's own back closes one thing at a time (a song's menu, Now
  Playing, the playlist, the tab) and only leaves the app from Home.
- [ ] Type in Search and in a playlist's Find: the field stays in sight above
  the keyboard. Put the keyboard away with the phone's back: the tab bar and
  the mini player return.
- [ ] The login page: with the keyboard up, the button can still be reached.
- [ ] Turn the phone while a song plays, and back: the music goes on, and
  nothing hides under the camera or the rounded corners.
- [ ] A playlist's ⋯ → Share opens the phone's own share sheet, and the link
  opens for someone else.
- [ ] Add songs → From files on this phone opens the file picker and takes
  several MP3s. If the server has cover recognition, Snap a record cover
  opens the camera.

### Installed, and offline

- [ ] Install it (You → Install the app): the new icon opens without an
  address bar, on Home.
- [ ] Log out, close it and open it from the icon: dark from the first moment,
  no white flash.
- [ ] Save a playlist with uploaded songs for offline, turn on airplane mode,
  close the app completely and open it again: it starts, and those songs play.

### Full screen in a browser tab

- [ ] You → Full screen: the address bar, the browser's own toolbar, the clock
  and the gesture bar all go, and nothing sits under the camera.
- [ ] Open Now Playing there and go back: the first back only leaves full
  screen (Android does that on every site), the second closes Now Playing.
- [ ] Type in Search in full screen: the keyboard opens and the field stays in
  sight.
- [ ] Lock and unlock in full screen: it has ended, the music goes on, and the
  lock screen and headset still work.
- [ ] With Open in full screen on, go to another app and come back: the next
  tap hides the bars again and still does what you tapped.
- [ ] Pulling down at the top of Home doesn't reload the page.

## iPhone (Safari, and added to the Home Screen)

- [ ] Lock it with an MP3 playing: the music goes on, also into the next song.
  The lock screen shows title, artist and cover; its buttons and its position
  bar work.
- [ ] Lock it with a YouTube song playing: it stops (see the known limits).
  Unlock and press play: the same song goes on.
- [ ] Headset: play / pause works for every song, skipping for MP3s.
- [ ] Swipe from the left edge: goes back one thing at a time. Swipe from the
  right edge: nothing changes.
- [ ] The notch and the home indicator cover nothing: Now Playing's header,
  the mini player, the tab bar, the bottom of a sheet.
- [ ] Then the parts above on fingers, keyboard and turning, and on installed
  and offline (install it with Share → Add to Home Screen).

## Screen readers

The suites check names, roles, focus and contrast. Here, listen whether it
makes sense.

TalkBack or VoiceOver on a phone:

- [ ] Open Add songs, Settings and a song's ⋯: swiping stays inside, and
  closing puts you back on the button you came from.
- [ ] Now Playing and the You page say their name when they open, and swiping
  doesn't reach the page behind.
- [ ] Adding a song says "Added to …", or "Already in …".

VoiceOver or NVDA on a computer:

- [ ] The player bar's buttons say what they do and whether they're on
  ("Shuffle, toggle button, pressed"). The progress bar, volume and pitch
  read as sliders with a value.
- [ ] In the sidebar, the open playlist is read as the current one and the
  playing one as playing.
- [ ] Opening a playlist, Now Playing or a window says where you are. A
  playlist that can't load says so by itself.
- [ ] Typing in Search says how many songs were found, first in your library
  and then on YouTube.
- [ ] Menus read as menus, and a queued song's buttons name the song.

## Computer

- [ ] In Safari and in Firefox (the suites only run Chrome): Home, a playlist,
  Now Playing with lyrics, Search, the side panel, Settings and the avatar
  menu look right and work. `/` and Ctrl+K (⌘K on a Mac) open our Search,
  not the browser's.
- [ ] Listen: a YouTube song and an MP3 play, the pitch slider and Crackle can
  be heard, Crossfade blends two songs, and synced lyrics keep up with the
  singing.
- [ ] The keyboard's own media keys play, pause and skip.
- [ ] In Chrome or Edge, avatar → Install the app brings up the browser's own
  prompt. Once installed, the item is gone.
- [ ] A tablet or a touch laptop in the wide layout: everything can be reached
  without hovering, and the pitch slider and a song's handle can be dragged
  with a finger.
- [ ] Look: go through the five room themes and both lyrics sleeves, drag the
  window from wide to phone-narrow and back, and arrow through a playlist of a
  few hundred songs. Everything stays readable, nothing jumps, and it feels
  smooth.

## Bringing music from elsewhere

The weekly `youtube` check covers YouTube itself. These depend on other apps:

- [ ] Move a Spotify or Apple Music playlist to YouTube Music with one of the
  converters the app links to, and paste the link: it imports.
- [ ] On a Mac, select all songs of a playlist in the Music app, copy, and use
  Paste a list: titles and artists are matched, not times or albums.

## Known limits

- iPhone: YouTube songs stop when the screen locks, and a headset can't skip
  them. Safari suspends the video, and YouTube's player owns those controls.
  `PREFER_LOCAL_ON_PHONE` in `resources/js/script.js` would make phones play a
  song's MP3 when it has both; it stays off until MP3s pass everything above
  on both phones.
- Making or deleting a playlist loads the page again on a phone. The tab and
  an open playlist come back; Now Playing and sheets don't.
- Switching tabs on a phone closes the playlist that was open on the old one.
- The GIF maker works on a phone, but it's laid out for a computer.
