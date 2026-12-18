import { defineConfig } from 'vite'

import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Windows 盘符大小写归一化。
 *
 * Vite 6 把 index.html 内联 <style> 转成虚拟模块时，缓存键用的是 config.root
 * （Git Bash 下是 `f:/...`），而 import-analysis 解析出来的模块 id 走的是
 * fs.realpathSync.native（返回 `F:/...`）。两边只差盘符大小写，String.replace
 * / Map 查找都区分大小写，于是构建必挂在 vite:html-inline-proxy：
 *   No matching HTML proxy module found from .../index.html?html-proxy&inline-css
 * 把 root 的盘符统一成大写（Windows 原生 realpath 的口径）即可对齐。
 * 非 Windows 路径原样返回。
 */
export function canonicalWindowsRoot() {
  return {
    name: 'canonical-windows-root',
    configResolved(config: { root: string }) {
      config.root = config.root.replace(/^([a-z]):/, (_, drive: string) => drive.toUpperCase() + ':')
    },
  }
}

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
  plugins: [canonicalWindowsRoot(), react(), tailwindcss()],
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
