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

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5273 },
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    __BUILD_TIME__: JSON.stringify(now.toISOString()),
  },
})
