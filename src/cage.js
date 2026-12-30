// Compile Catmull-Clark stencils once. The cage has a single boundary at the cuff.
export function subdivide(count, faces) {
  const edges = new Map(),
    cells = Array.from({ length: count }, () => ({ faces: [], edges: [] }))
  const ops = []
  function edge(i, j) {
    const k = Math.min(i, j) * count + Math.max(i, j)
    let e = edges.get(k)
    if (!e) {
      e = { i, j, f: [], id: count + faces.length + edges.size }
      edges.set(k, e)
      cells[i].edges.push(e)
      cells[j].edges.push(e)
    }
    return e
  }
  function row(out, entries) {
    const weights = new Map()
    for (const [i, w] of entries) weights.set(i, w + (weights.get(i) || 0))
    ops.push(3 * out, weights.size)
    for (const [i, w] of weights) ops.push(i * 3, w)
  }
  let next = []
  faces.forEach((q, k) => {
    row(
      count + k,
      q.map((i) => [i, 0.25]),
    )
    q.forEach((i, n) => {
      const e = edge(i, q[(n + 1) % 4])
      e.f.push(count + k)
      cells[i].faces.push(count + k)
      next.push([i, e.id, count + k, edge(i, q[(n + 3) % 4]).id])
    })
  })
  for (const e of edges.values()) {
    if (e.f.length > 2) throw Error('Nonmanifold glove edge ' + [e.i, e.j])
    row(
      e.id,
      (e.f.length === 2 ? [e.i, e.j, ...e.f] : [e.i, e.j]).map((i) => [
        i,
        e.f.length === 2 ? 0.25 : 0.5,
      ]),
    )
  }
  cells.forEach(({ edges, faces }, i) => {
    const boundary = edges.filter((e) => e.f.length === 1)
    const n = edges.length,
      other = (e) => (e.i === i ? e.j : e.i)
    if (boundary.length) row(i, [[i, 0.75], ...boundary.map((e) => [other(e), 0.125])])
    else if (n)
      row(i, [
        [i, 1 - 2 / n],
        ...edges.map((e) => [other(e), 1 / (n * n)]),
        ...faces.map((f) => [f, 1 / (n * n)]),
      ])
  })
  // Face points are evaluated first. Original vertices read a separate source array.
  let code = Float32Array.from(ops)
  const size = count + faces.length + edges.size
  return {
    faces: next,
    count: size,
    apply(src, dest) {
      let p = 0
      while (p < code.length) {
        const i = code[p++],
          n = code[p++]
        let x = 0,
          y = 0,
          z = 0
        for (let j = 0; j < n; j++) {
          const k = code[p++],
            w = code[p++],
            a = k < count * 3 ? src : dest
          x += a[k] * w
          y += a[k + 1] * w
          z += a[k + 2] * w
        }
        dest[i] = x
        dest[i + 1] = y
        dest[i + 2] = z
      }
      return dest
    },
  }
}
