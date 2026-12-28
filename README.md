# Mirror Coach

A lightweight Chrome extension that gently nudges you to practice English **mirroring / shadowing** while watching YouTube — without turning your whole watch session into a classroom.

Instead of pausing after every single subtitle line, Mirror Coach waits quietly in the background, catches a natural English sentence every few minutes, and stops nudging once you hit your daily goal.

## Features

- **Active watch timer:** Counts only real watch time (skips ads, paused videos, and background tabs).
- **Natural phrase capture:** Never interrupts mid-sentence. Supports both standard and rolling auto-generated YouTube captions (CC), filters out `[Music]`, short filler words, and non-English lines.
- **Zero-friction practice overlay:** Renders inside `#movie_player` (works in normal, theater, and fullscreen mode) using an isolated Shadow DOM:
  - `R` — Replay the exact phrase (`1.0×`) and auto-pause at the end
  - `S` — Slow replay (`0.75×`, `0.8×`, or `0.85×`)
  - `Space` / `Enter` — Done & Continue (counts toward your daily goal and restores your original playback speed)
  - `Esc` / `X` — Skip without counting
  - **Mute video** — Silence nudges for the current video
- **Daily quota:** Defaults to **5 phrases / day** (configurable to `3`, `5`, `10`, or unlimited) and resets automatically at local midnight.
- **On-demand practice:** Press `Alt+M` or click **Catch next phrase** in the popup whenever you want to practice immediately.
- **Privacy first:** Requests only the `storage` permission. No accounts, no backend, no microphone access, no analytics.

## Installation

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this `mirror-coach` folder.
4. Open a YouTube video and make sure **English captions (CC)** are turned on.

If YouTube was already open before installing, reload the tab once.

## Project Structure

Site-specific player and caption logic is isolated under `src/adapters/` so Netflix and Prime Video can be added later without changing the core coaching engine.

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3 configuration (`storage` permission only). |
| `src/storage.js` | Settings and local daily quota persistence via `chrome.storage.local`. |
| `src/caption-buffer.js` | Merges standard and rolling captions, tracks timing, and filters clean English phrases. |
| `src/adapters/youtube.js` | YouTube `<video>`, ad detection, CC reading, fullscreen mount target, and SPA navigation. |
| `src/overlay.js` | Shadow DOM practice card, toast notifications, and keyboard shortcut handling. |
| `src/coach.js` | Core state machine (`IDLE` → `ARMED` → `COACHING` → `REPLAYING`). |
| `src/content.js` | Wires the adapter, overlay, coach, `Alt+M` shortcut, and popup messaging. |
| `popup/` | Extension popup UI for daily progress, interval/goal settings, and quick actions. |
| `tests/run-tests.js` | Zero-dependency Node.js unit test suite. |

## Running Tests

```bash
node tests/run-tests.js
```

## Roadmap

- Add `src/adapters/netflix.js` and `src/adapters/prime.js` using the same adapter contract.
- Optional local microphone recording (`MediaRecorder`) to compare your intonation right after the original clip.


## License

[MIT](LICENSE)
