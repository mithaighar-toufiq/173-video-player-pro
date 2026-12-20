# #173 Video Player Pro (Advanced)

Built by MITHAIGHAR TOUFIQ

A custom HTML5 video player that runs fully offline. Open `index.html` by
double-clicking it (file:// works). No server, no CDN, no external fonts,
videos or libraries, and no external video URLs anywhere.

## Honest note about the demo

No video file is bundled with this project. The "Play generated demo" mode
streams an animated canvas (moving rings, a bouncing ball, orbiting dots and
a running demo clock) into the video element with `captureStream`. It is
labelled "GENERATED DEMO - canvas stream, not a video file" on screen at all
times. If the browser does not support `captureStream`, the player says so
plainly instead of pretending. Your own files play through local object
URLs and never leave your device.

## Features

- Add multiple video files at once (MP4, WebM, MOV and similar, validated
  by type, extension and size) into a playlist with play and remove per
  item, previous/next, auto-advance on end, and clear playlist with object
  URL cleanup.
- Generated demo mode through canvas `captureStream`, with an honest
  fallback message when unsupported.
- Custom controls: play/pause, seek bar with current and total time,
  back/forward 10 seconds, volume, mute, speed 0.5x to 2x, loop toggle,
  fullscreen and picture-in-picture (both guarded with clear messages when
  the browser does not support them).
- Keyboard shortcuts: Space or K play/pause, Left/Right seek, Up/Down
  volume, M mute, F fullscreen, L loop, N next, P previous. Shortcuts are
  ignored while typing in a field.
- Timestamp bookmarks with labels, saved in localStorage with the video
  name; jump to or remove any bookmark.
- Caption editor: timed lines (start, end, text) shown as an overlay over
  the video at the right moment, saved in localStorage, removable per line,
  and exportable as a standard SRT file.
- Volume, speed, loop and caption settings are remembered in localStorage.
- Playback errors (for example an unsupported codec) show a clear message
  instead of failing silently.

## Files

- `index.html` - page structure
- `style.css` - styling (dark cinema theme, red accent, responsive)
- `script.js` - all player logic, no dependencies
- `README.md` - this file

## Limits

- Which codecs play depends on the browser; MP4 and WebM are the safest.
  MKV/AVI often will not play even though they can be added to the list.
- The generated demo is a live stream, so it has no duration and cannot be
  seeked; the player labels it LIVE and says so when you try.
- Playlist files are local object URLs, so the playlist itself does not
  survive closing the page. Bookmarks and captions do survive.

Built by MITHAIGHAR TOUFIQ
