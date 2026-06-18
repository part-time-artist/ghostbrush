// Build the geometry methods every technique shares — copied from
// ../code/src/techniques/defineTechnique.js (only the bits the air tool needs).
import {
  makeGeometry,
  beadCountFromCm,
  beadAt,
  nearestBead,
  beadPath,
  PACK_X,
  PACK_Y,
} from '../lib/geometry'

// `hitCell`: on a full-density aligned grid the beads have gaps between them, so
// an oval hit-test leaves the gaps unpaintable. When set, the whole rectangular
// CELL maps to its bead — pointing anywhere in the grid paints.
export function defineTechnique({ exists, beadShapeN, packX, packY, stagger, hitCell, ...rest }) {
  const hitTest = hitCell
    ? (geo, x, y) => {
        const n = nearestBead(geo, x, y, exists)
        if (!n) return null
        const { cx, cy } = geo.centerFor(n.col, n.row)
        return Math.abs(x - cx) <= geo.Px / 2 && Math.abs(y - cy) <= geo.Py / 2 ? n : null
      }
    : (geo, x, y) => beadAt(geo, x, y, exists)
  return {
    beadExists: exists,
    // resolved packing/stagger (defaults match makeGeometry) so callers can size
    // a grid for this technique without re-deriving the constants.
    packX: packX ?? PACK_X,
    packY: packY ?? PACK_Y,
    stagger: stagger ?? true,
    makeGeometry: ({ Bw, Bh, cols, rows }) =>
      makeGeometry({ Bw, Bh, cols, rows, packX, packY, stagger }),
    beadCountFromCm: ({ canvasWcm, canvasHcm, beadWmm, beadHmm }) =>
      beadCountFromCm({ canvasWcm, canvasHcm, beadWmm, beadHmm, packX, packY }),
    beadAt: hitTest,
    nearestBead: (geo, x, y) => nearestBead(geo, x, y, exists),
    beadPath: (ctx, cx, cy, Bw, Bh, tilt = 0) => beadPath(ctx, cx, cy, Bw, Bh, tilt, beadShapeN),
    ...rest,
  }
}
