import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { canonicalWindowsRoot } from './vite.config'

/**
 * 单文件构建：把所有 JS/CSS/小资源塞进一个 index.html，
 * 双击（file://）就能用，不需要 dev server、不需要终端、不需要装 Node。
 *
 * 与正式构建的差别只有三处：
 * 1) 不切 vendor chunk —— 内联多个 <script> 后它们之间的相对 import 会断，
 *    必须让 rollup 合成一个 chunk；
 * 2) assetsInlineLimit 拉到极大 —— 图片/字体一律转 data URI，否则单文件还缺资源；
 * 3) cssCodeSplit 关掉 —— 只出一份 CSS，方便整段塞进 <style>。
 */
export default defineConfig({
  base: './',
  plugins: [canonicalWindowsRoot(), react(), tailwindcss()],
  define: {
    __SINGLE_FILE__: JSON.stringify(true),
    __BUILD_ID__: JSON.stringify('single-file'),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    outDir: 'dist-single',
    emptyOutDir: true,
    assetsInlineLimit: 200 * 1024 * 1024,
    cssCodeSplit: false,
    modulePreload: false,
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: undefined,
        inlineDynamicImports: true,
      },
    },
  },
})