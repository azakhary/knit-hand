// The thumb swings around the side of the palm during opposition. Slide the
// glove opening with it, then relax the web into both surrounding surfaces.
// Restore the rest vertices before each deformation, including random seeks.
import { Vector3 } from 'three'
export function thumbWeb({ loops, root, points, faces, stations, rots }) {
  const neighbors = points.map(() => new Set())
  for (const face of faces)
    for (let k = 0; k < face.length; k++) {
      const a = face[k],
        b = face[(k + 1) % face.length]
      neighbors[a].add(b)
      neighbors[b].add(a)
    }
  const distance = new Map(root[0].map((id) => [id, 0]))
  for (const [id, d] of distance)
    if (d < 5)
      for (const j of neighbors[id]) {
        if (!distance.has(j)) distance.set(j, d + 1)
      }
  const palm = [1, 0.85, 0.6, 0.36, 0.16, 0.04]
  const shaft = [0, 1, 0.72, 0.27, 0.06, 0]
  const start = stations[0].ring[0],
    patch = []
  const reset = new Set()
  for (const [id, d] of distance) {
    const weight = 0.54 * (id < start ? palm : shaft)[d]
    if (!weight) continue
    patch.push({ i: 3 * id, weight, adjacent: Array.from(neighbors[id], (n) => 3 * n) })
    if (id < start) reset.add(id)
  }
  const levels = [0.38, 0.78, 1, 1, 1, 0.82, 0.57, 0.25]
  for (let k = 6; k <= 13; k++) for (let i = 5; i <= 29; i++) reset.add(loops[k][i])
  const rest = Array.from(reset)
  const scratch = new Float32Array(points.length * 3)
  const thumb = new Vector3(),
    interpolated = new Vector3()
  function shape(position) {
    // Shift and expand the aperture along the existing curved palm towards
    // the flexing metacarpal. Both ends of each affected row stay anchored.
    const normal = thumb.set(0, 1, 0).applyQuaternion(rots[0][0])
    const bend = Math.max(0, Math.min(1, (-normal.z - 0.12) / 0.75))
    const center = 14.2 + 4.8 * bend,
      radius = 4.1 + 2 * bend
    const low = center - radius,
      high = center + radius
    for (let k = 6; k <= 13; k++)
      for (let i = 5; i <= 29; i++) {
        const mapped =
          i <= 12
            ? 5 + ((low - 5) * (i - 5)) / 7
            : i <= 16
              ? center + (radius * (i - 14)) / 2
              : high + ((29 - high) * (i - 16)) / 13
        const s = i + levels[k - 6] * (mapped - i),
          j = Math.floor(s),
          row = loops[k]
        interpolated.copy(points[row[j]]).lerp(points[row[j + 1]], s - j)
        // Shape the fleshy palm pad under the knit. Keep the raised part
        // away from the wrist and let it flatten as the thumb turns inwards.
        const pad = levels[k - 6] * Math.exp(-(((s - 18.6) / 3.4) ** 2)) * (1 - 0.72 * bend)
        interpolated.z -= 3.75 * pad
        interpolated.x += 1.3 * pad
        interpolated.toArray(position, 3 * row[i])
      }
    relax(position, patch, 10)
  }
  // Separate buffers avoid propagating a direction bias around the ring.
  function relax(position, patch, passes) {
    for (let pass = 0; pass < passes; pass++) {
      for (const { i, weight, adjacent } of patch) {
        let x = 0,
          y = 0,
          z = 0
        for (const j of adjacent) {
          x += position[j]
          y += position[j + 1]
          z += position[j + 2]
        }
        const a = 1 - weight,
          b = weight / adjacent.length
        scratch[i] = a * position[i] + b * x
        scratch[i + 1] = a * position[i + 1] + b * y
        scratch[i + 2] = a * position[i + 2] + b * z
      }
      for (const { i } of patch) {
        position[i] = scratch[i]
        position[i + 1] = scratch[i + 1]
        position[i + 2] = scratch[i + 2]
      }
    }
  }
  shape.restore = (position) => {
    for (const id of rest) points[id].toArray(position, 3 * id)
  }
  return shape
}
