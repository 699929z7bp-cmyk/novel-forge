import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

export const BASE = 'http://localhost:4173/'
export const SHOTS = path.resolve(import.meta.dirname, 'shots')
fs.mkdirSync(SHOTS, { recursive: true })

export function executable() {
  const p = process.env.LOCALAPPDATA + '\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
  return fs.existsSync(p) ? p : undefined
}

export async function launch({ headless = true, width = 1440, height = 900 } = {}) {
  const browser = await chromium.launch({
    headless,
    executablePath: executable(),
    args: ['--no-sandbox'],
  })
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  return { browser, ctx, page }
}

export async function shot(page, name) {
  const p = path.join(SHOTS, name + '.png')
  await page.screenshot({ path: p })
  return p
}

export async function waitShell(page, timeout = 20000) {
  await page.waitForFunction(
    () => document.body.innerText.length > 20 && !!document.querySelector('nav, aside, header'),
    null,
    { timeout },
  )
}

