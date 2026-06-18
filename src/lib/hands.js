// MediaPipe Hands wrapper. Loads the HandLandmarker once, then per video frame
// returns up to TWO smoothed hand states the app can use:
//   [{ key, x, y, pinch, palm }, ...]   (x,y NORMALISED 0..1 in image space)
// `key` is MediaPipe's handedness label ('Left'/'Right') — a stable per-hand
// identity used to keep each hand's smoothing + pinch hysteresis separate. The
// app decides ROLE (colour vs draw) by screen position, not by this label, so
// handedness-model quirks don't matter.
//
// Landmarks used (21-point hand model):
//   4 = thumb tip   8 = index tip   0 = wrist   9 = middle MCP
//   6/10/14/18 = index/middle/ring/pinky PIP    12/16/20 = their tips
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export async function createHandTracker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_CDN)
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numHands: 1,
  })
  // Prefer the GPU delegate; fall back to CPU (some iOS Safari builds reject GPU).
  let landmarker
  try {
    landmarker = await HandLandmarker.createFromOptions(vision, opts('GPU'))
  } catch (e) {
    landmarker = await HandLandmarker.createFromOptions(vision, opts('CPU'))
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  // per-hand smoothing + pinch state, keyed by MediaPipe handedness label
  const state = new Map() // key -> { sx, sy, primed, pinch }

  function detect(video, tsMs) {
    let res
    try {
      res = landmarker.detectForVideo(video, tsMs)
    } catch (e) {
      return []
    }
    const lms = (res && res.landmarks) || []
    const handed = (res && res.handednesses) || []
    const out = []
    const seen = new Set()
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i]
      const label = (handed[i] && handed[i][0] && handed[i][0].categoryName) || `h${i}`
      // if both hands share a label this frame, keep them distinct
      const k = seen.has(label) ? `${label}#${i}` : label
      seen.add(k)

      let st = state.get(k)
      if (!st) st = { sx: lm[8].x, sy: lm[8].y, primed: false, pinch: false }
      const alpha = 0.5
      if (!st.primed) { st.sx = lm[8].x; st.sy = lm[8].y; st.primed = true }
      else { st.sx += alpha * (lm[8].x - st.sx); st.sy += alpha * (lm[8].y - st.sy) }

      const handScale = dist(lm[0], lm[9]) || 0.0001
      const pinchRatio = dist(lm[4], lm[8]) / handScale
      if (st.pinch) { if (pinchRatio > 0.7) st.pinch = false }
      else { if (pinchRatio < 0.45) st.pinch = true }

      const palm = !st.pinch && fingersExtended(lm) >= 4
      state.set(k, st)
      out.push({ key: k, x: st.sx, y: st.sy, pinch: st.pinch, palm })
    }
    // drop state for hands no longer visible
    for (const k of [...state.keys()]) if (!seen.has(k)) state.delete(k)
    return out
  }

  function close() {
    try { landmarker.close() } catch (e) {}
  }

  return { detect, close }
}

function fingersExtended(lm) {
  const wrist = lm[0]
  const pairs = [[8, 6], [12, 10], [16, 14], [20, 18]]
  let n = 0
  for (const [tip, pip] of pairs) {
    const dTip = Math.hypot(lm[tip].x - wrist.x, lm[tip].y - wrist.y)
    const dPip = Math.hypot(lm[pip].x - wrist.x, lm[pip].y - wrist.y)
    if (dTip > dPip * 1.15) n++
  }
  return n
}
