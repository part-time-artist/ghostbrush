// The air tool defaults to the 1-bead aligned grid (locked decision #4) but can
// switch live to the 3-bead weave via the rail toggle.
import oneBead from './oneBead'
import threeBead from './threeBead'

export const TECHNIQUES = [oneBead, threeBead]
export const DEFAULT_TECHNIQUE = '1bead'

export function getTechnique(id) {
  return TECHNIQUES.find((t) => t.id === id) || oneBead
}
