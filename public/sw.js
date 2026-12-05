/* 离线缓存：让「数据在本机」这件事在断网时也成立。
   策略很简单：
   - 导航请求（打开页面）：先走网络拿最新 index.html，失败才用缓存 —— 保证更新能到。
   - 静态资源（文件名带 hash）：缓存优先 —— 目录里的文件内容永远不会变。
   换域名或改结构时改 CACHE 版本号即可作废旧缓存。 */

const CACHE = 'novel-forge-v2'

/* 装好就把壳子（页面 + manifest + 图标）存下来，
   这样断网第一次打开也有东西可看，而不是一句「无法访问」。
   任何一个文件缺失都不该让安装失败，所以是逐个 add 并吞掉错误。 */
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          SHELL.map((p) =>
            cache.add(new URL(p, self.registration.scope).href).catch(() => null),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copy = resp.clone()
          caches.open(CACHE).then((c) => c.put(req, copy))
          return resp
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || caches.match(new URL('./index.html', self.location.href).href)),
        ),
    )
    return
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((resp) => {
          if (resp.ok) {
            const copy = resp.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return resp
        }),
    ),
  )
})
