import * as T from 'three'

// A single batch of short lengths of thread caught in the raised side joins.
// Locate each sample once in the same (distance, seam offset) chart as the
// needle marks in textile.js. A pose only needs to evaluate the stored weights.
export function threads(mesh) {
  const cloth = mesh.geometry
  const { sew, region, trim, position, normal } = cloth.attributes
  const triangles = cloth.index.array
  // sew.z - region.z is the full pattern length of the digit in loop.json.
  const lengths = [96, 88, 95, 87, 72]
  const sides = lengths.map(() => [])
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i],
      b = triangles[i + 1],
      c = triangles[i + 2]
    if (region.getX(a) < 0.999 || sew.getX(a) > -0.65 || Math.abs(trim.getY(a)) > 0.3) continue
    const t = sew.getZ(a)
    if (t < 40) continue
    const digit = lengths.indexOf(Math.round(t - region.getZ(a)))
    if (digit < 0) continue
    const lo = Math.min(t, sew.getZ(b), sew.getZ(c))
    const hi = Math.max(t, sew.getZ(b), sew.getZ(c))
    sides[digit].push({ a, b, c, lo, hi })
  }

  function pin(digit, t, offset, lift, radius) {
    for (const { a, b, c, lo, hi } of sides[digit]) {
      if (t < lo || t > hi) continue
      const x = sew.getZ(a),
        y = trim.getY(a)
      const bx = sew.getZ(b) - x,
        by = trim.getY(b) - y
      const cx = sew.getZ(c) - x,
        cy = trim.getY(c) - y
      const det = bx * cy - cx * by
      if (Math.abs(det) < 1e-9) continue
      const v = ((t - x) * cy - (offset - y) * cx) / det
      const w = (bx * (offset - y) - by * (t - x)) / det
      const u = 1 - v - w
      if (Math.min(u, v, w) < -1e-6) continue
      return { a, b, c, u, v, w, lift, radius, point: new T.Vector3(), up: new T.Vector3() }
    }
    throw Error('Stitch outside digit ' + digit + ' at ' + t + ' mm')
  }

  const rings = [],
    faces = [],
    colors = []
  const facets = 6
  function strand(digit, tone, path) {
    const start = rings.length
    for (const [t, offset, lift, radius] of path) {
      const base = rings.length * facets
      const p = pin(digit, t, offset, lift, radius)
      p.prev = Math.max(start, rings.length - 1)
      p.next = Math.min(start + path.length - 1, rings.length + 1)
      rings.push(p)
      const dye = tone * T.MathUtils.lerp(0.48, 1, T.MathUtils.smoothstep(lift, -0.12, 0.13))
      for (let k = 0; k < facets; ++k) {
        colors.push(dye, dye * 0.96, dye * 0.89)
        if (base === start * facets) continue
        const a = base + k,
          b = base + ((k + 1) % facets)
        faces.push(a - facets, b - facets, a, b - facets, b, a)
      }
    }
  }

  // Ends dive into the two adjacent punctures. Leave the thumb stitch at
  // 77 mm open and let the last two index stitches ease out of the coating.
  const spans = [
    [15, 25],
    [13, 24],
    [20, 26],
    [18, 24],
    [14, 19],
  ]
  for (const [digit, [first, last]] of spans.entries()) {
    for (let stitch = first; stitch <= last; stitch++) {
      if (digit === 0 && stitch === 22) continue
      const thumb = digit === 0,
        loose = digit === 1 && stitch >= 23
      const phase = 3.7 * stitch + 5 * digit
      const radius = (thumb ? 0.096 : 0.069) + 0.012 * Math.cos(phase)
      const lift = (loose ? 0.21 : thumb ? 0.094 : 0.05) + 0.025 * Math.sin(phase)
      const path = []
      for (let j = 0; j <= 8; ++j) {
        const s = j / 8,
          arch = Math.sin(Math.PI * s)
        const t = (stitch + s - 0.5) * 3.5
        const side = 0.012 * (2 * s - 1) + arch * (loose ? 0.034 : 0.012) * Math.sin(phase + 3 * s)
        const h = lift * arch - 0.17 * (1 - arch) ** 3
        path.push([t - 0.07 * Math.sin(3 * t), side, h, radius])
      }
      strand(digit, loose ? 0.067 : 0.031 + 0.009 * Math.cos(phase), path)
    }
  }

  // A pulled loop, split ply and the short opposite end at the thumb pucker.
  // Each row is distance (mm), signed chart offset, lift (mm), radius (mm).
  strand(0, 0.063, [
    [75.24, 0, -0.17, 0.09],
    [75.56, -0.01, 0.07, 0.09],
    [75.98, -0.026, 0.23, 0.091],
    [76.35, -0.048, 0.41, 0.081],
    [76.64, -0.072, 0.5, 0.072],
    [76.82, -0.087, 0.43, 0.061],
    [76.86, -0.106, 0.28, 0.041],
    [76.74, -0.119, 0.19, 0.008],
  ])
  strand(0, 0.11, [
    [75.93, -0.026, 0.21, 0.032],
    [76.19, -0.026, 0.37, 0.033],
    [76.54, -0.031, 0.52, 0.026],
    [76.76, -0.045, 0.56, 0.018],
    [76.93, -0.052, 0.49, 0.004],
  ])
  strand(0, 0.046, [
    [78.77, 0, -0.16, 0.095],
    [78.41, 0.012, 0.06, 0.088],
    [78.08, 0.021, 0.16, 0.078],
    [77.72, 0.033, 0.22, 0.061],
    [77.39, 0.033, 0.19, 0.042],
    [77.28, 0.018, 0.1, 0.008],
  ])
  strand(1, 0.09, [
    [84.47, 0.013, -0.08, 0.048],
    [84.69, 0.038, 0.08, 0.052],
    [84.94, 0.053, 0.26, 0.047],
    [85.21, 0.047, 0.32, 0.041],
    [85.38, 0.024, 0.25, 0.027],
    [85.36, -0.003, 0.125, 0.006],
  ])

  const geo = new T.BufferGeometry()
  const dynamic = (name) => {
    const attr = new T.BufferAttribute(new Float32Array(colors.length), 3).setUsage(
      T.DynamicDrawUsage,
    )
    geo.setAttribute(name, attr)
    return attr
  }
  const vertices = dynamic('position'),
    normals = dynamic('normal')
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(faces)
  geo.boundingSphere = cloth.boundingSphere
  const batch = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 }))
  batch.name = 'Side stitching and pulled ends'
  batch.receiveShadow = true
  mesh.add(batch)

  const circle = Array.from({ length: facets }, (_, i) => {
    const a = (2 * Math.PI * i) / facets
    return [Math.cos(a), Math.sin(a)]
  })
  const tmp = new T.Vector3(),
    along = new T.Vector3(),
    U = new T.Vector3(),
    V = new T.Vector3()
  function sample(target, attr, p) {
    target.fromBufferAttribute(attr, p.a).multiplyScalar(p.u)
    target.addScaledVector(tmp.fromBufferAttribute(attr, p.b), p.v)
    target.addScaledVector(tmp.fromBufferAttribute(attr, p.c), p.w)
  }
  function update() {
    for (const p of rings) {
      sample(p.point, position, p)
      sample(p.up, normal, p)
      p.point.addScaledVector(p.up.normalize(), p.lift)
    }
    let i = 0
    for (const p of rings) {
      along.subVectors(rings[p.next].point, rings[p.prev].point).normalize()
      U.crossVectors(along, p.up).normalize()
      V.crossVectors(along, U)
      for (const [x, y] of circle) {
        tmp.copy(U).multiplyScalar(x).addScaledVector(V, y)
        tmp.toArray(normals.array, i)
        tmp.multiplyScalar(p.radius).add(p.point).toArray(vertices.array, i)
        i += 3
      }
    }
    vertices.needsUpdate = normals.needsUpdate = true
  }
  update()
  return update
}
