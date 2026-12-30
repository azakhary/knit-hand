import { cutPattern } from '../src/folds.js'
import * as T from 'three'
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync, writeSync } from 'node:fs'
import { buildHand } from '../src/hand.js'
import { frames } from '../src/motion.js'
import { createStrain } from '../src/strain.js'
const dir = 'build/'
mkdirSync(dir, { recursive: true })
const hand = buildHand(new T.MeshBasicMaterial())
const g = hand.mesh.geometry,
  a = g.attributes,
  n = a.position.count
const write = (name, data) => writeFileSync(dir + name, data)
const scalar = (f) => Float32Array.from({ length: n }, (_, i) => f(i))
write(
  'zone.f32',
  scalar((i) => (a.region.getX(i) > 0.55 ? Math.round(a.zone.getX(i) / a.region.getX(i)) : 0)),
)
write('tri.u32', new Uint32Array(g.index.array))
write(
  'end.f32',
  scalar((i) => -a.region.getZ(i)),
)
write('pattern.f32', a.pattern.array)
write('sew.f32', a.sew.array)
const pos = openSync(dir + 'skin.f32', 'w'),
  norm = openSync(dir + 'normal.f32', 'w')
const strain = openSync(dir + 'strain.f32', 'w')
const P = a.position.clone(),
  N = a.position.clone()
let metric
for (let i = 0; i < frames; i++) {
  hand.deform(i)
  if (!metric) {
    const data = readFileSync('assets/tailor.bin')
    const cut = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    write('cut.f32', cut)
    write('relief.f32', cutPattern(hand.mesh, cut))
    write('trim.f32', a.trim.array)
    metric = createStrain(g)
  }
  metric()
  hand.mesh.updateWorldMatrix(true, false)
  const M = hand.mesh.matrixWorld
  P.copyArray(a.position.array).applyMatrix4(M)
  N.copyArray(a.normal.array).transformDirection(M)

  writeSync(pos, P.array)
  writeSync(norm, N.array)
  writeSync(strain, a.strain.array)
}
for (const fd of [pos, norm, strain]) closeSync(fd)
console.log(n, 'vertices', frames, 'poses')
