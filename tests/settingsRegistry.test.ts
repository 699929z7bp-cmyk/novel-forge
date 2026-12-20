import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { NOT_SETTINGS, SETTINGS, SETTING_PREFIXES, keysToReset } from '../src/lib/settingsRegistry'

// 测试跑在临时目录里（esbuild 打包后执行），所以只能按 cwd 找项目根
const root = process.cwd()
const SRC = path.join(root, 'src')

/** 收集 src 下所有 ts/tsx 源码 */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

/** 源码里出现过的 nf:xxx 字面量（去掉带参数的与事件名） */
function literalKeys(): Map<string, string[]> {
  const hits = new Map<string, string[]>()
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/['"`](nf:[a-zA-Z0-9-]+)/g)) {
      const key = m[1]
      if (key === 'nf:festival') continue // 既是设置键也是事件名，单独处理过
      // 'nf:pos' 这类是前缀常量本身，不是键
      if (SETTING_PREFIXES.some((p) => p === key + ':')) continue
      const arr = hits.get(key) ?? []
      arr.push(path.relative(root, file))
      hits.set(key, arr)
    }
  }
  return hits
}

test('设置清单：键不重复、都以 nf: 开头', () => {
  const seen = new Set<string>()
  for (const s of SETTINGS) {
    assert.ok(s.key.startsWith('nf:'), `${s.key} 必须以 nf: 开头`)
    assert.equal(seen.has(s.key), false, `${s.key} 登记了两遍`)
    seen.add(s.key)
    assert.ok(s.note.length > 0, `${s.key} 没有说明`)
  }
})

test('设置清单：每个默认值都能解析成它声明的类型', () => {
  const numeric = ['nf:fs', 'nf:lh', 'nf:cw', 'nf:backupNudgeAt']
  for (const s of SETTINGS) {
    if (s.fallback === null) continue
    if (numeric.includes(s.key)) {
      assert.equal(Number.isNaN(Number(s.fallback)), false, `${s.key} 的默认值应该是数字`)
    }
    if (s.fallback === '[]' || s.fallback === '{}') {
      assert.doesNotThrow(() => JSON.parse(s.fallback as string), `${s.key} 的默认值应该是合法 JSON`)
    }
  }
})

test('源码里出现的每个 nf: 字面量都在清单里（或明确不是设置）', () => {
  const known = new Set<string>([
    ...SETTINGS.map((s) => s.key),
    ...NOT_SETTINGS.filter((k) => !k.includes('#')),
  ])
  const missing: string[] = []
  for (const [key, files] of literalKeys()) {
    if (known.has(key)) continue
    if (SETTING_PREFIXES.some((p) => key.startsWith(p))) continue
    missing.push(`${key}（${[...new Set(files)].join(', ')}）`)
  }
  assert.deepEqual(missing, [], `这些键用了但没登记：${missing.join(' / ')}`)
})

test('「重置本机设置」清的就是清单里标了 reset 的那些，不多不少', () => {
  const want = keysToReset().sort()
  assert.deepEqual(want, SETTINGS.filter((s) => s.reset).map((s) => s.key).sort())

  // 界面里不许再手写一份键名单：两边各写一份，迟早对不上
  const panel = readFileSync(path.join(SRC, 'components', 'settings', 'AdvancedPanel.tsx'), 'utf8')
  assert.ok(panel.includes('keysToReset()'), '重置按钮必须用清单，不许手写键数组')
  assert.equal(/['"]nf:/.test(panel), false, 'AdvancedPanel 里不该再出现裸 nf: 字面量')
})

test('默认值必须和真实读取处一致（抽查最容易漂的几项）', () => {
  const byKey = (k: string) => SETTINGS.find((s) => s.key === k)!
  assert.equal(byKey('nf:theme').fallback, 'system')
  assert.equal(byKey('nf:palette').fallback, 'paper')
  assert.equal(byKey('nf:fs').fallback, '15')
  assert.equal(byKey('nf:lh').fallback, '1.95')
  // 栏宽的单位从 rem 改成「字」，兜底跟着改成 40（15px 字号下约 40 字/行）
  assert.equal(byKey('nf:cw').fallback, '40')
  assert.equal(byKey('nf:plan').fallback, 'studio')

  // 读源码里的兜底字面量，和清单对一遍（改了读取处忘了改清单，这里立刻红）
  const theme = readFileSync(path.join(SRC, 'lib', 'theme.ts'), 'utf8')
  assert.ok(theme.includes("return 'system'"), 'theme.ts 的兜底应该还是 system')
  assert.ok(theme.includes("return 'paper'"), 'theme.ts 的调色兜底应该还是 paper')

  const manuscript = readFileSync(path.join(SRC, 'pages', 'ManuscriptPage.tsx'), 'utf8')
  for (const [k, v] of [['fs', '15'], ['lh', '1.95'], ['cw', '40']] as const) {
    // 裸 getItem 已换成安全封装 safeNum（隐私模式下不抛异常），兜底值必须与清单一致
    assert.ok(manuscript.includes(`safeNum('nf:${k}', ${v})`), `正文页 ${k} 的兜底应该还是 ${v}`)
  }

  const license = readFileSync(path.join(SRC, 'lib', 'license.ts'), 'utf8')
  assert.ok(license.includes("return 'studio'"), '套餐兜底应该还是 studio')
})

test('重置清单不碰登录、套餐、服务器地址（清错了等于把用户踢出去）', () => {
  for (const k of ['nf:sync-token', 'nf:sync-user', 'nf:cloud-base', 'nf:plan', 'nf:device-id', 'nf:linked-gids']) {
    assert.equal(keysToReset().includes(k), false, `${k} 不该被「重置本机设置」清掉`)
  }
})

test('侧栏折叠旧品牌键只作为一次性迁移来源存在', () => {
  assert.ok(SETTINGS.some((s) => s.key === 'nf:nav-collapsed'), '新键要登记进契约')
  const layout = readFileSync(path.join(SRC, 'components', 'Layout.tsx'), 'utf8')
  assert.ok(layout.includes("localStorage.getItem('mugong-nav-collapsed')"), '要读一次旧值')
  assert.ok(layout.includes("localStorage.removeItem('mugong-nav-collapsed')"), '读完要删旧键')
  assert.ok(!layout.includes("localStorage.setItem('mugong-nav-collapsed'"), '不能再写回旧键')
})
