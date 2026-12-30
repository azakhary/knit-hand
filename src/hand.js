import { thumbWeb } from './saddle.js'
import { makeWebConstraint } from './web.js'
import * as T from 'three'
import { subdivide } from './cage.js'
import { pose } from './motion.js'
const V = T.Vector3,
  Q = T.Quaternion
const { sin, cos, PI, pow, abs } = Math,
  mix = T.MathUtils.lerp
const up = new V(0, 1, 0)
const radii = [12.2, 10.3, 10.6, 10.1, 9.1]
const signed = (a, k) => Math.sign(a) * pow(abs(a), k)

// Flat cut pattern, in mm. Keep stitch placement independent of link length.
const patternSize = {
  base: [
    [21, 29, -9],
    [30.5, 94, 0],
    [9.5, 99, 1],
    [-12, 96, -1],
    [-31, 88, -4],
  ],
  length: [
    [40, 30, 26],
    [40, 26, 22],
    [43, 28, 24],
    [39, 26, 22],
    [32, 21, 19],
  ],
}
export function buildHand(material) {
  const take = patternSize
  const joints = take.base.map((b) => [new V(...b), new V(), new V(), new V()])
  const rots = take.base.map(() => [new Q(), new Q(), new Q()])
  const geom = new T.BufferGeometry()
  const mesh = new T.Mesh(geom, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = 'Seamless knit / overmoulded palm'

  const faces = [],
    points = [],
    cloth = [],
    blend = [],
    polar = []
  function add(p, u, b) {
    polar.push(0, 0, 0)
    points.push(p)
    cloth.push(...u)
    blend.push(...b)
    return points.length - 1
  }
  function bridge(a, b, skip = () => false) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      if (!skip(i)) faces.push([a[i], a[j], b[j], b[i]])
    }
  }
  const loops = []
  // A 52-vertex wrist opening fans into two 24-column surfaces with two side gussets.
  const rows = [
    [-48, 31, 31],
    [-37, 34, 34],
    [-24, 33.5, 33.5],
    [-11, 31, 31],
    [-3, 30, 29.5],
    [5, 29, 28],
    [11, 29, 26],
    [18, 30, 24],
    [27, 33, 23],
    [37, 36, 22],
    [48, 39, 21],
    [59, 41, 19],
    [66, 42, 18],
    [74, 42, 17],
    [81, 42, 15],
    [87, 42, 13],
  ]
  for (const [k, [y, w, h]] of rows.entries()) {
    const ring = []
    for (let i = 0; i < 52; i++) {
      const a = (2 * PI * i) / 52,
        side = cos(a)
      const flat = T.MathUtils.smoothstep(y, 8, 84)
      const linear = T.MathUtils.clamp((13 - abs(13 - (i > 39 ? i - 52 : i))) / 12, -1, 1)
      const x = w * mix(sin(a), linear, flat)
      const z =
        h * mix(side, Math.sign(side) * Math.sqrt(Math.max(0, 1 - pow(abs(x / w), 5))), flat * 0.86)
      const knuckle = cos(((x - 10) * PI) / 10.5)
      const rise = flat * flat * (1.45 * knuckle + 1.8) * Math.max(side, 0)
      const d = y - flat * flat * (x < 0 ? 10 : 5) * pow(x / w, 2)
      const pad = flat * (1.65 + 1.5 * cos(((x - 20) * PI) / 22)) * Math.max(0, -side)
      const p = new V(x, d, z + rise - pad)
      ring.push(add(p, [x, y, z], [0, 0, 0]))
    }
    if (k) bridge(loops[k - 1], ring, (i) => k > 7 && k <= 11 && i >= 12 && i < 16)
    loops.push(ring)
  }
  // Four shared web spaces join the glove's palm, back and side walls.
  const rim = loops.at(-1),
    web = [],
    root = []
  for (let d = 1; d <= 4; d++) {
    const ring = [],
      cx = 15 - 6 * d
    const idx = (i) => rim[(i + 52) % 52]
    for (let i = 0; i < 16; i++) {
      const signedI = i > 8 ? i - 16 : i
      if (abs(signedI) <= 3) ring.push(idx(cx + signedI))
      else if (abs(signedI) >= 5) ring.push(idx(26 - cx + signedI - Math.sign(signedI) * 8))
      else if (i === 4) ring.push(d === 1 ? idx(13) : web[d - 1])
      else if (d === 4) ring.push(idx(39))
      else {
        const x = (take.base[d][0] + take.base[d + 1][0]) * 0.5,
          y = take.base[d + 1][1] + 5
        web[d] = add(new V(x, y, 0), [x, y, 0], [0, 0, 0])
        ring.push(web[d])
      }
    }
    root[d] = ring
  }
  // The thumb emerges through a real opening running from the radial side to the thenar.
  const hole = []
  for (let i = 12; i < 16; i++) hole.push(loops[7][i])
  for (let k = 7; k < 11; k++) hole.push(loops[k][16])
  for (let i = 16; i > 12; i--) hole.push(loops[11][i])
  for (let k = 11; k > 7; k--) hole.push(loops[k][12])
  root[0] = Array.from({ length: 16 }, (_, i) => hole[(i + 15) % 16])
  const stations = []
  for (let d = 0; d < 5; d++) {
    let prev = root[d]
    const [a, b, c] = take.length[d],
      len = a + b + c,
      r = radii[d]
    function station(seg, t, rad, aspect = 1, round = 0.88) {
      const ring = [],
        distance = t + [0, a, a + b][seg]
      for (let i = 0; i < 16; i++) {
        const angle = (i * PI) / 8
        const lateral = signed(sin(angle), round),
          height = signed(cos(angle), round)
        const p = new V(),
          x = r * rad * lateral,
          z = r * rad * aspect * height
        const id = add(p, [x, distance, z], [1, cos(angle), distance - len])
        polar[3 * id] = sin(angle)
        polar[3 * id + 1] = cos(angle)
        polar[3 * id + 2] = distance
        ring.push(id)
      }
      stations.push({ d, seg, t, ring })
      bridge(prev, ring)
      prev = ring
    }
    if (d === 0) {
      station(0, 20, 1.42, 1.08)
      station(0, 28, 1.22, 1.075)
    } else {
      station(0, 3, 1.03, 1.19)
      station(0, 7, 1.035, 1.11)
      station(0, 10, 1.025, 1.07)
      station(0, 13, 1.01, 1.05)
      station(0, 18, 0.99, 1.035)
    }
    for (let j = 0; j < 2; j++) {
      const l = take.length[d][j],
        s = j === 0 ? 1 : 0.9
      // Keep the outgoing and incoming rings separated on short links.
      // A single restrained rise follows each knuckle through flexion.
      if (d || j) station(j, Math.max(l - 12, 11), s * 0.979, 1.016)
      station(j, l - 8, s * 0.985, 1.025)
      station(j, l - 5, s * 0.996, 1.04)
      station(j, l - 2, s * 1.01, 1.05)
      station(j + 1, 0, s * 1.015, 1.053)
      station(j + 1, 3, s * 1.005, 1.04)
      station(j + 1, 5, s * 0.984, 1.03)
      station(j + 1, 7, s * 0.963, 1.018)
      station(j + 1, 9, s * (take.length[d][j + 1] < 23 ? 0.917 : 0.937), 1.012)
    }
    station(2, c - 8, 0.835, 1)
    station(2, c - 6, 0.814, 1.01)
    station(2, c - 3, 0.69, 0.97)
    station(2, c - 1, 0.45, 0.9)
    station(2, c, 0.21, 0.82)
    // Fill the fingertip with a small quad fan.
    const core = add(new V(), [0, len + 0.2, 0], [1, 0, 0.2])
    polar[3 * core + 2] = len + 0.2
    stations.push({ d, seg: 2, t: c + 0.2, ring: [core] })
    for (let i = 0; i < 16; i += 2) faces.push([prev[i], prev[i + 1], prev[(i + 2) % 16], core])
  }
  const saddle = thumbWeb({ loops, root, points, faces, stations, rots })
  const constrainWeb = makeWebConstraint(stations, web)
  const webAnchor = stations.filter((st) => st.seg === 0 && st.t === 7).map((st) => st.ring)
  // Refinement preserves the earlier vertex indices and registered pattern.
  const A = subdivide(points.length, faces),
    B = subdivide(A.count, A.faces)
  const temp = new Float32Array(3 * A.count),
    position = new Float32Array(points.length * 3)
  const smooth = (src, dest = new Float32Array(B.count * 3)) => B.apply(A.apply(src, temp), dest)
  function attr(name, arr) {
    geom.setAttribute(name, new T.BufferAttribute(arr, 3))
  }
  attr('position', new Float32Array(3 * B.count))
  const coords = cloth.slice()
  for (const { d, ring } of stations)
    for (const i of ring) {
      const [x, y] = take.base[d],
        a = d === 0 ? 1.06 : 0
      const u = cloth[i * 3],
        v = cloth[i * 3 + 1]
      coords[3 * i] = x + u * cos(a) + v * sin(a)
      coords[3 * i + 1] = y + v * cos(a) - u * sin(a)
    }
  // Keep the actual digit ID even where the thumb passes the index in
  // pattern space. This field is shared with the offline contact solver.
  const tags = new Float32Array(points.length * 3)
  for (const { d, ring } of stations) for (const i of ring) tags[3 * i] = d + 1
  const id = smooth(tags)
  const zone = new Float32Array(B.count)
  for (let i = 0; i < zone.length; i++) zone[i] = id[3 * i]
  geom.setAttribute('zone', new T.BufferAttribute(zone, 1))
  attr('pattern', smooth(coords))
  attr('sew', smooth(polar))
  attr('region', smooth(blend))
  geom.setIndex(B.faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]))
  geom.boundingSphere = new T.Sphere(new V(0, 82, 0), 155)
  points.forEach((p, i) => p.toArray(position, i * 3))
  const q = new Q(),
    p = new V(),
    unit = new V()
  const identity = new Q(),
    sleeve = new Q(),
    pin = new V()
  function deform(frame) {
    pose(frame, rots, sleeve)
    for (let d = 0; d < 5; d++)
      for (let j = 0; j < 3; j++) {
        joints[d][j + 1]
          .copy(up)
          .applyQuaternion(rots[d][j])
          .multiplyScalar(take.length[d][j])
          .add(joints[d][j])
      }
    saddle.restore(position)
    for (let j = 0; j < 6; j++) {
      // Blend the wrist bend into the six cuff rings.
      q.copy(identity).slerp(sleeve, 1 - T.MathUtils.smoothstep(rows[j][0], -16, 11))
      for (const index of loops[j])
        pin
          .copy(points[index])
          .applyQuaternion(q)
          .toArray(position, index * 3)
    }
    for (const { d, seg, t, ring } of stations) {
      const v = rots[d],
        origin = joints[d][seg],
        length = take.length[d][seg]
      q.copy(v[seg])
      const near = t < 10,
        delta = near ? t : length - t
      const adjacent = near ? v[seg - 1] || identity : v[seg + 1]
      const blend = adjacent ? 0.5 * Math.max(0, 1 - delta / 12) ** 1.35 : 0
      if (adjacent) q.slerp(adjacent, blend)
      p.copy(up).applyQuaternion(v[seg]).multiplyScalar(t).add(origin)
      // Correct the inside of flexed knuckles so the inner cloth compresses instead of folding through itself.
      if (adjacent && delta < 10) {
        // Round the centreline through the bend and ease out with zero slope.
        const sign = near ? -1 : 1
        const ease = -sign * 0.16 * (1 - delta / 10) ** 2 * 10
        p.addScaledVector(unit.copy(up).applyQuaternion(adjacent), -ease)
        p.addScaledVector(unit.copy(up).applyQuaternion(v[seg]), ease)
      }
      const bend = adjacent ? Math.sin(v[seg].angleTo(adjacent) * 0.5) : 0
      for (const i of ring) {
        const z = cloth[3 * i + 2],
          k = abs(z) / radii[d]
        const press = z < 0 ? bend * blend * k : 0
        unit
          .set(cloth[3 * i], 0, z * (1 - 0.78 * press))
          .applyQuaternion(q)
          .add(p)
        unit.toArray(position, i * 3)
      }
    }
    // Ease the gussets into the sides of the moving digits. Rebuild from
    // the unstrained pattern for deterministic playback and random access.
    for (let d = 1; d < 4; d++) {
      const a = webAnchor[d - 1][12],
        b = webAnchor[d][4],
        v = web[d]
      for (let j = 0; j < 3; j++) {
        const rest = points[v].getComponent(j)
        position[3 * v + j] = mix(rest, (position[3 * a + j] + position[3 * b + j]) * 0.5, 0.25)
      }
    }
    for (let i = 10; i <= 14; i++) {
      const w = 0.65 * T.MathUtils.smoothstep(-sin((i * PI) / 8), 0.5, 1)
      for (let j = 0; j < 3; j++) {
        const idx = 3 * stations[0].ring[i] + j
        position[idx] = mix(
          position[idx],
          (position[3 * root[0][i] + j] + position[3 * stations[1].ring[i] + j]) * 0.5,
          w,
        )
      }
    }
    saddle(position)
    constrainWeb(position)
    smooth(position, geom.attributes.position.array)
    geom.attributes.position.needsUpdate = true
    geom.computeVertexNormals()
  }
  deform(0)
  return { joints, mesh, deform, sleeve }
}
