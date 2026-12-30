import * as T from 'three'

// The surface maps describe the yarn. This layer is only for protruding ends,
// trapped lint and occasional grains. All lengths in the glove frame are mm.
export function createLint(mesh) {
  const cloth = mesh.geometry
  const { position, normal, region, pattern, sew, trim, cut, crest } = cloth.attributes
  const index = cloth.index.array
  let seed = 0x653ac1e1
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const ridge = (offset, width) => Math.exp(-((offset / width) ** 2))
  const anchors = [],
    style = [],
    shape = []

  function catchLint(ia, ib, ic, u, v, w, dust, tuft = 0) {
    const angle = 2 * Math.PI * rand()
    const add = (angle, radius, length, lift, tone, opacity) => {
      anchors.push(3 * ia, 3 * ib, 3 * ic, u, v, w)
      shape.push(radius, length, lift, (rand() - 0.5) * 0.76)
      style.push(Math.cos(angle), Math.sin(angle), tone, opacity)
    }
    if (tuft) {
      // A compact pill with separated, unevenly combed ends. Keep all of
      // them rooted on the same crossing, even with the finger fully curled.
      add(angle, 0.2 * tuft, 0, 0.135 * tuft, 0.25, 0.71)
      for (let k = 0; k < 5; ++k) {
        const turn = angle + (k % 2) * Math.PI + (rand() - 0.5) * 1.7
        add(
          turn,
          (0.03 + 0.034 * rand()) * tuft,
          (0.18 + 0.31 * rand()) * tuft,
          (0.11 + 0.15 * rand()) * tuft,
          0.19 + 0.12 * rand(),
          0.53 + 0.27 * rand(),
        )
      }
    } else if (dust) {
      const radius = 0.055 + 0.107 * rand() ** 2
      add(angle, radius, 0, radius * 0.74, 0.134 + 0.15 * rand() ** 2, 0.48 + 0.29 * rand())
    } else {
      const length = 0.24 + 0.71 * rand() ** 2
      add(
        angle,
        0.017 + 0.032 * rand() ** 2,
        length,
        0.08 + 0.24 * rand() ** 2,
        0.074 + 0.19 * rand() ** 2,
        0.49 + 0.37 * rand(),
      )
      if (rand() < 0.07) add(angle + 0.52, 0.025, length * 0.76, 0.15, 0.16, 0.67)
    }
  }

  // Tufts at the index side stitch and little finger lip, measured in the
  // garment chart (digit length, angle in degrees, mm from the end, scale).
  const snags = [
    [88, -107, 2.03, 0.79],
    [88, -88, 3.06, 0.84],
    [88, -94, 4.5, 0.97],
    [88, -91, 5.41, 1.23],
    [88, -97, 5.95, 0.95],
    [88, -95, 6.51, 0.65],
    [88, -81, 19.9, 0.6],
    [88, -70, 21, 0.56],
    [95, -81, 2.5, 0.67],
    [95, -88, 3.2, 0.78],
    [95, -90, 4, 0.51],
    [72, 39, 20, 0.78],
  ]
  const angle = (i) => (Math.atan2(sew.getX(i), sew.getY(i)) * 180) / Math.PI
  const chart = (v, i) => v.set(angle(i), -region.getZ(i), 0)
  const p = new T.Vector3(),
    weights = new T.Vector3()
  const ab = new T.Vector3(),
    ac = new T.Vector3(),
    a = new T.Vector3(),
    dn = new T.Vector3()
  for (let i = 0; i < index.length; i += 3) {
    const ia = index[i],
      ib = index[i + 1],
      ic = index[i + 2]
    a.fromBufferAttribute(position, ia)
    ab.fromBufferAttribute(position, ib).sub(a)
    ac.fromBufferAttribute(position, ic).sub(a)
    dn.fromBufferAttribute(normal, ib).sub(a.fromBufferAttribute(normal, ia))
    const convex = T.MathUtils.smoothstep(dn.dot(ab) / (ab.lengthSq() + 0.001), 0.025, 0.16)
    const area = 0.5 * ab.cross(ac).length()
    if (area < 0.002) continue

    // Resolve each catch once by interpolating inside its sewn triangle.
    const x = pattern.getX(ia),
      y = pattern.getY(ia),
      z = pattern.getZ(ia)
    const finger = region.getX(ia) > 0.95
    const dist = -region.getZ(ia),
      along = sew.getZ(ia)
    if (finger && dist < 23) {
      for (let s = snags.length - 1; s >= 0; --s) {
        const [len, theta, end, scale] = snags[s]
        if (
          Math.abs(along + dist - len) > 0.1 ||
          Math.abs(end - dist) > 3 ||
          Math.abs(angle(ia) - theta) > 15
        )
          continue
        if (
          !T.Triangle.getBarycoord(
            p.set(theta, end, 0),
            chart(a, ia),
            chart(ab, ib),
            chart(ac, ic),
            weights,
          )
        )
          continue
        const { x: u, y: v, z: w } = weights
        if (Math.min(u, v, w) < -1e-5) continue
        catchLint(ia, ib, ic, u, v, w, true, scale)
        snags.splice(s, 1)
      }
    }

    // Use the actual moulding, fold heights and stitched hems. Loose fibres
    // gather just outside the join, leaving the rubber centres almost bare.
    const hem = cut.getX(ia)
    const seam = finger
      ? ridge(trim.getX(ia) - 0.5, 1.35) + ridge(trim.getY(ia), 0.096)
      : ridge(trim.getZ(ia), 2.1) + ridge(hem, 0.95)
    const wear = Math.min(1, trim.getW(ia) + Math.max(0, crest.getX(ia)))
    const exposed = Math.min(1, seam + wear + 0.22 * convex)
    const sole = !finger && z < -5 && hem > 0.7
    const cap = finger && trim.getX(ia) > 1
    const patch = 0.8 + 0.33 * Math.sin(0.55 * x + 0.25 * y) + 0.27 * Math.cos(0.71 * y - 0.15 * z)
    const edgeDust = cap ? 0.26 * ridge(dist - 3, 3.1) * ridge(sew.getY(ia), 0.45) : 0
    const density = (0.056 + 0.052 * convex + 0.248 * seam + 0.23 * wear + edgeDust) * patch
    const count = Math.floor(
      rand() + area * density * (sole ? 0.08 : cap ? 0.45 + 0.53 * exposed : 1),
    )
    for (let j = 0; j < count; ++j) {
      const u = Math.sqrt(rand()),
        v = u * rand()
      const dust = sole || (cap && seam < 0.34) || rand() < 0.14 + 0.17 * exposed
      const tuft = !sole && rand() < 0.028 * exposed ** 2 ? 0.55 + 0.25 * rand() : 0
      catchLint(ia, ib, ic, 1 - u, u - v, v, dust, tuft)
    }
  }

  // One draw for both types. A grain is a soft elliptical fleck and an end
  // is a bent 3D ribbon. Broaden subpixel footprints and conserve coverage
  // to avoid flickering as the wrist turns or the camera pulls back.
  const geo = new T.InstancedBufferGeometry()
  geo.instanceCount = anchors.length / 6
  const root = new Float32Array(3 * geo.instanceCount)
  const axis = new Float32Array(root.length),
    edge = new Float32Array(root.length)
  const bind = (key, data) => {
    const attr = new T.InstancedBufferAttribute(data, 3).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(key, attr)
    return attr
  }
  const base = bind('basePoint', root),
    nrm = bind('outward', axis),
    dir = bind('course', edge)
  geo.setAttribute('shape', new T.InstancedBufferAttribute(new Float32Array(shape), 4))
  geo.setAttribute('styleData', new T.InstancedBufferAttribute(new Float32Array(style), 4))
  const corners = [],
    faces = []
  for (let i = 0; i <= 4; ++i) {
    corners.push(i * 0.25, -1, 0, i * 0.25, 1, 0)
    const k = i * 2
    if (i) faces.push(k - 2, k, k - 1, k - 1, k, k + 1)
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(corners, 3))
  geo.setIndex(faces)
  const viewport = new T.Vector4()
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { viewport: { value: viewport } },
    vertexShader: `
      attribute vec3 basePoint, outward, course;
      attribute vec4 shape, styleData;
      uniform vec4 viewport;
      varying vec4 tint;
      varying vec2 coord;
      varying float particle;
      void main() {
        float s = position.x, t = 2.*s-1.;
        particle = float(shape.y == 0.);
        vec3 N = normalize(outward);
        vec3 X = normalize(course - N*dot(course,N) + vec3(1.e-7));
        vec3 T = X*styleData.x + cross(N,X)*styleData.y;
        vec3 bend = cross(N,T)*shape.w*shape.y + N*shape.z;
        vec3 delta = T*shape.y + N*shape.z*.33;
        vec3 loc = basePoint + N*.014 + delta*s + 4.*s*(1.-s)*bend;
        if (particle > .5) loc = basePoint + N*shape.z;
        vec3 v = (modelViewMatrix*vec4(loc,1.)).xyz;
        vec2 slope = (mat3(modelViewMatrix)*(delta-4.*t*bend)).xy;
        vec2 perp = normalize(vec2(-slope.y,slope.x)+vec2(1.e-9));
        vec3 worldN = normalize(mat3(modelMatrix)*N);
        float key = max(dot(worldN, normalize(vec3(-.86,1.,.83))), 0.);
        float fill = max(dot(worldN, normalize(vec3(.86,.57,-.35))), 0.);
        float facing = dot(normalize(normalMatrix*N),normalize(-v));
        float pixel = .0005*viewport.w*projectionMatrix[1][1]/max(-v.z,.01);
        float r = shape.x*pixel;
        float width = max(1.22, r+.57);
        vec2 grainAxis = normalize((mat3(modelViewMatrix)*T).xy+vec2(1.e-9));
        vec2 fleck = grainAxis*t*1.18+vec2(-grainAxis.y,grainAxis.x)*position.y*.91;
        vec2 offset = mix(perp*position.y, fleck, particle);
        gl_Position = projectionMatrix*vec4(v,1.);
        gl_Position.xy += offset*width*2.*gl_Position.w/viewport.zw;
        float coverage = min(1., 1.8*r/width);
        float fade = smoothstep(-.28,.11,facing) * mix(coverage,coverage*coverage,particle);
        float scatter = .34 + key*.66 + fill*.41 + .10*pow(1.-clamp(facing,0.,1.),2.);
        coord = vec2(t,position.y);
        tint = vec4(vec3(1.,.955,.86)*styleData.z*scatter, styleData.w*fade);
      }
    `,
    fragmentShader: `
      varying vec4 tint;
      varying vec2 coord;
      varying float particle;
      void main(){
        float r2 = coord.y*coord.y + mix(.21,1.,particle)*coord.x*coord.x;
        gl_FragColor = vec4(tint.rgb,tint.a*(1.-smoothstep(.025,1.,r2)));
      }
    `,
  })
  const fibers = new T.Mesh(geo, material)
  fibers.name = 'Nap · trapped lint and broken filaments'
  fibers.frustumCulled = false
  fibers.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport)
  }
  mesh.add(fibers)

  const refs = new Float32Array(anchors)
  function update() {
    const p = position.array,
      n = normal.array
    for (let i = 0, k = 0; i < refs.length; i += 6) {
      const a = refs[i],
        b = refs[i + 1],
        c = refs[i + 2]
      const u = refs[i + 3],
        v = refs[i + 4],
        w = refs[i + 5]
      for (let j = 0; j < 3; j++, k++) {
        root[k] = u * p[a + j] + v * p[b + j] + w * p[c + j]
        axis[k] = u * n[a + j] + v * n[b + j] + w * n[c + j]
        edge[k] = p[b + j] - p[a + j]
      }
    }
    base.needsUpdate = nrm.needsUpdate = dir.needsUpdate = true
  }
  update()
  return update
}
