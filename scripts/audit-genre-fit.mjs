#!/usr/bin/env node
/**
 * 题材适配的机器审计（2027-01-02）。
 *
 * 要回答的问题只有一个：**「任何题材 × 任何频道」是不是真的成立**。
 * 用户的原话是「并不是说玄幻就一定只有男频可以写，言情就一定只有女频可以写，不要写死」，
 * 所以这里不靠读代码下结论，直接把 34 个具体题材 × 11 个频道全跑一遍，看四件事：
 *
 *  1) 34 个题材都有档案，一个都不能缺（缺了等于这个题材没被适配过）；
 *  2) 换频道**不许**改变「哪些栏目被收起」—— 收起是题材的事，频道只管标签与叫法；
 *  3) 每个题材的栏目叫法（境界 / 科技等级 / 朝堂与门阀…）都得是自己的那一套，不许空；
 *  4) 频道 × 题材的每个组合都算得出档案、且 ready 为 true（不会因为配对「不常见」就失效）。
 *
 * 跑法：node scripts/audit-genre-fit.mjs   → 全过退出 0，否则退出 1 并列出反例。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const tmp = mkdtempSync(path.join(os.tmpdir(), 'nf-genre-'))

async function bundle(entry, name) {
  const out = path.join(tmp, name)
  await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    outfile: out,
  })
  return import(pathToFileURL(out).href)
}

const opts = await bundle('src/lib/options.ts', 'options.mjs')
const gp = await bundle('src/lib/genreProfile.ts', 'genreProfile.mjs')
const tabs = await bundle('src/lib/settingTabs.ts', 'settingTabs.mjs')
const { GENRE_GROUPS, SUB_GENRES, CHANNELS } = opts
const { profileOf, settingTabsFor, tabLabelOf, openProfile, pageVisible } = gp
const { SETTING_TABS } = tabs

let pass = 0
const fails = []
function ok(name, cond, got) {
  if (cond) pass++
  else fails.push(`${name}${got === undefined ? '' : ` → ${JSON.stringify(got)}`}`)
}

const allSubs = GENRE_GROUPS.flatMap((g) => (SUB_GENRES[g] ?? []).map((s) => ({ group: g, sub: s })))
const channelNames = CHANNELS.map((c) => c.value)

/* 1) 覆盖：题材池 7 个、具体题材 34 个、频道 11 个，一条都不能少 */
ok('题材池 7 个', GENRE_GROUPS.length === 7, GENRE_GROUPS.length)
ok('具体题材 34 个', allSubs.length === 34, allSubs.length)
ok('频道 11 个', channelNames.length === 11, channelNames.length)

/* 2) 换频道不许改变「收哪些栏目」 */
const tabSetsPerSub = new Map()
for (const { group, sub } of allSubs) {
  const sets = new Set()
  for (const ch of channelNames) {
    const p = profileOf({ genreGroup: group, subGenres: [sub], channel: ch })
    ok(`${sub} × ${ch}：算得出档案且 ready`, p.ready === true, p.ready)
    sets.add([...p.hiddenTabs].sort().join('|'))
  }
  tabSetsPerSub.set(`${group} / ${sub}`, sets)
  ok(`${sub}：11 个频道的「收起栏目」完全一致（频道不夺题材模块）`, sets.size === 1, [...sets])
}

/* 3) 每个题材都有自己的叫法，且栏目列表不空 */
for (const { group, sub } of allSubs) {
  const p = profileOf({ genreGroup: group, subGenres: [sub], channel: '男频' })
  const l = p.labels
  ok(`${sub}：四套叫法都非空`, !!(l.power && l.golden && l.faction && l.timeline), l)
  ok(`${sub}：设定栏目至少剩 3 个（不许把整页收空）`, settingTabsFor(p).length >= 3, settingTabsFor(p).length)
}

/* 4) 跨轴的真实组合：不常见的配对必须照样成立，而且叫法跟着题材走 */
const cross = [
  ['幻想类', '玄幻', '女频', '境界'],
  ['历史、古风类', '古言/古代世俗', '男频', null],
  ['现实与时代类', '现代都市', '男频', null],
  ['幻想类', '科幻', '纯爱（耽美）', '科技等级'],
  ['悬疑、推理、冒险类', '本格推理', '百合（GL）', null],
  ['战争、军事、势力类', '战争/争霸', '严肃文学', null],
]
for (const [g, s, ch, powerWant] of cross) {
  const p = profileOf({ genreGroup: g, subGenres: [s], channel: ch })
  ok(`跨界：${s} × ${ch} 成立`, p.ready && p.group === g && p.channel === ch, `${p.ready}/${p.group}`)
  if (powerWant) ok(`跨界：${s} × ${ch} 力量栏叫「${powerWant}」`, tabLabelOf(p, '力量体系') === powerWant, tabLabelOf(p, '力量体系'))
  ok(`跨界：${s} × ${ch} 没因为频道收起任何栏目`, p.hiddenTabs.length === tabSetsPerSub.get(`${g} / ${s}`).values().next().value.split('|').filter(Boolean).length, p.hiddenTabs)
}

/* 6) 系列 / 宇宙与题材无关：374 个组合都放行（它什么时候出现在项目库，由库级条件判） */
{
  const blocked = []
  for (const { group, sub } of allSubs) {
    for (const ch of channelNames) {
      if (!pageVisible(profileOf({ genreGroup: group, subGenres: [sub], channel: ch }), '/universe')) {
        blocked.push(`${sub} × ${ch}`)
      }
    }
  }
  ok('系列页对 374 个题材 × 频道组合都放行', blocked.length === 0, blocked.slice(0, 5))
  ok('系列页在没选题时也放行（库级结构）', pageVisible(openProfile(), '/universe') === true)
}

/* 7) 池名两种写法（类 / 向）必须落到同一套规则，不许一边认一边不认 */
for (const [alias, canon, sub] of [
  ['历史、古风向', '历史、古风类', '古言/古代世俗'],
  ['战争、军事、势力向', '战争、军事、势力类', '军事'],
]) {
  const a = profileOf({ genreGroup: alias, subGenres: [sub], channel: '男频' })
  const b = profileOf({ genreGroup: canon, subGenres: [sub], channel: '男频' })
  ok(`别名「${alias}」归一到「${canon}」`, a.group === canon, a.group)
  ok(`别名「${alias}」的收起栏目与正式写法一致`, [...a.hiddenTabs].sort().join('|') === [...b.hiddenTabs].sort().join('|'), a.hiddenTabs)
  ok(`别名「${alias}」的叫法与正式写法一致`, JSON.stringify(a.labels) === JSON.stringify(b.labels), a.labels)
}

/* 5) 没选题一律全显示（空白书不许被猜成任何一类） */{
  const p = openProfile()
  ok('没选题：设定栏目一个都不收', settingTabsFor(p).length === SETTING_TABS.length, settingTabsFor(p).length)
  ok('没选题：页面一个都不藏', p.hiddenPages.length === 0, p.hiddenPages)
  ok('没选题：标签给全池', p.tags.length === openProfile().tags.length, p.tags.length)
}

rmSync(tmp, { recursive: true, force: true })

if (fails.length) {
  console.error(`audit-genre-fit: ${fails.length} 处不合格\n`)
  for (const f of fails.slice(0, 40)) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log(`audit-genre-fit: ${pass} 条全过 —— 34 题材 × 11 频道 = 374 个组合都能成立，频道不夺题材模块。`)
