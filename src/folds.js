import { threads } from './threads.js'
import * as T from 'three'
import { createLint } from './lint.js'

const { sin, cos, exp, abs, max, min } = Math
const bell = (x, w) => exp((-x * x) / (w * w))
const ramp = (lo, hi, x) => T.MathUtils.smoothstep(x, lo, hi)
function pucker(x, w = 1.5) {
  return bell(x, w) - 0.66 * bell(x - 1.53 * w, w * 0.71) + 0.26 * bell(x - 2.45 * w, w * 0.72)
}
// Compute the pattern on the rest garment. The folds are attached to yarn
// rows, then their amplitudes respond to compression and tension every frame.
export function cutPattern(mesh, cut) {
  const g = mesh.geometry,
    a = g.attributes
  const count = a.position.count
  if (cut.length !== count) throw Error('Pattern and glove topology differ')
  g.setAttribute('cut', new T.BufferAttribute(cut, 1))
  const details = new Float32Array(count * 4)
  const relief = new Float32Array(count * 3)
  g.setAttribute('lay', a.position.clone())
  g.setAttribute('grainDir', a.normal.clone())
  for (let i = 0; i < count; i++) {
    const j = i * 3
    const X = a.pattern.array,
      Y = a.sew.array,
      B = a.region.array
    const x = X[j],
      y = X[j + 1],
      z = X[j + 2],
      s = Y[j],
      c = Y[j + 1],
      t = Y[j + 2],
      f = B[j],
      end = -B[j + 2]
    const d = Math.max(0, Math.min(4, Math.round(a.zone.array[i] / Math.max(f, 0.01)) - 1))
    const thumb = d === 0
    const front = ramp(-4, 9, z),
      outside = 1 - ramp(-5, 4, z)
    const cover = ramp(0.95, 1, f)
    const cap =
      [26, 25.5, 27.3, 25.8, 20.6][d] -
      end +
      (d === 4 ? 1.6 * s : 0.42 * s) +
      0.17 * cos(7 * s + 4 * c)
    const seam = c + (thumb ? 0.12 : 0.035) + 0.014 * sin(1.25 * t)
    const cuff =
      32 - y - 17.5 * ramp(15, 30, x) + 0.7 * sin(x * 0.2) + 0.24 * sin(z * 0.53 + x * 0.31)
    const hem = cut[i]
    let loft = 0.38 * ramp(-0.72, 0.72, hem) + 0.13 * bell(hem, 0.8)
    const tone =
      sin(0.54 * x + 0.26 * y) * sin(0.42 * y + 0.43 * z) +
      0.52 * sin(0.83 * z - 0.63 * y - 0.37 * x)
    loft += tone * 0.085
    let fold = 0,
      wear = 0
    if (f > 0.8) {
      const ph = [73, 42.8, 43, 41.1, 32.7][d]
      const at =
        t - ph - (d === 4 ? 0.9 * s - 2.2 * s * s : d === 3 ? 1.9 * s : -1.2 * s + 0.5 * cos(c * 4))
      const pip = pucker(at, 1.24)
      const back = ramp(-0.89, 0.52, c)
      // Ease the sewn creases around the sides. A continuous ridge around
      // the sleeve reads as a second hinge on a foreshortened finger.
      fold += pip * [0.37, 0.18, 0.22, 0.26, 0.25][d] * (0.18 + 0.82 * back)
      fold +=
        pucker(t - ([37, 7, 9, 7.3, 5.1][d] + 2.4 * s), 1.74) *
        [0.25, 0.21, 0.25, 0.28, 0.32][d] *
        back
      fold += (d === 1 ? 0.04 : 0.14) * pucker(cap - 0.8, 1.12) * (0.65 + 0.35 * s)
      if (thumb)
        fold +=
          (0.27 * pucker(t - 79 + 0.86 * s) + 0.23 * pucker(t - 63 - 1.4 * s)) *
          ramp(-1, 0, s + 1) *
          back
      loft += 0.075 * ramp(-0.45, 0.55, cap) + 0.205 * bell(seam, 0.107) * ramp(0, 3, end)
      wear += 0.55 * bell(at, 1.5) * back + 0.38 * bell(cap - 0.65, 1)
      if (d === 3) wear += 1.8 * bell(t - 65.8, 3) * bell(s - 0.22, 0.48) * back
      if (d === 0) fold += 0.7 * bell(t - 76.4, 1.7) * bell(c + 0.32, 0.25)
    }
    const ulna = front * (1 - ramp(-36, -22, x))
    fold +=
      ulna *
      (1.36 * pucker(y - 80.5 - 0.42 * (x + 31), 1.86) +
        0.57 * pucker(y - 72 - 0.56 * (x + 31), 1.64))
    wear += ulna * bell(y - 77.3 + 0.25 * (x + 35), 1.35)
    fold += front * 0.17 * pucker(y - 69 - 0.22 * x, 2.4) * bell(x - 12, 20)
    const wrist = ramp(-34, -10, y) * (1 - ramp(12, 39, y))
    fold +=
      wrist *
      ((0.41 + 0.94 * ramp(10, 27, abs(x))) * pucker(y - 7 - 0.33 * z - 3 * sin(x * 0.23), 2.12) +
        0.64 * pucker(y - 15 - 0.22 * z - 1.3 * cos(x * 0.35), 1.61))
    loft += 0.27 * ramp(-1, 1, cuff) + 0.23 * bell(cuff, 0.97)
    loft += 0.42 * outside * ramp(-0.5, 1, hem)
    loft -= 0.26 * (1 - ramp(-31, -25, y))
    details.set([cap, seam, cuff, wear], 4 * i)
    relief.set([loft, fold, min(1, abs(fold))], j)
  }
  g.setAttribute('trim', new T.BufferAttribute(details, 4))
  const crest = new T.BufferAttribute(new Float32Array(count), 1)
  g.setAttribute('crest', crest)
  return relief
}
export function tailoring(mesh, cut, cache, { fine = true } = {}) {
  const g = mesh.geometry,
    a = g.attributes,
    count = a.position.count
  const relief = cutPattern(mesh, cut)
  const { h: height, warp, weft, shear, frames } = cache
  g.setAttribute('strain', new T.BufferAttribute(new Float32Array(3 * count), 3))
  const crest = a.crest
  let updateLint, updateThreads
  return (frame) => {
    const k = Math.floor(frame),
      t = frame - k,
      w = 1 - t
    const u = count * k,
      v = count * ((k + 1) % frames)
    const p = a.position.array,
      n = a.normal.array,
      e = a.strain.array
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const m = i + u,
        r = i + v
      e[j] = 1 + (w * warp[m] + t * warp[r]) / 106
      e[j + 1] = 1 + (w * weft[m] + t * weft[r]) / 106
      e[j + 2] = (w * shear[m] + t * shear[r]) / 106
      const welt = relief[j + 1] + (w * height[m] + t * height[r]) / 512
      const h = relief[j] + welt
      crest.array[i] = welt
      p[j] += h * n[j]
      p[j + 1] += h * n[j + 1]
      p[j + 2] += h * n[j + 2]
    }
    a.strain.needsUpdate = crest.needsUpdate = true
    a.position.needsUpdate = true
    g.computeVertexNormals()
    if (!fine) return
    if (!updateThreads) updateThreads = threads(mesh)
    else updateThreads()
    if (!updateLint) updateLint = createLint(mesh)
    else updateLint()
  }
}
