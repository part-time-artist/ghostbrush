// 1-bead technique (loom / square-stitch look) — copied from
// ../code/src/techniques/oneBead.js. An ALIGNED grid of bead-shaped cells:
// straight rows & columns, no stagger, no tilt, every cell filled. This is the
// grid the air tool draws on (locked decision #4).
import { defineTechnique } from './defineTechnique'

const PACK_X = 1.235 // horizontal centre-to-centre / bead width
const PACK_Y = 1.273 // vertical centre-to-centre / bead height
const existsAll = () => true // full density: every cell holds a bead

export default defineTechnique({
  id: '1bead',
  label: '1-bead (loom)',
  subtitle: '1-BEAD TECHNIQUE',
  exists: existsAll,
  beadShapeN: 3.4, // boxier silhouette — loom / square-stitch look
  packX: PACK_X,
  packY: PACK_Y,
  stagger: false,
  hitCell: true, // gaps between beads → the whole cell is paintable

  // no tilt — beads sit upright in a straight grid
  tiltFor: () => 0,

  // flood fill = the 4 orthogonal neighbours
  floodNeighbors: (col, row) => [
    { col: col - 1, row },
    { col: col + 1, row },
    { col, row: row - 1 },
    { col, row: row + 1 },
  ],
})
