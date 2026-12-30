import { BufferAttribute } from 'three'

// Unordered one-ring stencils. Keep one contribution per neighbour, including
// vertices on an open boundary. The disposable arrays only exist at calibration.
function topology(index, n) {
  const offsets = new Uint32Array(n + 1)
  for (let k = 0; k < index.length; k++) offsets[index[k] + 1] += 2
  for (let i = 1; i <= n; i++) offsets[i] += offsets[i - 1]
  const cursor = offsets.slice(),
    ids = new Uint32Array(offsets[n])
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k],
      b = index[k + 1],
      c = index[k + 2]
    ids[cursor[a]++] = b
    ids[cursor[a]++] = c
    ids[cursor[b]++] = c
    ids[cursor[b]++] = a
    ids[cursor[c]++] = a
    ids[cursor[c]++] = b
  }
  let total = 0
  const seen = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const start = offsets[i]
    offsets[i] = total
    for (let k = start; k < offsets[i + 1]; k++) {
      const j = ids[k]
      if (i !== j && seen[j] !== i) {
        seen[j] = i
        ids[total++] = 3 * j
      }
    }
  }
  offsets[n] = total
  return { offsets, ids: ids.slice(0, total) }
}

// cage.js splits each cloth quad into four. Sample the metric on those
// original corners, using their current, fully subdivided 3-D positions.
// Interpolating the result also averages across the scale of a few stitches.
// Keep the full-resolution path for non-subdivided meshes.
function sampleGrid(index, count) {
  const full = { n: count, index, fill: null }
  if (index.length % 24 !== 0 || !index.length) return full
  const n = index[2],
    faces = index.length / 24
  if (!n || n + faces >= count) return full
  const coarse = new Uint32Array(6 * faces)
  const mids = new Uint32Array(2 * (count - n))
  for (let f = 0; f < faces; f++) {
    const p = f * 24
    for (let side = 0; side < 4; side++) {
      const i = p + 6 * side,
        a = index[i],
        b = index[p + 6 * ((side + 1) % 4)]
      const e = index[i + 1],
        c = index[i + 2]
      if (c !== n + f || e < n + faces || a >= n || a !== index[i + 3] || c !== index[i + 4])
        return full
      const mid = 2 * (e - n)
      mids[mid] = 3 * a
      mids[mid + 1] = 3 * b
    }
    const k = 6 * f
    coarse[k] = coarse[k + 3] = index[p]
    coarse[k + 1] = index[p + 6]
    coarse[k + 2] = coarse[k + 4] = index[p + 12]
    coarse[k + 5] = index[p + 18]
    // Evaluate a face from two opposite edge midpoints, in reverse order.
    mids[2 * f] = 3 * index[p + 1]
    mids[2 * f + 1] = 3 * index[p + 13]
  }
  return {
    n,
    index: coarse,
    fill(out) {
      for (let i = count - 1; i >= n; i--) {
        const p = 2 * (i - n),
          a = mids[p],
          b = mids[p + 1],
          j = 3 * i
        out[j] = 0.5 * (out[a] + out[b])
        out[j + 1] = 0.5 * (out[a + 1] + out[b + 1])
        out[j + 2] = 0.5 * (out[a + 2] + out[b + 2])
      }
    },
  }
}

// The spread pose already pulls the gussets between neighbouring sleeves taut.
// Estimate this initial load from the garment pattern in mm. Set webPrestress
// to zero for a purely relative measure with a unit calibration pose.
function webbing(x, y, side) {
  const gauss = (t) => Math.exp(-t * t)
  const gap = Math.min(Math.abs(x - 20), Math.abs(x + 1), Math.abs(x + 21.5))
  const between = gauss((y - 95 + 0.007 * x * x) / 13) * (0.18 + 0.82 * gauss(gap / 7.2))
  const thumb = 0.67 * gauss((x - 37) / 12) * gauss((y - 55) / 12)
  return Math.max(between, thumb) * (0.8 + 0.2 * Math.abs(side))
}

// Fit a local deformation gradient in yarn coordinates. The 3-D derivatives
// are linear combinations of the outgoing edges, so their weights can be
// frozen once. The live pass only evaluates the metric F^T F, invariant to
// translations and rotations, with no temporal state or per-frame allocations.
export function createStrain(geometry, { webPrestress = 0.2 } = {}) {
  const { position, normal, pattern, sew, region } = geometry.attributes
  const p = position.array,
    N = normal.array
  const cut = pattern.array,
    knit = sew.array,
    zone = region.array
  const { n, index, fill } = sampleGrid(geometry.index.array, position.count)
  const { offsets, ids } = topology(index, n)
  const w = new Float32Array(ids.length * 2)
  const field = new BufferAttribute(new Float32Array(position.count * 3), 3)
  geometry.setAttribute('strain', field)

  for (let i = 0; i < n; i++) {
    const j = 3 * i,
      first = offsets[i],
      last = offsets[i + 1]
    const nx = N[j],
      ny = N[j + 1],
      nz = N[j + 2]
    // Any orthonormal tangent basis works here. Recover the actual yarn
    // directions from the material distance map rather than world axes.
    let ux = nz,
      uy = 0,
      uz = -nx
    if (Math.abs(ny) > 0.9) {
      ux = -ny
      uy = nx
      uz = 0
    }
    const inv = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz + 1e-24)
    ux *= inv
    uy *= inv
    uz *= inv
    const vx = ny * uz - nz * uy,
      vy = nz * ux - nx * uz,
      vz = nx * uy - ny * ux
    const sleeve = zone[j]
    let xx = 0,
      xy = 0,
      yy = 0,
      xt = 0,
      yt = 0
    for (let a = first; a < last; a++) {
      const k = ids[a]
      const dx = p[k] - p[j],
        dy = p[k + 1] - p[j + 1],
        dz = p[k + 2] - p[j + 2]
      const x = dx * ux + dy * uy + dz * uz,
        y = dx * vx + dy * vy + dz * vz
      // Weight by inverse squared distance to avoid bias on irregular webs.
      const weight = 1 / (dx * dx + dy * dy + dz * dz + 0.0001)
      const t = (1 - sleeve) * (cut[k + 1] - cut[j + 1]) + sleeve * (knit[k + 2] - knit[j + 2])
      w[2 * a] = x * weight
      w[2 * a + 1] = y * weight
      xx += weight * x * x
      xy += weight * x * y
      yy += weight * y * y
      xt += weight * x * t
      yt += weight * y * t
    }
    if (xx * yy - xy * xy < 1e-8) {
      w.fill(0, 2 * first, 2 * last)
      continue
    }
    let gx = yy * xt - xy * yt,
      gy = xx * yt - xy * xt
    if (gx * gx + gy * gy < 1e-12) {
      gx = 0
      gy = 1
    }
    // Combined least-squares inverse and rotation into longitudinal and
    // transverse directions. Remove residual curvature bias by orthonormalizing
    // these same stencils on the reference mesh below.
    const ax = gx * yy - gy * xy,
      ay = gy * xx - gx * xy
    const bx = gy * yy + gx * xy,
      by = -gx * xx - gy * xy
    let lx = 0,
      ly = 0,
      lz = 0,
      tx = 0,
      ty = 0,
      tz = 0
    for (let a = first; a < last; a++) {
      const k = ids[a],
        x = w[2 * a],
        y = w[2 * a + 1]
      const l = ax * x + ay * y,
        t = bx * x + by * y
      w[2 * a] = l
      w[2 * a + 1] = t
      const dx = p[k] - p[j],
        dy = p[k + 1] - p[j + 1],
        dz = p[k + 2] - p[j + 2]
      lx += l * dx
      ly += l * dy
      lz += l * dz
      tx += t * dx
      ty += t * dy
      tz += t * dz
    }
    const l2 = lx * lx + ly * ly + lz * lz
    const skew = (tx * lx + ty * ly + tz * lz) / l2
    tx -= skew * lx
    ty -= skew * ly
    tz -= skew * lz
    const load = webPrestress * webbing(cut[j], cut[j + 1], knit[j])
    const sl = (1 + 0.3 * load) / Math.sqrt(l2)
    const st = (1 + load) / Math.sqrt(tx * tx + ty * ty + tz * tz)
    for (let a = first; a < last; a++) {
      w[2 * a + 1] = (w[2 * a + 1] - skew * w[2 * a]) * st
      w[2 * a] *= sl
    }
  }
  function update() {
    const out = field.array,
      q = position.array
    for (let i = 0; i < n; i++) {
      const j = 3 * i,
        x = q[j],
        y = q[j + 1],
        z = q[j + 2],
        last = offsets[i + 1]
      let lx = 0,
        ly = 0,
        lz = 0,
        tx = 0,
        ty = 0,
        tz = 0
      for (let a = offsets[i]; a < last; a++) {
        const k = ids[a],
          l = w[2 * a],
          t = w[2 * a + 1]
        const dx = q[k] - x,
          dy = q[k + 1] - y,
          dz = q[k + 2] - z
        lx += l * dx
        ly += l * dy
        lz += l * dz
        tx += t * dx
        ty += t * dy
        tz += t * dz
      }
      const along = Math.sqrt(lx * lx + ly * ly + lz * lz)
      const across = Math.sqrt(tx * tx + ty * ty + tz * tz)
      // Angular shear is signed cosine of the angle between the two yarns.
      // Bound extreme compressions at inside folds and ignore degenerate fans.
      if (!(along * across > 1e-8)) {
        out[j] = out[j + 1] = 1
        out[j + 2] = 0
      } else {
        out[j] = Math.max(0.6, Math.min(1.65, along))
        out[j + 1] = Math.max(0.6, Math.min(1.65, across))
        out[j + 2] = Math.max(
          -0.72,
          Math.min(0.72, (lx * tx + ly * ty + lz * tz) / (along * across)),
        )
      }
    }
    if (fill) fill(out)
    field.needsUpdate = true
  }
  update()
  return update
}
