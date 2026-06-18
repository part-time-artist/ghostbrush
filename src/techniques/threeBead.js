// 3-bead weave technique (Kutch) — copied from ../code/src/techniques/threeBead.js.
// Brick-offset lattice of oval beads, apex rows half-density, woven ±45° tilt.
// The shared geometry methods come from defineTechnique (packing/stagger default
// to the 3-bead values in geometry.js).
import { beadExists } from '../lib/geometry'
import { defineTechnique } from './defineTechnique'

export default defineTechnique({
  id: '3bead',
  label: '3-bead weave',
  subtitle: '3-BEAD TECHNIQUE',
  exists: beadExists,
  beadShapeN: 2.4, // soft oval silhouette

  // Apex (even) rows lie horizontal; tilted (odd) rows mirror ±45° in a
  // checkerboard.
  tiltFor: (col, row) => {
    if (row % 2 === 0) return Math.PI / 2
    const A = Math.PI / 4
    return ((row + 1) / 2 + col) % 2 === 1 ? -A : A
  },

  // Flood-fill walks the staggered neighbours: left/right + 4 nestled diagonals.
  floodNeighbors: (col, row) => {
    const odd = row % 2
    const diagL = odd ? col : col - 1
    const diagR = odd ? col + 1 : col
    return [
      { col: col - 1, row },
      { col: col + 1, row },
      { col: diagL, row: row - 1 },
      { col: diagR, row: row - 1 },
      { col: diagL, row: row + 1 },
      { col: diagR, row: row + 1 },
    ]
  },
})
