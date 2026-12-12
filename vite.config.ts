import { defineConfig } from 'vite'

import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * 构建标识：线上出问题时一眼看出当前页面是哪次构建，
 * 不用再去抓 bundle 文件名反查（之前每轮验收都得这么做）。
 * CI 里用提交号前 7 位；本地构建用「月日-时分」，带上 local 前缀以示区别。
 */
const now = new Date()
const pad = (n: number) => String(n).padStart(2, '0')
const stamp = `${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
// 不装 @types/node：这个项目只有配置这一处碰 Node 全局，走 globalThis 断言就够了
const ciSha = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  ?.GITHUB_SHA
const buildId = ciSha?.slice(0, 7) || `local-${stamp}`

/**
 * 把不会变的第三方库切出去单独成块：
 * 业务代码几乎每次发版都改，库几个月不动。切之前壳和库搅在一个 140KB 的包里，
 * 发一次版所有人把库也重下一遍；切之后老库文件名不变，改版只需重下壳那一块。
 * 首屏总字节不变，省的是「已访问过的用户」那部分。
 */
const vendorChunks = {
  'vendor-react': ['react', 'react-dom', 'react-router-dom'],
  'vendor-db': ['dexie', 'dexie-react-hooks'],
  'vendor-store': ['zustand'],
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: 5273 },
  preview: { host: '127.0.0.1', port: 4173 },
  define: {
    // 正式构建不带单文件语义，免得把「离线版」分支误带进线上
    __SINGLE_FILE__: JSON.stringify(false),
    __BUILD_ID__: JSON.stringify(buildId),
    __BUILD_TIME__: JSON.stringify(now.toISOString()),
  },
  build: {
    rollupOptions: {
      output: { manualChunks: vendorChunks },
    },
  },
})
