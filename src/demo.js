import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildHand } from './hand.js'
import { frames, fps } from './motion.js'
import { clothCache } from './cache.js'
import { tailoring } from './folds.js'
import { textile } from './textile.js'
import { woven } from './woven.js'

const el = (id) => document.getElementById(id)
const V = T.Vector3,
  canvas = el('stage')
const buttons = Array.from(document.querySelectorAll('nav button'))
async function start() {
  const r = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  r.setClearColor(0, 0)
  r.toneMapping = T.ACESFilmicToneMapping
  r.shadowMap.enabled = true
  r.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(25, 1, 5, 1600)
  const controls = new OrbitControls(cam, canvas)
  controls.enablePan = false
  controls.minDistance = 52
  controls.maxDistance = 1300
  const [surface, pattern] = await Promise.all([
    textile(),
    fetch(new URL('../assets/tailor.bin', import.meta.url)).then((r) => r.arrayBuffer()),
  ])
  const hand = buildHand(surface.mat),
    { mesh } = hand,
    A = mesh.geometry.attributes
  const cache = await clothCache(A.position.count, frames)
  const cloth = tailoring(mesh, new Float32Array(pattern), cache)
  const patch = await woven(mesh)
  const pivot = new T.Group()
  pivot.add(mesh)
  mesh.position.y = -66

  scene.add(pivot)
  const hem = new T.Mesh(
    new T.TorusGeometry(31.15, 2.25, 18, 144),
    new T.MeshStandardMaterial({ color: 0x303034, roughness: 0.82 }),
  )
  hem.rotation.x = Math.PI / 2
  mesh.add(hem)
  const lining = new T.Mesh(
    new T.CircleGeometry(31.3, 120),
    new T.MeshBasicMaterial({ color: 0x19191a, side: T.DoubleSide }),
  )
  hem.add(lining)
  const env = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(r)
  scene.environment = pmrem.fromScene(env).texture
  scene.environmentIntensity = 0.54
  env.dispose()
  pmrem.dispose()
  function sun(x, y, z, power, color, shadow = false) {
    const light = new T.DirectionalLight(color, power)
    light.position.set(x, y, z)
    light.castShadow = shadow
    if (shadow) {
      light.shadow.mapSize.setScalar(1536)
      Object.assign(light.shadow.camera, {
        left: -153,
        right: 153,
        top: 153,
        bottom: -153,
        near: 8,
        far: 1200,
      })
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.normalBias = 0.16
      light.shadow.bias = -0.0001
    }
    scene.add(light)
    return light
  }
  sun(-320, 410, 245, 4.3, 0xfff4e6, true)
  sun(330, 140, -280, 3.5, 0xe5edff)
  sun(120, -240, 120, 0.78, 0xecf3ff)
  scene.add(new T.HemisphereLight(0xf5f7ff, 0xfff7ee, 0.48))
  // Render a second, orthogonal camera from the moving knuckle. Composite
  // the round crop in screen coordinates, sharing the main WebGL context.
  const macro = new T.OrthographicCamera(-2.35, 2.35, 2.35, -2.35, 0.1, 50)
  const overlay = new T.Scene(),
    clipCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const rt = new T.WebGLRenderTarget(640, 640, { samples: 4, type: T.HalfFloatType })
  const disk = new T.Mesh(
    new T.CircleGeometry(1, 160),
    new T.MeshBasicMaterial({ map: rt.texture, depthTest: false, depthWrite: false }),
  )
  overlay.add(disk)
  const view = surface.uniforms
  let layer = 0,
    play = true,
    speed = 1,
    frame = 0,
    dirty = true,
    w,
    h,
    box,
    compact,
    focus
  document.querySelector('main').hidden = false
  el('loading').hidden = true
  function layout() {
    compact = innerWidth <= 735
    w = canvas.clientWidth
    h = canvas.clientHeight
    r.setPixelRatio(Math.min(devicePixelRatio, 1.7, 2100 / w))
    r.setSize(w, h, false)
    focus = el('zoom').checked
    el('detail').hidden = !focus
    el('pointer').style.display = focus ? '' : 'none'
    box = el('scope').getBoundingClientRect()
    const targetX = focus ? (compact ? 0.59 : 0.658) : 0.5
    const targetY = compact ? (focus ? 0.536 : 0.445) : 0.438
    cam.aspect = w / h
    cam.setViewOffset(w, h, (0.5 - targetX) * w, (0.5 - targetY) * h, w, h)
    cam.updateProjectionMatrix()
    dirty = true
  }
  function reset() {
    layout()
    const height = Math.max(320, ((focus ? (compact ? 320 : 475) : 292) * h) / w)
    cam.position.set(0, 0, height / 2 / Math.tan((cam.fov * Math.PI) / 360))
    cam.far = cam.position.z + 800
    cam.updateProjectionMatrix()
    controls.maxDistance = cam.position.z * 2
    controls.target.set(0, 0, 0)
    controls.update()
    dirty = true
  }
  const anchor = 1364,
    local = new V(),
    n = new V(),
    along = new V(),
    ref = new V()
  function detail() {
    const point = local.fromBufferAttribute(A.position, anchor)
    mesh.localToWorld(point)
    n.fromBufferAttribute(A.normal, anchor).transformDirection(mesh.matrixWorld)
    along.subVectors(hand.joints[1][2], hand.joints[1][0]).transformDirection(mesh.matrixWorld)
    macro.position.copy(point).addScaledVector(n, 18)
    macro.up.copy(along).applyAxisAngle(n, 0.19)
    macro.lookAt(point)
    const span = 1.92
    macro.left = macro.bottom = -span
    macro.right = macro.top = span
    macro.updateProjectionMatrix()
    const pct = Math.round((A.strain.getX(anchor) - 1) * 100)
    el('percent').textContent = (pct > 0 ? '+' : '') + pct + '%'
    ref.copy(point).project(cam)
    const x = ((1 + ref.x) * w) / 2,
      y = ((1 - ref.y) * h) / 2
    const cx = box.left + box.width / 2,
      cy = box.top + box.height / 2,
      angle = Math.atan2(y - cy, x - cx)
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    const pointer = el('pointer')
    pointer.style.visibility =
      Math.hypot(x - cx, y - cy) < box.width / 2 + 15 ||
      n.dot(cam.position) < 0 ||
      x < 0 ||
      x > w ||
      y < 0 ||
      y > h
        ? 'hidden'
        : 'visible'
    pointer
      .querySelector('path')
      .setAttribute(
        'd',
        'M' +
          (cx + dx * (box.width / 2 + 4)) +
          ' ' +
          (cy + dy * (box.width / 2 + 4)) +
          'L' +
          (x - 9 * dx) +
          ' ' +
          (y - 9 * dy),
      )
    for (const circle of pointer.querySelectorAll('circle')) {
      circle.setAttribute('cx', x)
      circle.setAttribute('cy', y)
    }
    patch.update(layer, view.correction.value)
    view.macro.value = 1
    r.shadowMap.autoUpdate = false
    r.setRenderTarget(rt)
    r.render(scene, macro)
    patch.yarn.visible = false
    view.macro.value = 0
    r.shadowMap.autoUpdate = true
    r.setRenderTarget(null)
    r.autoClear = false
    r.setViewport(box.left, h - box.bottom, box.width, box.height)
    r.render(overlay, clipCam)
    r.setViewport(0, 0, w, h)
    r.autoClear = true
  }
  function render() {
    hand.deform(frame)
    cloth(frame)
    pivot.rotation.set(
      0.13,
      Math.PI *
        T.MathUtils.smoothstep(frame, 90, 131) *
        (1 - T.MathUtils.smoothstep(frame, 183, 245)) -
        0.67 * Math.sin((2 * Math.PI * frame) / frames),
      0.74,
      'ZXY',
    )
    hem.position.set(0, -47, 0).applyQuaternion(hand.sleeve)
    hem.rotation.set(Math.PI / 2, 0, 0)
    hem.quaternion.premultiply(hand.sleeve)
    scene.updateMatrixWorld(true)
    r.render(scene, cam)
    if (focus) detail()
    el('frame').value = Math.floor(frame)
    el('count').textContent = String(Math.floor(frame) + 1).padStart(3, '0') + ' / ' + frames
    dirty = false
  }
  function pause(value) {
    play = value
    el('play')
      .querySelector('path')
      .setAttribute('d', play ? 'M7 5v14M16 5v14' : 'M6 4l12 8-12 8Z')
    el('play').setAttribute('aria-label', play ? 'Pause' : 'Play')
    el('play').title = (play ? 'Pause' : 'Play') + ' (Space)'
  }
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        layer = i
        view.layer.value = i
        buttons.forEach((a, j) => a.setAttribute('aria-pressed', String(i === j)))
        el('legend').style.display = i === 1 ? 'flex' : 'none'
        dirty = true
      }),
  )
  el('correct').onchange = (e) => {
    view.correction.value = Number(e.target.checked)
    dirty = true
  }
  el('zoom').onchange = reset
  el('reset').onclick = reset
  el('play').onclick = () => pause(!play)
  el('frame').oninput = (e) => {
    pause(false)
    frame = +e.target.value
    dirty = true
  }
  el('speed').onclick = (e) => {
    speed = speed === 0.25 ? 1 : speed / 2
    e.currentTarget.textContent = speed + '×'
  }
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'r') reset()
    if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return
    if (e.code === 'Space') {
      e.preventDefault()
      pause(!play)
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      pause(false)
      frame = (Math.floor(frame) + (e.key === 'ArrowRight' ? 1 : -1) + frames) % frames
      dirty = true
    }
  })
  controls.addEventListener('change', () => (dirty = true))
  window.addEventListener('resize', reset)
  reset()
  render()
  let last = performance.now()
  r.setAnimationLoop((now) => {
    if (play)
      frame = (frame + Math.min(0.1, Math.max(0, (now - last) / 1000)) * fps * speed) % frames
    last = now
    if (dirty || play) render()
  })
}
start().catch((err) => {
  console.error(err)
  el('loading').hidden = false
  el('loading').textContent = 'Could not load the glove. Check WebGL 2 and reload.'
})
