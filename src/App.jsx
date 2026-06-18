import React, { useEffect, useRef, useState } from 'react'
import { getTechnique, DEFAULT_TECHNIQUE, TECHNIQUES } from './techniques'
import { createHandTracker } from './lib/hands'

// ---- Air Beadwork ---------------------------------------------------------
// Draw beadwork in the air on a 1-bead grid overlaid on your mirrored webcam.
// One hand:
//   • PINCH (thumb+index) over the grid = draw beads along your fingertip.
//   • HOVER a colour button (right rail) for ~0.6s = pick that colour (no pinch).
//   • HOLD an OPEN PALM for ~1s = switch between pencil and eraser.
// UI is black/white only (locked 2026-06-16). See DESIGN_DECISIONS.md.
// The TECH rail button toggles between the 1-bead aligned grid and the 3-bead
// weave; the active technique drives geometry, hit-testing and bead tilt.

const shortTechLabel = (id) => (id === '3bead' ? '3-BEAD' : '1-BEAD')

// Rich bead colours (chrome stays monochrome — only these swatches are colourful).
const PALETTE = [
  '#FFFFFF', '#111111', '#F3CEDE', '#FF3D8B', '#E5484D',
  '#F2A900', '#D8DA5F', '#2BB673', '#8BBEDD', '#4A3772',
]

const RAIL_W = 96        // right control rail width (CSS px)
const DWELL_MS = 650     // hover time to select a button
const PALM_MS = 1000     // open-palm hold to toggle the eraser
const DRAW_SCALE = 1.15  // filled beads draw slightly enlarged, like real fabric
const BEAD_RATIO = 1.25  // h/w (4:5 bead)
const MIN_COLS = 8
const MAX_COLS = 80
const POP_MS = 190        // bead "pop" (scale-in) duration
const SOUND_MIN_MS = 45   // min gap between blips (throttle a fast stroke)
const PENTA = [0, 2, 4, 7, 9, 12] // pentatonic steps → pleasant ascending runs

const key = (c, r) => `${c},${r}`
const dwellId = (it) => (it.kind === 'swatch' ? `sw:${it.color}` : it.kind)

export default function App() {
  const [status, setStatus] = useState('idle') // idle | loading | ready | error
  const [err, setErr] = useState('')
  const [erase, setErase] = useState(false)
  const [activeColor, setActiveColor] = useState(PALETTE[2])
  const [cols, setCols] = useState(28)
  const [devices, setDevices] = useState([]) // available video inputs (incl. the iPad webcam)
  const [deviceId, setDeviceId] = useState('')
  const [soundOn, setSoundOn] = useState(true)
  const [techId, setTechId] = useState(DEFAULT_TECHNIQUE)

  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const trackerRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(0)

  // live state read inside the rAF loop (refs avoid stale closures)
  const beadsRef = useRef(new Map())   // "col,row" -> color
  const colorRef = useRef(activeColor)
  const eraseRef = useRef(false)
  const colsRef = useRef(cols)
  const geoRef = useRef(null)
  const cursorRef = useRef({ x: 0, y: 0, visible: false, pinch: false })
  const drawingRef = useRef(false)
  const lastPtRef = useRef(null)
  const drawPressedWasRef = useRef(false)
  const mouseWasRef = useRef(false)
  const dwellRef = useRef({ id: null, start: 0, consumed: false, item: null })
  const palmRef = useRef({ start: 0, armed: true })
  const palmProgRef = useRef(0)
  const mouseRef = useRef({ x: 0, y: 0, down: false, ts: -9999 })
  const flashRef = useRef({ text: '', until: 0 })
  const animRef = useRef(new Map())    // "col,row" -> placement time (drives the pop)
  const soundRef = useRef(true)
  const techRef = useRef(getTechnique(DEFAULT_TECHNIQUE)) // active technique (read in the rAF loop)
  const audioRef = useRef(null)        // AudioContext (created on the start gesture)
  const soundStepRef = useRef({ last: 0, idx: 0, lastNote: 0 })

  useEffect(() => { colorRef.current = activeColor }, [activeColor])
  useEffect(() => { eraseRef.current = erase }, [erase])
  useEffect(() => { colsRef.current = cols }, [cols])
  useEffect(() => { soundRef.current = soundOn }, [soundOn])
  useEffect(() => { techRef.current = getTechnique(techId) }, [techId])

  // create/resume the audio engine — must happen inside a user gesture
  function ensureAudio() {
    try {
      if (!audioRef.current) audioRef.current = new (window.AudioContext || window.webkitAudioContext)()
      if (audioRef.current.state === 'suspended') audioRef.current.resume()
    } catch (e) {}
  }
  // short, pleasant blip: ascending pentatonic for placement, low thud for erase
  function playSound(kind) {
    if (!soundRef.current) return
    const ctx = audioRef.current
    if (!ctx) return
    const tnow = performance.now()
    const st = soundStepRef.current
    if (tnow - st.last < SOUND_MIN_MS) return
    st.last = tnow
    let freq
    if (kind === 'erase') {
      freq = 170
    } else {
      st.idx = tnow - st.lastNote > 500 ? 0 : (st.idx + 1) % PENTA.length // reset run after a pause
      st.lastNote = tnow
      freq = 392 * Math.pow(2, PENTA[st.idx] / 12) // G4 base
    }
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = kind === 'erase' ? 'sine' : 'triangle'
    osc.frequency.value = freq
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(kind === 'erase' ? 0.07 : 0.13, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15)
    osc.connect(g); g.connect(ctx.destination)
    osc.start(t); osc.stop(t + 0.17)
  }

  // ---- camera handling ----
  // Open (or re-open) the webcam. `id` picks a specific device — e.g. the iPad
  // exposed as a webcam by Camo / Iriun / EpocCam; no id = the system default.
  async function openStream(id) {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop())
    const video = id
      ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false })
    streamRef.current = stream
    const v = videoRef.current
    v.srcObject = stream
    await v.play()
    const s = stream.getVideoTracks()[0].getSettings()
    if (s.deviceId) setDeviceId(s.deviceId)
  }
  async function refreshDevices() {
    const list = await navigator.mediaDevices.enumerateDevices()
    setDevices(list.filter((d) => d.kind === 'videoinput'))
  }
  const onPickCamera = async (e) => {
    try { await openStream(e.target.value); await refreshDevices() }
    catch (err) { console.error(err); setErr(String(err && err.message ? err.message : err)) }
  }

  // ---- boot: camera + model (needs a user gesture) ----
  const start = async () => {
    setErr('')
    setStatus('loading')
    try {
      ensureAudio()
      await openStream() // default camera first (labels are only available after permission)
      await refreshDevices()
      trackerRef.current = await createHandTracker()
      setStatus('ready')
    } catch (e) {
      console.error(e)
      setErr(String(e && e.message ? e.message : e))
      setStatus('error')
    }
  }
  const startMouseOnly = () => { ensureAudio(); setErr(''); setStatus('ready') }

  // ---- the render + gesture loop ----
  useEffect(() => {
    if (status !== 'ready') return
    let alive = true

    const loop = () => {
      if (!alive) return
      rafRef.current = requestAnimationFrame(loop)
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      const W = canvas.clientWidth
      const H = canvas.clientHeight
      const DPR = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(W * DPR) || canvas.height !== Math.round(H * DPR)) {
        canvas.width = Math.round(W * DPR)
        canvas.height = Math.round(H * DPR)
      }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0)
      ctx.clearRect(0, 0, W, H) // wipe last frame — overlay is transparent over the video

      const geoInfo = computeGeo(W, H, colsRef.current)
      geoRef.current = geoInfo

      // resolve a single pointer (mouse if used recently, else the hand)
      const now = performance.now()
      const usingMouse = now - mouseRef.current.ts < 1500
      let cx = 0, cy = 0, visible = false, pinch = false, palm = false
      if (usingMouse) {
        cx = mouseRef.current.x; cy = mouseRef.current.y
        pinch = mouseRef.current.down; visible = true
      } else if (trackerRef.current && videoRef.current && videoRef.current.readyState >= 2) {
        const arr = trackerRef.current.detect(videoRef.current, now)
        if (arr[0]) {
          cx = (1 - arr[0].x) * W // mirror x for the selfie display
          cy = arr[0].y * H
          pinch = arr[0].pinch
          palm = arr[0].palm
          visible = true
        }
      }
      cursorRef.current = { x: cx, y: cy, visible, pinch }
      const overRail = cx >= W - RAIL_W

      if (usingMouse) {
        handleMouse(cx, cy, pinch, overRail, geoInfo)
        palmProgRef.current = 0
      } else if (visible) {
        handlePalmHold(palm, now)
        palmProgRef.current = palm && palmRef.current.start ? Math.min(1, (now - palmRef.current.start) / PALM_MS) : 0
        // dwell-select only when calmly hovering the rail (not drawing, not palm)
        if (!pinch && !palm && overRail) handleDwell(hitRail(cx, cy, W, H), now)
        else resetDwell()
        // draw only when pinching over the grid
        handleDraw(cx, cy, pinch && !overRail && !palm, geoInfo)
      } else {
        resetDwell(); palmProgRef.current = 0
        palmRef.current.start = 0; palmRef.current.armed = true
        drawingRef.current = false; lastPtRef.current = null
      }

      drawBeads(ctx, geoInfo, true)
      drawUI(ctx, W, H, now)
    }

    rafRef.current = requestAnimationFrame(loop)
    return () => { alive = false; cancelAnimationFrame(rafRef.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  useEffect(() => () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop())
    if (trackerRef.current) trackerRef.current.close()
  }, [])

  // ---- geometry: a centred grid panel filling the area left of the rail ----
  function computeGeo(W, H, nCols) {
    const margin = 24
    const areaX = margin
    const availW = Math.max(40, (W - RAIL_W) - margin * 2)
    const areaY = margin
    const availH = Math.max(40, H - margin * 2)
    const tc = techRef.current
    const boxW = Math.min(availW, availH * 1.35)
    const Bw = boxW / (1.5 + tc.packX * (nCols - 1))
    const Bh = Bw * BEAD_RATIO
    const Py = tc.packY * Bh
    const rows = Math.max(1, Math.floor((availH - Bh * 1.5) / Py) + 1)
    const geo = tc.makeGeometry({ Bw, Bh, cols: nCols, rows })
    const gx = areaX + (availW - geo.width) / 2
    const gy = areaY + (availH - geo.height) / 2
    return { geo, gx, gy, rows, cols: nCols }
  }

  // ---- gesture handlers ----
  function handleDraw(cx, cy, pressed, geoInfo) {
    const was = drawPressedWasRef.current
    drawPressedWasRef.current = pressed
    if (pressed && !was) {
      drawingRef.current = true
      lastPtRef.current = { x: cx, y: cy }
      paintAt(cx, cy, geoInfo)
      return
    }
    if (pressed && drawingRef.current) {
      paintAlong(lastPtRef.current || { x: cx, y: cy }, { x: cx, y: cy }, geoInfo)
      lastPtRef.current = { x: cx, y: cy }
      return
    }
    if (!pressed && was) { drawingRef.current = false; lastPtRef.current = null }
  }

  function handleMouse(cx, cy, pressed, overRail, geoInfo) {
    const was = mouseWasRef.current
    mouseWasRef.current = pressed
    if (overRail) {
      if (pressed && !was) { const hit = hitRail(cx, cy, canvasRef.current.clientWidth, canvasRef.current.clientHeight); if (hit) doAction(hit) }
      drawingRef.current = false; lastPtRef.current = null; drawPressedWasRef.current = false
      return
    }
    handleDraw(cx, cy, pressed, geoInfo)
  }

  // hover a rail button for DWELL_MS → activate it (once per dwell)
  function handleDwell(item, now) {
    const d = dwellRef.current
    if (!item) { resetDwell(); return }
    const id = dwellId(item)
    if (d.id !== id) { d.id = id; d.start = now; d.consumed = false; d.item = item; return }
    if (d.consumed) return
    if (now - d.start >= DWELL_MS) { doAction(item); d.consumed = true; flash(label(item)) }
  }
  function resetDwell() { const d = dwellRef.current; d.id = null; d.start = 0; d.consumed = false; d.item = null }

  // hold an open palm for PALM_MS → toggle pencil/eraser (once per palm)
  function handlePalmHold(palm, now) {
    const p = palmRef.current
    if (palm) {
      if (!p.start) p.start = now
      else if (p.armed && now - p.start >= PALM_MS) {
        const next = !eraseRef.current
        eraseRef.current = next; setErase(next)
        p.armed = false
        flash(next ? 'ERASER' : 'PENCIL')
      }
    } else { p.start = 0; p.armed = true }
  }

  function paintAt(cx, cy, geoInfo) {
    const { geo, gx, gy } = geoInfo
    const cell = techRef.current.beadAt(geo, cx - gx, cy - gy)
    if (!cell) return
    const k = key(cell.col, cell.row)
    if (eraseRef.current) {
      if (beadsRef.current.has(k)) { beadsRef.current.delete(k); animRef.current.delete(k); playSound('erase') }
    } else if (beadsRef.current.get(k) !== colorRef.current) {
      beadsRef.current.set(k, colorRef.current)
      animRef.current.set(k, performance.now()) // trigger the pop
      playSound('place')
    }
  }
  function paintAlong(a, b, geoInfo) {
    const step = Math.max(2, geoInfo.geo.Bw * 0.5)
    const dist = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.max(1, Math.ceil(dist / step))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      paintAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, geoInfo)
    }
  }

  function doAction(it) {
    if (it.kind === 'swatch') {
      setActiveColor(it.color); colorRef.current = it.color
      if (eraseRef.current) { setErase(false); eraseRef.current = false } // picking a colour returns to pencil
    } else if (it.kind === 'clear') { beadsRef.current = new Map(); animRef.current = new Map() }
    else if (it.kind === 'snap') snapshot()
    else if (it.kind === 'sound') setSoundOn((v) => { soundRef.current = !v; flash(!v ? 'SOUND ON' : 'SOUND OFF'); return !v })
    else if (it.kind === 'tech') {
      // switching technique changes the lattice (stagger + density) so existing
      // beads no longer map cleanly — clear to start fresh on the new grid.
      const next = techRef.current.id === '3bead' ? '1bead' : '3bead'
      techRef.current = getTechnique(next); setTechId(next)
      beadsRef.current = new Map(); animRef.current = new Map()
    }
    else if (it.kind === 'dminus') setCols((c) => { const v = Math.max(MIN_COLS, c - 2); colsRef.current = v; return v })
    else if (it.kind === 'dplus') setCols((c) => { const v = Math.min(MAX_COLS, c + 2); colsRef.current = v; return v })
  }
  function flash(text) { flashRef.current = { text, until: performance.now() + 900 } }
  function label(it) {
    return it.kind === 'swatch' ? 'COLOUR'
      : it.kind === 'clear' ? 'CLEARED'
      : it.kind === 'snap' ? 'SAVED PNG'
      : it.kind === 'tech' ? shortTechLabel(techRef.current.id)
      : it.kind === 'dminus' || it.kind === 'dplus' ? `${colsRef.current} WIDE` : ''
  }

  // ---- right rail layout + hit-testing ----
  function buildRail(W, H) {
    const items = []
    const ix = (W - RAIL_W) + 14
    const iw = RAIL_W - 28
    const top = 16
    const bottom = H - 14
    const gap = 7
    const ub = 38 // utility button height
    const utilTop = bottom - (ub * 5 + gap * 4)
    const n = PALETTE.length
    const areaH = (utilTop - gap) - top
    const sh = Math.min(42, Math.max(18, areaH / n - gap))
    let y = top
    for (const color of PALETTE) { items.push({ kind: 'swatch', color, rect: [ix, y, iw, sh] }); y += sh + gap }
    let uy = utilTop
    items.push({ kind: 'snap', rect: [ix, uy, iw, ub] }); uy += ub + gap
    items.push({ kind: 'clear', rect: [ix, uy, iw, ub] }); uy += ub + gap
    items.push({ kind: 'sound', rect: [ix, uy, iw, ub] }); uy += ub + gap
    items.push({ kind: 'tech', rect: [ix, uy, iw, ub] }); uy += ub + gap
    const dw = 26
    items.push({ kind: 'dminus', rect: [ix, uy, dw, ub] })
    items.push({ kind: 'dlabel', rect: [ix + dw, uy, iw - dw * 2, ub] })
    items.push({ kind: 'dplus', rect: [ix + iw - dw, uy, dw, ub] })
    return items
  }
  function hitRail(cx, cy, W, H) {
    if (cx < W - RAIL_W) return null
    for (const it of buildRail(W, H)) {
      if (it.kind === 'dlabel') continue
      const [rx, ry, rw, rh] = it.rect
      if (cx >= rx && cx <= rx + rw && cy >= ry && cy <= ry + rh) return it
    }
    return null
  }

  // ---- drawing ----
  function drawBeads(ctx, geoInfo, withOutlines, animate = true) {
    const { geo, gx, gy, rows, cols: nc } = geoInfo
    const tc = techRef.current
    ctx.save()
    ctx.translate(gx, gy)
    const dw = geo.Bw * DRAW_SCALE
    const dh = geo.Bh * DRAW_SCALE
    if (withOutlines) {
      ctx.lineWidth = 1
      ctx.strokeStyle = 'rgba(255,255,255,0.20)'
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < nc; col++) {
          if (!tc.beadExists(col, row)) continue // skip non-lattice nodes (3-bead apex gaps)
          if (beadsRef.current.has(key(col, row))) continue
          const { cx, cy } = geo.centerFor(col, row)
          tc.beadPath(ctx, cx, cy, geo.Bw, geo.Bh, tc.tiltFor(col, row))
          ctx.stroke()
        }
      }
    }
    const now = performance.now()
    for (const [k, fill] of beadsRef.current) {
      const [col, row] = k.split(',').map(Number)
      if (col < 0 || col >= nc || row < 0 || row >= rows) continue
      const { cx, cy } = geo.centerFor(col, row)
      let s = 1
      if (animate) {
        const t0 = animRef.current.get(k)
        if (t0 !== undefined) {
          const p = (now - t0) / POP_MS
          if (p >= 1) animRef.current.delete(k) // done
          else s = easeOutBack(Math.max(0, p)) // scale-in with a slight overshoot
        }
      }
      tc.beadPath(ctx, cx, cy, dw * s, dh * s, tc.tiltFor(col, row))
      ctx.fillStyle = fill
      ctx.fill()
    }
    ctx.restore()
  }

  function drawUI(ctx, W, H, now) {
    const railX = W - RAIL_W
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(railX, 0, RAIL_W, H)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.fillRect(railX, 0, 1, H)

    const items = buildRail(W, H)
    const d = dwellRef.current
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center'
    for (const it of items) {
      const [rx, ry, rw, rh] = it.rect
      const mx = rx + rw / 2, my = ry + rh / 2
      const hovered = d.item && dwellId(d.item) === dwellId(it)
      if (it.kind === 'swatch') {
        ctx.fillStyle = it.color
        roundRect(ctx, rx, ry, rw, rh, 8); ctx.fill()
        const selected = !eraseRef.current && it.color === colorRef.current
        ctx.lineWidth = selected ? 3 : 1
        ctx.strokeStyle = selected ? '#fff' : 'rgba(255,255,255,0.40)'
        roundRect(ctx, rx, ry, rw, rh, 8); ctx.stroke()
      } else if (it.kind === 'dlabel') {
        ctx.fillStyle = '#fff'; ctx.font = '600 13px ui-monospace, monospace'
        ctx.fillText(String(colsRef.current), mx, my)
      } else {
        const soundOnBtn = it.kind === 'sound' && soundRef.current
        ctx.fillStyle = soundOnBtn ? 'rgba(255,255,255,0.18)' : hovered ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.07)'
        roundRect(ctx, rx, ry, rw, rh, 8); ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 1
        roundRect(ctx, rx, ry, rw, rh, 8); ctx.stroke()
        ctx.fillStyle = it.kind === 'sound' && !soundRef.current ? 'rgba(255,255,255,0.5)' : '#fff'
        ctx.font = '600 12px ui-monospace, monospace'
        const lbl = it.kind === 'snap' ? 'SNAP' : it.kind === 'clear' ? 'CLEAR'
          : it.kind === 'sound' ? (soundRef.current ? 'SOUND' : 'MUTED')
          : it.kind === 'tech' ? shortTechLabel(techRef.current.id)
          : it.kind === 'dminus' ? '−' : '+'
        ctx.fillText(lbl, mx, my)
      }
      // dwell progress bar along the button's bottom edge
      if (hovered && !d.consumed && d.start) {
        const p = Math.min(1, (now - d.start) / DWELL_MS)
        ctx.fillStyle = '#fff'
        ctx.fillRect(rx, ry + rh - 3, rw * p, 3)
      }
    }

    // ---- status lights (top-left), no text ----
    // pill background behind the two lights
    const cur = cursorRef.current
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    roundRect(ctx, 16, 14, 78, 36, 18); ctx.fill()

    // LIGHT 1 — finger/hand status: grey (no hand) → green (tracking) → bright + halo (pinching)
    const hx = 40, ly = 32
    if (cur.visible && cur.pinch) {
      ctx.beginPath(); ctx.arc(hx, ly, 14, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(40,230,120,0.25)'; ctx.fill() // halo = finger "down"
    }
    ctx.beginPath(); ctx.arc(hx, ly, 8, 0, Math.PI * 2)
    ctx.fillStyle = cur.visible ? (cur.pinch ? '#28e678' : '#27c463') : '#555'
    ctx.fill()
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.stroke()

    // LIGHT 2 — current tool: pencil shows the active colour, eraser shows white + slash
    const tx = 72
    ctx.beginPath(); ctx.arc(tx, ly, 8, 0, Math.PI * 2)
    ctx.fillStyle = eraseRef.current ? '#ffffff' : colorRef.current; ctx.fill()
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.stroke()
    if (eraseRef.current) {
      ctx.beginPath(); ctx.moveTo(tx - 5, ly + 5); ctx.lineTo(tx + 5, ly - 5)
      ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke()
    }

    // toast (centred over the grid area)
    if (flashRef.current.until > now) {
      ctx.textAlign = 'center'; ctx.font = '700 17px ui-monospace, monospace'; ctx.fillStyle = '#fff'
      ctx.fillText(flashRef.current.text, railX / 2, 78)
    }

    // cursor + palm-hold ring
    const c = cursorRef.current
    if (c.visible) {
      const col = eraseRef.current ? '#ffffff' : colorRef.current
      const r = c.pinch ? 16 : 12
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
      ctx.fillStyle = c.pinch ? hexA(col, 0.85) : hexA(col, 0.22); ctx.fill()
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke()
      if (eraseRef.current) {
        ctx.beginPath(); ctx.moveTo(c.x - 8, c.y + 8); ctx.lineTo(c.x + 8, c.y - 8)
        ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke()
      }
      const pp = palmProgRef.current
      if (pp > 0.01) {
        ctx.beginPath(); ctx.arc(c.x, c.y, 26, -Math.PI / 2, -Math.PI / 2 + pp * Math.PI * 2)
        ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke()
      }
    }
  }

  // ---- snapshot: mirrored video frame + filled beads (no UI) → PNG ----
  function snapshot() {
    const canvas = canvasRef.current
    const W = canvas.clientWidth, H = canvas.clientHeight
    const DPR = window.devicePixelRatio || 1
    const out = document.createElement('canvas')
    out.width = Math.round(W * DPR); out.height = Math.round(H * DPR)
    const ctx = out.getContext('2d')
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0)
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H)
    const v = videoRef.current
    if (v && v.videoWidth) {
      const s = Math.max(W / v.videoWidth, H / v.videoHeight)
      const dw = v.videoWidth * s, dh = v.videoHeight * s
      ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1)
      ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh)
      ctx.restore()
    }
    if (geoRef.current) drawBeads(ctx, geoRef.current, false, false)
    out.toBlob((blob) => {
      const a = document.createElement('a')
      a.download = `air-beadwork-${Date.now()}.png`
      a.href = URL.createObjectURL(blob)
      a.click()
      URL.revokeObjectURL(a.href)
    }, 'image/png')
  }

  // ---- mouse fallback (test without a webcam) ----
  const onMouseMove = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    mouseRef.current = { ...mouseRef.current, x: e.clientX - r.left, y: e.clientY - r.top, ts: performance.now() }
  }
  const onMouseDown = (e) => { onMouseMove(e); mouseRef.current.down = true }
  const onMouseUp = () => { mouseRef.current.down = false; mouseRef.current.ts = performance.now() }
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'e') { setErase((v) => { eraseRef.current = !v; return !v }) }
      else if (e.key === 'c') beadsRef.current = new Map()
    }
    window.addEventListener('keyup', onKey)
    return () => window.removeEventListener('keyup', onKey)
  }, [])

  return (
    <div className="stage">
      <video ref={videoRef} className="cam" playsInline muted />
      <canvas
        ref={canvasRef}
        className="overlay"
        onMouseMove={onMouseMove}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      />
      {status === 'ready' && devices.length > 0 && (
        <select className="camsel" value={deviceId} onChange={onPickCamera} title="Camera source">
          {devices.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>
              {d.label || `Camera ${i + 1}`}
            </option>
          ))}
        </select>
      )}
      {status !== 'ready' && (
        <div className="splash">
          <h1>AIR BEADWORK<span className="dot">.</span></h1>
          {status === 'idle' && (
            <>
              <p>
                Pinch your thumb and index finger to draw beads. Hover a colour on
                the right for a moment to pick it. Hold an open palm for a second
                to switch between pencil and eraser.
              </p>
              <button onClick={start}>Enable camera &amp; start</button>
              <span className="hint">No camera? Use your mouse — move = cursor, click/drag = pinch, E = eraser.</span>
              <button className="ghost" onClick={startMouseOnly}>Use mouse instead</button>
            </>
          )}
          {status === 'loading' && <p>Starting camera and loading the hand-tracking model…</p>}
          {status === 'error' && (
            <>
              <p className="err">Couldn’t start the camera / tracker: {err}</p>
              <button onClick={start}>Try again</button>
              <button className="ghost" onClick={startMouseOnly}>Use mouse instead</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// helpers --------------------------------------------------------------------
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
function hexA(hex, a) {
  const h = hex.replace('#', '')
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(v, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}
// scale-in with a slight overshoot near the end (0 → ~1.1 → 1)
function easeOutBack(p) {
  const c1 = 1.70158, c3 = c1 + 1, x = p - 1
  return 1 + c3 * x * x * x + c1 * x * x
}
