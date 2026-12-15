/**
 * 强制登录后的测试入口：假 token 会让首屏停在「进入工作台」。
 * 等到项目卡或确认按钮出现，再点确认；调用方自己决定后面去哪一页。
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function enterWorkbench(page) {
  await page.waitForFunction(
    () => !!document.querySelector('article') || document.body.innerText.includes('进入工作台'),
    null,
    { timeout: 15000 },
  )
  const enter = page.getByRole('button', { name: '进入工作台' })
  if (await enter.count()) {
    await enter.click()
    await sleep(500)
  }
}
