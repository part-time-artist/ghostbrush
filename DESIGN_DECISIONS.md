# Air Beadwork — Design Decisions (living doc)

A new tool: draw beadwork **in the air** with your finger via webcam. Sibling to
the main beadwork design tool in `../code`. This file is the single source of
truth; the chat is disposable.

## What it is (one line)
Wave/pinch your finger in front of a webcam → a bead grid overlaid on your live
(mirrored) video fills in live, making beadwork art "in the air".

## Locked decisions (grilled 2026-06-16)
1. **New standalone tool, reuses the grid engine.** Fresh app in `airwork
   beadwork`; imports/copies the technique + geometry + paint engine from
   `../code/src` (techniques, `lib/geometry.js`) so bead grid, shape and centres
   stay identical to the main tool. No risk to the main app.
2. **Goal = live art / fun experience.** Wow-factor and responsiveness come
   first (not artisan-chart production). Result is still snapshot-saveable.
3. **Pinch to draw.** Thumb+index pinch = "pen down"; beads fill along the
   fingertip path while pinched; release = stop. Continuous line along the path
   (reuse the main tool's paint-along idea, not single dabs).
4. **1-bead aligned grid** for v1 (straight rows/columns, full density, upright
   bead-shaped cells) — biggest, easiest targets for a jittery fingertip.
5. **Display: grid over mirrored webcam.** Live selfie-mirrored video fills the
   screen; the bead grid + a fingertip cursor are overlaid on top.
6. **Colour: pinch an on-screen palette.** A row of swatches; hover fingertip +
   pinch to select, then pinch-draw in that colour. Fully hands-free.
   - Default (not separately grilled): **what the fingertip hovers decides the
     pinch action** — pinch over palette = select colour; pinch over grid =
     draw. Same for on-screen buttons (Clear/Undo) = pinch to press.
7. **Grid density adjustable on screen.** A control changes bead count live
   (start around a coarse ~20×15 for easy hitting; let the user go finer).
8. **Snapshot to PNG.** A capture button/gesture saves the current beadwork as a
   PNG to keep/share. Keeps it light and fun.
9. **Erase = open-palm gesture.** Show an open palm → switch to erase mode;
   pinch-draw then removes beads. Plus an on-screen **Clear** button (pinchable)
   for a full reset.

## Defaults taken (no objection raised — change if wrong)
- **Stack: Vite + React 18**, matching `../code`, so the technique/geometry/paint
  engine imports cleanly and modern UI is available.
- **Tracking: MediaPipe Hands** (`@mediapipe/tasks-vision` `HandLandmarker`),
  in-browser, no server. **One hand**, **index fingertip** (landmark 8) drives
  the cursor; pinch = distance(thumb tip 4, index tip 8) below a threshold.
- **2D mapping only** — fingertip (x,y) in the camera frame maps to the grid
  plane; no depth/z used in v1.
- Cursor smoothing (EMA / one-euro) to tame fingertip jitter before hit-testing.
- Snapshot captures the beadwork (optionally over the video frame — TBD at build).

## Open / to tune at build (visual + feel, not blockers)
- Pinch threshold + open-palm detection robustness (lighting/hand-size dependent).
- Smoothing strength vs latency.
- Whether the snapshot includes the video background or grid-only.
- Mapping the camera aspect ratio to the grid aspect (letterbox vs stretch).

## Updates (2026-06-16, after first live test)
- **Frame-clear bug fixed:** the overlay canvas wasn't cleared each frame, so
  cursor rings + bead redraws stacked into trails. Added `clearRect` per frame.
- **Grid:** now a tidy CENTRED panel (margins, capped width ~4:3 of its height)
  instead of edge-to-edge. Default **28 cells wide**, max raised to **80**.
- **Two-hand roles (locked):** **LEFT hand = colour / toolbar**, **RIGHT hand =
  draw + erase**. Roles assigned by screen position in the mirrored view
  (right-most hand draws, left-most picks). One hand → it draws and can also use
  the toolbar; mouse = single pointer that does everything. `numHands: 2`;
  per-hand smoothing/pinch keyed by MediaPipe handedness label (identity), role
  decided by position (robust to handedness-label quirks). Open palm of the
  DRAWING hand toggles the eraser. Two cursors shown (purple = picker, colour =
  drawer).
- **Theme = black + pink + purple.** SUPERSEDED below.

## Control scheme reset (2026-06-16 — user: two-hand + pinch-select confusing)
Replaces the two-hand split and the pink/purple theme.
- **One hand for everything** (`numHands: 1`). Two-hand roles removed.
- **Pinch = draw** on the grid (unchanged — the part that worked).
- **Colour pick = HOVER-DWELL** ~0.65s over a colour button (no pinch). A white
  progress bar fills along the button; same dwell activates SNAP / CLEAR / − / +.
  Pinch was unreliable on small air targets — dwell replaces it for the rail.
- **Controls live in a vertical RAIL down the right edge** (big buttons): colour
  swatches + SNAP + CLEAR + density − [n] +. Grid fills the area left of the rail.
- **Erase = HOLD OPEN PALM ~1s** to toggle pencil↔eraser (a ring fills around the
  hand as feedback; must drop the palm before it can toggle again). Picking a
  colour also returns to pencil.
- **UI = black / white / grey only.** No gradient, no pink/purple chrome (bead
  swatches stay rich). Splash is plain black/white.
- Mouse fallback unchanged for testing (click rail = activate, drag grid = draw,
  E = eraser, C = clear).

## Smaller palette + status lights + iPad camera (2026-06-16)
- **Palette shrunk:** rail width 120→96, swatch max height 60→42 px.
- **Status as LIGHTS, not text** (top-left pill): light 1 = finger/hand —
  grey (no hand) → green (tracking) → bright green + halo (pinching); light 2 =
  tool — shows the active colour for pencil, white + black slash for eraser.
  The PENCIL/ERASER text and persistent gesture hint were removed (gestures are
  on the splash screen).
- **Run on the iPad itself** (its front camera, facing the user). Needs HTTPS:
  added `@vitejs/plugin-basic-ssl` (v1 line for Vite 5) + `server.host=true`,
  `https=true` in `vite.config.js`. Dev URL on the network:
  `https://<pc-lan-ip>:3001` (or next free port). Self-signed cert → accept the
  Safari warning. PC LAN IP at build time: 192.168.1.10.
- **Tracker GPU→CPU fallback** in `hands.js` (some iOS Safari builds reject GPU).

## iPad-as-webcam + satisfying feedback (2026-06-16)
- **iPad hosting dropped; iPad used only as a webcam.** Reverted vite.config to
  plain laptop localhost (port 3001, no https/host). Added a **camera-source
  dropdown** (`enumerateDevices`, top-centre) so the iPad webcam (via Camo /
  Iriun / EpocCam virtual-cam drivers) can be selected. Recommendation given:
  **stay on the laptop webcam** — a virtual-cam bridge adds latency that hurts a
  real-time air-drawing tool more than the iPad's image quality helps.
- **Satisfying feedback (locked enhancement):** beads **pop** (scale-in with
  `easeOutBack`, ~190ms) when placed; tracked via `animRef` (key→placement time).
  Plus a **soft sound**: ascending pentatonic blip on place, low thud on erase
  (Web Audio, throttled 45ms, audio ctx created on the start gesture). A **SOUND
  / MUTED** rail button toggles it. Snapshots render beads full-size (no mid-pop).

## 3-bead technique toggle (2026-06-18)
- **Technique is now switchable live** (relaxes locked decision #4, which stays
  the default). A **TECH** rail button (dwell or click) toggles **1-BEAD ↔
  3-BEAD**; the button shows the active technique.
- `threeBead.js` registered in `techniques/index.js` (was unused).
- `defineTechnique` now exposes each technique's resolved **`packX`/`packY`/
  `stagger`** so `computeGeo` sizes the grid per technique (1-bead packs
  1.235/1.273 aligned; 3-bead 1.296/0.875 brick-offset).
- `tech` is no longer a module const — held in `techRef` (synced from `techId`
  state) and read in the rAF loop. `drawBeads` now honours `tech.tiltFor(col,row)`
  (3-bead weave tilt) and skips non-lattice nodes via `tech.beadExists` (3-bead
  apex rows are half-density). Hit-testing already routes through `tech.beadAt`.
- **Switching technique clears the canvas** — the two lattices (stagger +
  density) aren't position-compatible, so a fresh start avoids stranded beads.

## Reuse map (from ../code)
- `src/techniques/{index,oneBead,defineTechnique}.js` + `src/lib/geometry.js` =
  grid math (`makeGeometry`, `centerFor`, `beadExists`, `beadAt`, `beadPath`).
- Paint seam in main app: pointer → doc point → `tech.beadAt(geo,x,y)` →
  paint into a `"col,row"→color` Map → draw. The webcam fingertip plugs into the
  exact same seam (fingertip → doc point → same paint/draw path).
