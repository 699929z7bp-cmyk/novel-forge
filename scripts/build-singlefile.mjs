// 把 vite 产出的 dist-single/index.html 压成一个自包含的 html：
// <link rel=stylesheet> -> <style>，<script src> -> <script>，删掉 file:// 下无意义的引用。
import fs from 'node:fs'
import path from 'node:path'

const dir = path.resolve(process.argv[2] || 'dist-single')
const outFile = process.argv[3] || path.join(dir, 'index.single.html')
let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')

let cssCount = 0
let jsCount = 0

html = html.replace(/<link[^>]+rel="manifest"[^>]*>/gi, '')
html = html.replace(/<link[^>]+rel="apple-touch-icon"[^>]*>/gi, '')
html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>/gi, '')

html = html.replace(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi, function (_m, href) {
  const file = path.resolve(dir, href)
  const css = fs.readFileSync(file, 'utf8')
  cssCount++
  return '<style>\n' + css + '\n</style>'
})

html = html.replace(/<script([^>]*)src="([^"]+)"([^>]*)><\/script>/gi, function (_m, pre, src, post) {
  const file = path.resolve(dir, src)
  let js = fs.readFileSync(file, 'utf8')
  js = js.split('</script').join('<\\/script')
  jsCount++
  return '<script type="module">\n' + js + '\n</script>'
})

const leftovers = []
const re = /(?:src|href)="([^"]+\.(?:js|css|png|jpe?g|svg|woff2?|json))"/gi
let m
while ((m = re.exec(html)) !== null) leftovers.push(m[1])

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, html, 'utf8')

console.log(JSON.stringify({
  out: outFile,
  bytes: Buffer.byteLength(html),
  cssInlined: cssCount,
  jsInlined: jsCount,
  leftoverAssetRefs: leftovers,
  externalHttp: (html.match(/https?:\/\/[^\s"')]+/gi) || []).slice(0, 20),
}, null, 2))