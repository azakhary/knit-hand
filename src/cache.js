// One delta-coded array for normal displacement and one per metric component.
// Decode once. The four channels are timeline data, independent of seek order.
export async function clothCache(n, frames) {
  const response = await fetch(new URL('../assets/response.bin', import.meta.url))
  if (!response.ok) throw Error('Missing cloth bake')
  const data = await new Response(
    response.body.pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer()
  const size = n * frames
  if (data.byteLength !== 5 * size) throw Error('Cloth bake does not match topology and motion')
  const h = new Int16Array(data, 0, size)
  const warp = new Int8Array(data, 2 * size, size),
    weft = new Int8Array(data, 3 * size, size),
    shear = new Int8Array(data, 4 * size, size)
  for (const a of [h, warp, weft, shear]) {
    for (let i = n; i < size; i++) a[i] += a[i - n]
  }
  return { h, warp, weft, shear, frames }
}
