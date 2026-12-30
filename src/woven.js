import * as T from 'three'
import { colours } from './strain-colour.js'
// A material chart in millimetres, centred at vertex 1364, on the dorsal
// index sleeve. Cache barycentric weights once. Re-evaluate those points
// on the actual posed and wrinkled triangles for every frame.
const side = 101,
  radius = 10,
  tau = 2 * Math.PI
function binding(mesh) {
  const g = mesh.geometry,
    { sew, position, region, normal, strain } = g.attributes
  const chart = (i) => [
    (Math.atan2(sew.getX(i), sew.getY(i)) * 62) / tau,
    sew.getZ(i) - sew.getZ(1364),
  ]
  const tri = g.index.array,
    pins = []
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t],
      b = tri[t + 1],
      c = tri[t + 2]
    if (Math.abs(sew.getZ(a) - region.getZ(a) - 88) > 0.3 || region.getX(a) < 0.99) continue
    const [x, y] = chart(a),
      [x1, y1] = chart(b),
      [x2, y2] = chart(c)
    if (Math.abs(x) > 14 || Math.abs(y) > 14) continue
    const ux = x1 - x,
      uy = y1 - y,
      vx = x2 - x,
      vy = y2 - y,
      D = ux * vy - vx * uy
    if (Math.abs(D) < 1e-8) continue
    const ix = (X) => 0.5 * (side - 1) * (1 + X / radius)
    const bounds = (x, a, b) => [
      Math.max(0, Math.floor(ix(Math.min(x, a, b)))),
      Math.min(side - 1, Math.ceil(ix(Math.max(x, a, b)))),
    ]
    const [m, M] = bounds(x, x1, x2),
      [n, N] = bounds(y, y1, y2)
    for (let j = n; j <= N; j++)
      for (let i = m; i <= M; i++) {
        const X = radius * ((2 * i) / (side - 1) - 1) - x,
          Y = radius * ((2 * j) / (side - 1) - 1) - y
        const v = (X * vy - Y * vx) / D,
          w = (Y * ux - X * uy) / D,
          u = 1 - v - w
        if (Math.min(u, v, w) > -0.00001) pins[i + j * side] = [3 * a, 3 * b, 3 * c, u, v, w]
      }
  }
  if (pins.filter(Boolean).length !== side * side)
    throw Error('Chart has missing samples ' + pins.filter(Boolean).length)
  function texture() {
    const map = new T.DataTexture(
      new Float32Array(side * side * 4),
      side,
      side,
      T.RGBAFormat,
      T.FloatType,
    )
    map.magFilter = map.minFilter = T.LinearFilter
    return map
  }
  const pos = texture(),
    norm = texture()
  function update() {
    const P = position.array,
      N = normal.array,
      E = strain.array
    const pp = pos.image.data,
      nn = norm.image.data
    for (let i = 0; i < pins.length; i++) {
      const [a, b, c, x, y, z] = pins[i],
        k = 4 * i
      for (let j = 0; j < 3; j++) {
        pp[k + j] = x * P[a + j] + y * P[b + j] + z * P[c + j]
        nn[k + j] = x * N[a + j] + y * N[b + j] + z * N[c + j]
      }
      pp[k + 3] = x * E[a] + y * E[b] + z * E[c]
      nn[k + 3] = x * E[a + 1] + y * E[b + 1] + z * E[c + 1]
    }
    pos.needsUpdate = norm.needsUpdate = true
  }
  return { pos, norm, update }
}
export async function woven(mesh) {
  const bind = binding(mesh)
  const u = {
    skinP: { value: bind.pos },
    skinN: { value: bind.norm },
    heatY: { value: 0 },
    correctY: { value: 1 },
    layerY: { value: 0 },
  }
  const loader = new T.TextureLoader()
  await Promise.all(
    ['strand', 'normal', 'height', 'roughness'].map(async (name) => {
      const tex = await loader.loadAsync(
        new URL('../assets/ply-' + name + '.jpg', import.meta.url).href,
      )
      tex.wrapS = T.RepeatWrapping
      tex.anisotropy = 8
      u[name + 'Fiber'] = { value: tex }
    }),
  )
  const rows = 11,
    steps = 10 * 64,
    around = 16
  const attr = new Float32Array(rows * (steps + 1) * (around + 1) * 3),
    faces = new Uint32Array(6 * rows * steps * around)
  let v = 0,
    b = 0
  for (let row = -5; row <= 5; row++)
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= around; j++) {
        const k = v / 3
        attr[v++] = i / 64 - 5
        attr[v++] = (j * tau) / around
        attr[v++] = row
        if (i < steps && j < around) {
          faces[b++] = k
          faces[b++] = k + around + 1
          faces[b++] = k + 1
          faces[b++] = k + 1
          faces[b++] = k + around + 1
          faces[b++] = k + around + 2
        }
      }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(attr, 3))
  geo.setAttribute('normal', geo.attributes.position)
  geo.setIndex(new T.BufferAttribute(faces, 1))
  const defs = `
 uniform float correctY;
 uniform sampler2D skinP,skinN,heightFiber;

 varying vec4 strandK;
 varying vec3 fibreK;
 vec2 gridXY(vec2 xy){return .5+xy*(5./101.);}
 vec3 yarnPath(float s,float j,out vec3 axis,out float strainK,out float relief){
    float phase=6.2831853*s;
    vec2 at=vec2(s*(32./30.),j*.8);
    vec2 coord=gridXY(at);
    float stretch=texture2D(skinP,coord).w;
    float tension=clamp(stretch-1.,-.25,.68);
    // Flatten the crowns under load. Because we map the centre line
    // before adding the cross section, the gauge stays in local mm.
    at.x+=(.249-.118*tension)*sin(2.*phase);
    at.y+=(.706-.064*tension)*cos(phase);
    vec4 p=texture2D(skinP,gridXY(at));
    axis=normalize(texture2D(skinN,gridXY(at)).xyz);
    strainK=p.w-1.;
    relief=-tanh(1.65*cos(2.*phase));
    float edge=1.-smoothstep(3.8,5.1,max(abs(at.x),abs(at.y)));
    float h=.35+(.208-.064*tension)*relief;
    return p.xyz+axis*(h-(1.-edge)*.91);
 }
 void geometryK(vec3 a,out vec3 p,out vec3 n){
   vec3 axis,na,nb;float loadY,relief,r0,e0,r1,e1;
   vec3 centre=yarnPath(a.x,a.z,axis,loadY,relief);
   vec3 along=normalize(yarnPath(a.x+.004,a.z,na,e0,r0)-yarnPath(a.x-.004,a.z,nb,e1,r1));
   vec3 sideK=normalize(cross(along,axis)),upK=cross(sideK,along);
   vec2 uv=vec2(1.92*a.x+.318*a.z,.488+.207*cos(a.y));
   float turn=3.*(a.y-1.5708)+50.26548*uv.x;
   float h=texture2D(heightFiber,uv).r;
   float groove=pow(.5-.5*cos(turn),3.);
   float radius=.144-.019*groove+.026*(h-.57)+.002*sin(41.*a.x+a.z);
   vec3 dir=cos(a.y)*sideK+sin(a.y)*upK;
   n=normalize(dir+(.27*sin(turn)*groove)*(-sin(a.y)*sideK+cos(a.y)*upK));
   // With correction disabled, the cross-section follows the same
   // longitudinal strain as the surrounding chart.
   vec3 lengthAxis=normalize(texture2D(skinP,gridXY(vec2(a.x*1.0667,a.z*.8+.1))).xyz
        - texture2D(skinP,gridXY(vec2(a.x*1.0667,a.z*.8-.1))).xyz);
   vec3 offset=dir+(1.-correctY)*loadY*dot(dir,lengthAxis)*lengthAxis;
   p=centre+radius*offset;
   strandK=vec4(uv,loadY,relief);fibreK=normalMatrix*along;
 }`
  const mat = new T.MeshPhysicalMaterial({
    roughness: 0.76,
    sheen: 0.28,
    sheenColor: 0x9b9896,
    sheenRoughness: 0.7,
  })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader =
      defs +
      '\n' +
      s.vertexShader
        .replace('void main() {', 'void main(){vec3 ptK,nK;geometryK(position,ptK,nK);')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=nK;')
        .replace('#include <begin_vertex>', 'vec3 transformed=ptK;')
    s.fragmentShader =
      colours +
      `
   uniform float heatY,layerY;
   uniform sampler2D normalFiber,roughnessFiber,strandFiber;
   varying vec4 strandK;varying vec3 fibreK;\n` +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
    float tone=texture2D(strandFiber,strandK.xy,.55).r;
    diffuseColor.rgb=vec3(.47,.46,.45)*pow(.045+.81*tone,2.13);
   `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
    vec3 tangentY=normalize(fibreK-dot(normal,fibreK)*normal);
    vec2 slope=texture2D(normalFiber,strandK.xy,.78).xy*2.-1.;
    normal=normalize(normal+.395*(slope.x*tangentY+slope.y*cross(normal,tangentY)));
   `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor=.49+.35*texture2D(roughnessFiber,strandK.xy,.68).r;',
        )
        .replace(
          '#include <opaque_fragment>',
          `
      outgoingLight=heatLayer(outgoingLight,strandK.z,heatY)*(.6+.38*strandK.w);
      if(layerY==2.)outgoingLight=pow(.5+.5*normal,vec3(2.));
      if(layerY==3.)outgoingLight=vec3(pow(roughnessFactor,3.));
      if(layerY==4.)outgoingLight=vec3(.04+.44*smoothstep(-1.,1.,strandK.w));
      if(layerY==5.)outgoingLight=vec3(tone*tone);
      #include <opaque_fragment>`,
        )
  }
  const yarn = new T.Mesh(geo, mat)
  yarn.frustumCulled = false
  yarn.receiveShadow = true
  yarn.visible = false
  mesh.add(yarn)
  return {
    yarn,
    update(layer, correction) {
      bind.update()
      yarn.visible = true
      u.heatY.value = layer === 1 ? 1 : 0
      u.correctY.value = correction
      u.layerY.value = layer
    },
  }
}
