// Local preview uses exactly the Three.js version in package-lock.json.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
const port = Number(process.env.PORT || 5173)
const mime = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
}
createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html'
    if (
      !/^(index\.html|style\.css|src\/[\w-]+\.js|assets\/[\w.-]+|node_modules\/three\/(build|examples\/jsm)\/[\w./-]+\.js)$/.test(
        path,
      ) ||
      path.includes('..')
    )
      throw Error()
    let body = await readFile(new URL(path, import.meta.url))
    if (path === 'index.html')
      body = body
        .toString()
        .replaceAll('https://cdn.jsdelivr.net/npm/three@0.188.0/', './node_modules/three/')
    res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end()
  }
}).listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + port))
