# Air Beadwork

Draw beadwork **in the air** with your finger. A webcam tracks your hand, and a
bead grid overlaid on your live (mirrored) video fills in as you pinch and move —
making beadwork art hands-free.

Built with Vite + React and [MediaPipe Hands](https://developers.google.com/mediapipe)
for in-browser hand tracking (no server, nothing leaves your machine).

## Gestures

| Gesture | Action |
|---------|--------|
| **Pinch** (thumb + index) over the grid | Draw beads along your fingertip |
| **Hover** a colour on the right rail (~0.6s) | Pick that colour |
| **Hold an open palm** (~1s) | Toggle between pencil and eraser |
| Hover **SNAP / CLEAR / SOUND / TECH / − +** | Activate that control |

- **TECH** switches the grid between the **1-bead** aligned loom and the **3-bead**
  woven lattice (switching clears the canvas).
- **SNAP** saves the current beadwork (over the video frame) as a PNG.
- **− / +** change the grid density live.

### No webcam?

There's a full mouse fallback for testing: choose **Use mouse instead** on the
splash screen. Move = cursor, click/drag = pinch, `E` = eraser, `C` = clear.

## Run locally

```bash
npm install
npm run dev      # dev server (open the printed localhost URL)
npm run build    # production build into dist/
npm run preview  # preview the production build
```

> A webcam needs a secure context — `localhost` (dev) and HTTPS (deployed) both
> qualify. The hand-tracking model + WASM load from a CDN on first run, so the
> very first load on a fresh device pulls a few MB before tracking starts.

## How it works

A fingertip (or mouse) point is mapped into the grid plane, hit-tested to a bead
cell via the shared geometry engine, and painted into a `"col,row" → colour` map
that's redrawn each frame. See [`DESIGN_DECISIONS.md`](./DESIGN_DECISIONS.md) for
the full design history and locked decisions.

- `src/App.jsx` — render + gesture loop, UI rail, snapshot
- `src/lib/hands.js` — MediaPipe Hands wrapper (smoothing + pinch/palm detection)
- `src/lib/geometry.js` — bead lattice math
- `src/techniques/` — 1-bead and 3-bead technique definitions
