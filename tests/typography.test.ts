import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')

const tsxFiles: string[] = []
const walk = (dir: string) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) walk(rel)
    else if (e.name.endsWith('.tsx')) tsxFiles.push(rel)
  }
}
walk('src/pages')
walk('src/components')

test('字号三档真的拉开：micro 11.5 / small 12.5 / body 14', () => {
  const css = read('src/index.css')
  assert.match(css, /--text-micro:\s*11\.5px/)
  assert.match(css, /--text-small:\s*12\.5px/)
  assert.match(css, /--text-body:\s*14px/)
  const micro = css.match(/--text-micro:\s*([\d.]+)px/)?.[1]
  const small = css.match(/--text-small:\s*([\d.]+)px/)?.[1]
  const body = css.match(/--text-body:\s*([\d.]+)px/)?.[1]
  assert.ok(micro && small && body)
  assert.ok(Number(micro) < Number(small) && Number(small) < Number(body), '三档不能塌成同一档')
})

test('界面里不再硬编码 10–15px 字号', () => {
  const bad: string[] = []
  for (const f of tsxFiles) {
    const hits = read(f).match(/text-\[(?:10|11|12|13|14|15)px\]/g)
    if (hits) bad.push(`${f}: ${hits.join(', ')}`)
  }
  assert.deepEqual(bad, [], '硬编码字号要换成 text-micro / text-small / text-h3 / text-body / text-h2')
})

test('合规页不再向作者暴露源码路径', () => {
  const page = read('src/pages/CompliancePage.tsx')
  assert.ok(!page.includes('src/lib/'), '作者不该看到 src/lib/*.ts')
  assert.match(page, /维护者统一维护/)
})
