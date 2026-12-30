// A periodic gesture authored in the glove's material frame. +Y points to
// the fingertips, +Z out of the back of the hand. All angles are in radians.
import { Quaternion, Vector3, MathUtils } from 'three'
export const frames = 264,
  fps = 30
const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1)
const q = new Quaternion()
export function pose(frame, rot, sleeve) {
  const t = frame / fps
  const gate = (a, b, c, d) => MathUtils.smoothstep(t, a, b) * (1 - MathUtils.smoothstep(t, c, d))
  const close = gate(0.44, 1.83, 2.15, 3.42)
  const wave = gate(4.51, 5.34, 5.87, 6.98)
  const point = gate(6.68, 7.42, 7.65, 8.56)
  sleeve.setFromAxisAngle(x, -0.34 * close + 0.24 * wave - 0.16 * point)
  for (let d = 1; d < 5; d++) {
    const delay = 0.137 * (4 - d)
    const curl = gate(0.36 + delay, 1.54 + delay, 2.04 + delay, 3.07 + delay)
    const roll = gate(4.38 + delay, 5.12 + delay, 5.34 + delay, 6.45 + delay)
    const v = Math.max(curl, 0.79 * roll, d === 1 ? 0 : 0.94 * point)
    const spread = [0, -0.245, -0.06, 0.121, 0.31][d] * (1 - 0.9 * v)
    const angles = [0.04 + 0.99 * v, 0.095 + 1.48 * v, 0.03 + 0.84 * v]
    for (let j = 0; j < 3; j++) {
      const r = rot[d][j]
      if (j) r.copy(rot[d][j - 1])
      else r.setFromAxisAngle(z, spread)
      r.multiply(q.setFromAxisAngle(x, -angles[j]))
    }
  }
  const opposition = 0.77 * close + 0.37 * wave + 0.48 * point
  const thumb = rot[0]
  thumb[0]
    .setFromAxisAngle(z, -1.06 + 0.49 * opposition)
    .multiply(q.setFromAxisAngle(x, -0.37 - 0.72 * opposition))
    .multiply(q.setFromAxisAngle(y, 1.05))
  thumb[1].copy(thumb[0]).multiply(q.setFromAxisAngle(x, -0.18 - 0.67 * opposition))
  thumb[2].copy(thumb[1]).multiply(q.setFromAxisAngle(x, -0.12 - 0.53 * opposition))
}
