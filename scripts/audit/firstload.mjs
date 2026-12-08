/**
 * 冷启动体积：空库、新上下文、直接进 #/projects，取首屏耗时与真实传输字节。
 * 用来盯住「首屏又变胖了」这类回归 —— 数字是 transferSize，不是解码体积。
 */
import { auditContext } from './harness.mjs'

export async function runFirstLoad(browser, base) {
  const ctx = await auditContext(browser)
  const page = await ctx.newPage()

  const t0 = Date.now()
  await page.goto(`${base}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article, h1, form', { timeout: 15000 })
  await page.waitForTimeout(800)
  const firstScreenMs = Date.now() - t0

  const sizes = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => ({
      name: e.name,
      transfer: e.transferSize,
      decoded: e.decodedBodySize,
    })),
  )
  const js = sizes.filter((s) => /\.js(\?|$)/.test(s.name))
  const css = sizes.filter((s) => /\.css(\?|$)/.test(s.name))
  const sum = (arr) => arr.reduce((a, b) => a + (b.transfer || 0), 0)

  await ctx.close()
  return {
    firstScreenMs,
    requests: sizes.length,
    jsCount: js.length,
    jsTransferKB: +(sum(js) / 1024).toFixed(1),
    cssTransferKB: +(sum(css) / 1024).toFixed(1),
    allTransferKB: +(sum(sizes) / 1024).toFixed(1),
    biggest: sizes
      .sort((a, b) => b.transfer - a.transfer)
      .slice(0, 3)
      .map((s) => `${s.name.replace(base, '')}=${+(s.transfer / 1024).toFixed(1)}KB`),
  }
}
