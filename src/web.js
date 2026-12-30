import { Vector3 } from 'three'

// Round both limits over 0.84 mm so a moving edge can enter or leave
// contact without a sudden change of velocity.
function excess(x) {
  const w = 0.42
  return x <= -w ? 0 : x >= w ? x : (x + w) ** 2 / (4 * w)
}

// Run on the unsmoothed cage, after the palm / 7 mm web blend. The first
// call captures the open hand. Later calls depend only on the current pose.
export function makeWebConstraint(stations, web) {
  const rings = [],
    next = []
  for (const { d, seg, t, ring } of stations) {
    if (seg === 0 && t === 3) rings[d] = ring
    if (seg === 0 && t === 7) next[d] = ring
  }
  const gussets = []
  for (let d = 1; d < 4; d++) {
    const sides = [
      [d, 12],
      [d + 1, 4],
    ].map(([finger, i]) => {
      const first = rings[finger],
        second = next[finger]
      const neighbors = [
        [first[i - 1], 0.7],
        [first[i + 1], 0.7],
        [second[i], 0.22],
        [second[i - 1], 0.22 * 0.7],
        [second[i + 1], 0.22 * 0.7],
      ]
      return { index: 3 * first[i], axis: new Vector3(), length: 0, neighbors }
    })
    gussets.push({ center: 3 * web[d], sides, offset: new Vector3() })
  }
  const point = new Vector3(),
    mid = new Vector3(),
    edge = new Vector3(),
    delta = new Vector3()
  let calibrated = false
  return (position) => {
    for (const { center, sides, offset } of gussets) {
      point.fromArray(position, center)
      mid.fromArray(position, sides[0].index).lerp(edge.fromArray(position, sides[1].index), 0.5)
      if (!calibrated) {
        offset.subVectors(point, mid)
        for (const side of sides) {
          side.axis.fromArray(position, side.index).sub(point)
          side.length = side.axis.length()
          side.axis.normalize()
        }
        continue
      }
      // Preserve each crotch's asymmetric cut while sharing the two pulls.
      // A fixed fraction of the palm blend keeps the web tied to the hand.
      point.lerp(mid.add(offset), 0.5).toArray(position, center)
      for (const { index, axis, length, neighbors } of sides) {
        edge.fromArray(position, index).sub(point)
        // Retain some of the gusset's rest shape to resist transverse
        // shearing of the small triangles around the seam.
        edge.multiplyScalar(0.37).addScaledVector(axis, 0.63 * length)
        // The two fingers can touch. Use each edge's rest direction to
        // keep the knit from folding through the web as the gap vanishes.
        edge.addScaledVector(axis, excess(0.65 * length - edge.dot(axis)))
        const span = edge.length()
        if (span > 0) edge.multiplyScalar(1 - excess(span - 1.25 * length) / span)
        delta.copy(edge).add(point).sub(mid.fromArray(position, index))
        edge.add(point).toArray(position, index)
        // Fade around both sides and towards the next course of stitches.
        for (const [id, weight] of neighbors) {
          mid
            .fromArray(position, 3 * id)
            .addScaledVector(delta, weight)
            .toArray(position, 3 * id)
        }
      }
    }
    calibrated = true
  }
}
