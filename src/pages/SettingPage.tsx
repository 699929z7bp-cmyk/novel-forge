import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from '../lib/toast'
import { db, emptyPowerSystem, now } from '../db/db'
import type { PowerSystem } from '../db/types'
import type { FieldDef } from '../components/EntityList'
import { EntityList, RevealBadge } from '../components/EntityList'
import { RequireProject } from '../components/RequireProject'
import { GoldenCostAi, WorldContentAi } from '../components/SettingAssist'
import { PageSkeleton, Badge, Btn, Field, Input, PageHeader, Section, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useApp } from '../store/app'
import { charFields } from '../lib/charFields'
import { TERM_TYPES, WORLD_DIMENSIONS } from '../lib/options'

const TABS = ['世界观', '年表', '金手指', '人物', '力量体系', '名词表', '约束词典', '数值表'] as const
type Tab = (typeof TABS)[number]

/* ---------------- 力量体系 ---------------- */

function PowerEditor({ projectId }: { projectId: number }) {
  const row = useLiveQuery(() => db.powerSystems.get(projectId), [projectId])
  const [draft, setDraft] = useState<PowerSystem | null>(null)
  const dirty = useRef(false)
  const pending = useRef<Partial<PowerSystem>>({})
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    db.powerSystems.get(projectId).then((r) => {
      if (!r) db.powerSystems.put(emptyPowerSystem(projectId))
    })
  }, [projectId])

  useEffect(() => {
    if (row && !dirty.current) setDraft(row)
  }, [row])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const patch = (p: Partial<PowerSystem>) => {
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const changes = { ...pending.current, updatedAt: now() }
      pending.current = {}
      await db.powerSystems.update(projectId, changes)
      dirty.current = false
    }, 350)
  }

  if (!draft) return <PageSkeleton main="h-48" rows={2} />

  const tiers = draft.tiers

  return (
    <div className="space-y-4">
      <Section
        title="等级表"
        desc="每一级写清名称 + 标志性能力 + 晋级条件。写不出来的等级，正文里一定写乱。"
        actions={
          <Btn onClick={() => patch({ tiers: [...tiers, { name: '', mark: '', condition: '' }] })}>
            + 加一级
          </Btn>
        }
      >
        {tiers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-ink-soft">
            还没有等级。从最低一级开始加。
          </div>
        ) : (
          <div className="space-y-2">
            {tiers.map((t, i) => (
              <div key={i} className="grid items-center gap-2 rounded-lg border border-line p-2 sm:grid-cols-[32px_1fr_1.2fr_1.2fr_auto]">
                <div className="text-center text-[11px] text-ink-soft/85">{i + 1}</div>
                <Input
                  placeholder="等级名，如：值守人"
                  value={t.name}
                  onChange={(e) => {
                    const next = tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))
                    patch({ tiers: next })
                  }}
                />
                <Input
                  placeholder="标志性能力"
                  value={t.mark}
                  onChange={(e) => {
                    const next = tiers.map((x, j) => (j === i ? { ...x, mark: e.target.value } : x))
                    patch({ tiers: next })
                  }}
                />
                <Input
                  placeholder="晋级条件"
                  value={t.condition}
                  onChange={(e) => {
                    const next = tiers.map((x, j) => (j === i ? { ...x, condition: e.target.value } : x))
                    patch({ tiers: next })
                  }}
                />
                <Btn
                  variant="danger"
                  className="px-2"
                  onClick={() => patch({ tiers: tiers.filter((_, j) => j !== i) })}
                >
                  删
                </Btn>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="体系规则" desc="这四项决定「会不会写到 30 万字就无敌」。">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="晋级条件" hint="需要什么：资源 / 顿悟 / 战斗 / 仪式">
            <Textarea rows={2} value={draft.advance} onChange={(e) => patch({ advance: e.target.value })} />
          </Field>
          <Field label="越级规则" hint="能不能越级打赢，代价是什么">
            <Textarea rows={2} value={draft.jumpRule} onChange={(e) => patch({ jumpRule: e.target.value })} />
          </Field>
          <Field label="天花板" hint="最高级是什么，谁达到过">
            <Textarea rows={2} value={draft.ceiling} onChange={(e) => patch({ ceiling: e.target.value })} />
          </Field>
          <Field label="与金手指的关系" hint="是在体系内加速，还是体系外的规则漏洞">
            <Textarea rows={2} value={draft.relation} onChange={(e) => patch({ relation: e.target.value })} />
          </Field>
        </div>
      </Section>
    </div>
  )
}

/* ---------------- 页面 ---------------- */

const timelineFields: FieldDef[] = [
  { key: 'order', label: '顺序', type: 'number' },
  { key: 'name', label: '事件', type: 'text', placeholder: '灵气初现' },
  { key: 'when', label: '时间锚点', type: 'text', placeholder: '二十年前 / 卷零' },
  { key: 'chapter', label: '首次交代章', type: 'chapter' },
  { key: 'detail', label: '发生了什么', type: 'textarea', wide: true },
  { key: 'effect', label: '波及到现在什么', type: 'textarea', wide: true },
]
const worldFields: FieldDef[] = [
  { key: 'dimension', label: '维度', type: 'select', options: WORLD_DIMENSIONS },
  { key: 'revealVolume', label: '释放卷次（空 = 未释放）', type: 'chapter', placeholder: '第几卷' },
  { key: 'content', label: '内容', type: 'textarea', wide: true },
]

const gfFields: FieldDef[] = [
  { key: 'name', label: '能力名称', type: 'text', placeholder: '如：夜班表' },
  { key: 'revealVolume', label: '释放卷次', type: 'chapter', placeholder: '第几卷' },
  { key: 'ability', label: '① 能力是什么（一句话）', type: 'textarea', wide: true },
  { key: 'boundary', label: '② 边界：能做到什么，明确不能做什么', type: 'textarea', wide: true },
  { key: 'cost', label: '③ 代价：使用要付出什么', type: 'textarea', wide: true },
  { key: 'growthPath', label: '④ 成长路径：怎么变强，几个阶段', type: 'textarea', wide: true },
  { key: 'failCondition', label: '⑤ 限制：什么情况下失效', type: 'textarea', wide: true },
  { key: 'counter', label: '⑥ 反制：敌人怎么针对它', type: 'textarea', wide: true },
]


const termFields: FieldDef[] = [
  { key: 'name', label: '名词', type: 'text' },
  { key: 'type', label: '类型', type: 'select', options: TERM_TYPES },
  { key: 'definition', label: '定义', type: 'textarea', wide: true },
  { key: 'firstChapter', label: '首次出现章', type: 'chapter' },
]

const constraintFields: FieldDef[] = [
  { key: 'label', label: '约束名称', type: 'text', placeholder: '如：白天使用无效' },
  {
    key: 'abilityKeyword',
    label: '能力词',
    type: 'text',
    placeholder: '报修单|看',
  },
  { key: 'forbidKeyword', label: '禁区词', type: 'text', placeholder: '白天|正午' },
  { key: 'note', label: '说明（会显示在问题详情里）', type: 'textarea', wide: true },
  { key: 'enabled', label: '参与校验', type: 'checkbox', placeholder: '启用' },
]

const numericFields: FieldDef[] = [
  { key: 'name', label: '名词', type: 'text', placeholder: '楼栋 / 物业费' },
  { key: 'value', label: '登记值', type: 'number' },
  { key: 'unit', label: '单位', type: 'text', placeholder: '栋 / 元' },
  { key: 'note', label: '备注', type: 'textarea', wide: true },
]


function SettingInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => TABS.find((x) => x === params.get('tab')) ?? '世界观')
  const t = now()

  /** 当前是哪一栏写进地址栏：从总览/侧栏跳「?tab=年表」能直接落在那一栏，刷新也不丢 */
  const pick = (x: Tab) => {
    setTab(x)
    setParams({ tab: x }, { replace: true })
  }

  useEffect(() => {
    const hit = TABS.find((x) => x === params.get('tab'))
    if (hit) setTab((prev) => (prev === hit ? prev : hit))
  }, [params])

  /** 八个子库各有多少条：光看名字看不出哪个还是空的，写设定时最常卡在「我到底写过没有」 */
  const counts = useLiveQuery(async () => {
    const [w, tl, g, c, ps, tm, ct, n] = await Promise.all([
      db.worldDims.where('projectId').equals(projectId).count(),
      db.timeline.where('projectId').equals(projectId).count(),
      db.goldenFingers.where('projectId').equals(projectId).count(),
      db.characters.where('projectId').equals(projectId).count(),
      db.powerSystems.get(projectId),
      db.terms.where('projectId').equals(projectId).count(),
      db.constraints.where('projectId').equals(projectId).count(),
      db.numericFacts.where('projectId').equals(projectId).count(),
    ])
    return {
      世界观: w,
      年表: tl,
      金手指: g,
      人物: c,
      力量体系: ps?.tiers.length ?? 0,
      名词表: tm,
      约束词典: ct,
      数值表: n,
    } as Record<Tab, number>
  }, [projectId])

  const tabRef = useRef<HTMLDivElement>(null)
  // 从总览「名词表」这类深链进来时，选中项常常滚在屏幕外，看着像没选中
  useEffect(() => {
    tabRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [tab])

  return (
    <div className="space-y-4">
      <PageHeader
        step="④"
        title="设定"
        desc="设定库是全书的地基：人名、境界、名词、时间线写在这里，后面才查得动、校得出来。每条设定都要标「第几卷释放」—— 设定量必须和释放量匹配。"
      />

      <div className="relative">
        <div
          ref={tabRef}
          role="tablist"
          aria-label="设定分区"
        /* ←→ 直接换库：八个 tab 用鼠标点，来回比对时太费手 */
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const i = TABS.indexOf(tab)
          const next = e.key === 'ArrowRight' ? Math.min(TABS.length - 1, i + 1) : Math.max(0, i - 1)
          pick(TABS[next])
          const box = e.currentTarget
          requestAnimationFrame(() =>
            box.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus(),
          )
        }}
        className="flex gap-1 overflow-x-auto rounded-xl border border-line/70 bg-surface p-1 thin-scroll"
      >
        {TABS.map((x) => {
          const n = counts?.[x] ?? 0
          const on = tab === x
          return (
            <button
              key={x}
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => pick(x)}
              className={`flex shrink-0 items-baseline gap-1 rounded-lg px-3 py-1.5 text-[11.5px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                on ? 'bg-brand/10 font-medium text-brand' : 'text-ink-soft hover-row'
              }`}
            >
              {x}
              <span
                className={`text-[10px] tabular-nums ${
                  on ? 'text-brand/70' : n > 0 ? 'text-ink-soft/75' : 'text-ink-soft/35'
                }`}
              >
                {n}
              </span>
            </button>
          )
        })}
        </div>
        {/* 窄屏只露得出五六栏：右缘渐隐，提示后面还有 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-7 rounded-r-xl bg-gradient-to-l from-surface to-transparent sm:hidden"
        />
      </div>

      {tab === '世界观' && (
        <div className="space-y-3">
          <WorldContentAi projectId={projectId} />
          <EntityList
            table={db.worldDims}
            projectId={projectId}
            fields={worldFields}
            titleKey="dimension"
            addLabel="加一个维度"
            makeDefault={(rows) => ({
              projectId,
              dimension: '地理',
              content: '',
              revealVolume: null,
              order: rows.length + 1,
              createdAt: t,
              updatedAt: t,
            })}
            badge={(d) => <RevealBadge value={d.revealVolume} />}
            empty="六个维度：地理 / 势力 / 历史 / 规则 / 经济 / 日常质感。卷一至少释放地理、势力、规则、经济。"
            hint="失败点：设定写得比正文还多，但读者在卷一一个都没看到。"
          />
        </div>
      )}

      {tab === '年表' && (
        <EntityList
          table={db.timeline}
          projectId={projectId}
          fields={timelineFields}
          titleKey="name"
          addLabel="加一个历史节点"
          makeDefault={(rows) => ({
            projectId,
            order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1,
            name: '',
            when: '',
            detail: '',
            effect: '',
            chapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => (d.when ? <Badge tone="muted">{d.when}</Badge> : null)}
          empty="年表从「二十年前那场变故」开始：主角的动机、反派的仇恨、规则的来历，都得在时间线上有出处。"
          hint="一条只写一件事。「波及到现在什么」才是重点——写不出这一栏，这个节点对正文就是没用的。"
        />
      )}
      {tab === '金手指' && (
        <div className="space-y-3">
          <GoldenCostAi projectId={projectId} />
          <EntityList
            table={db.goldenFingers}
            projectId={projectId}
            fields={gfFields}
            titleKey="name"
            addLabel="加一个金手指"
            makeDefault={() => ({
              projectId,
              name: '',
              ability: '',
              boundary: '',
              cost: '',
              growthPath: '',
              failCondition: '',
              counter: '',
              revealVolume: null,
              createdAt: t,
              updatedAt: t,
            })}
            badge={(d) => {
              const filled = [d.ability, d.boundary, d.cost, d.growthPath, d.failCondition, d.counter].filter(
                (x) => x.trim(),
              ).length
              return (
                <>
                  <RevealBadge value={d.revealVolume} />
                  <Badge tone={filled === 6 ? 'brand' : 'warn'}>六问 {filled}/6</Badge>
                </>
              )
            }}
            empty="六件事缺一件，后面就会崩：能力、边界、代价、成长路径、限制、反制。"
            hint="只有「能力」没有「限制」的金手指，写到 30 万字就无敌，然后全书失速。"
          />
        </div>
      )}

      {tab === '人物' && (
        <div className="space-y-4">
          <Link
            to="/characters"
            className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-surface px-3.5 py-3 transition-[border-color,background-color] hover:border-brand/45 hover:bg-paper/60"
          >
            <span className="min-w-0">
              <span className="block text-[12.5px] font-medium text-ink">人物关系搬到「人物谱系」了</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-ink-soft">
                关系图、连边、每个人没连上的提示都在那边，一页看完谁和谁是什么关系。
              </span>
            </span>
            <span className="shrink-0 text-[11px] font-medium text-brand">去人物谱系 →</span>
          </Link>
          <EntityList
            table={db.characters}
            projectId={projectId}
            fields={charFields}
            titleKey="name"
            addLabel="加一个人物"
            makeDefault={() => ({
              projectId,
              name: '',
              aliases: [],
              role: '助力者',
              want: '',
              obstacle: '',
              relationCurve: '',
              firstChapter: null,
              createdAt: t,
              updatedAt: t,
            })}
            badge={(d) => <Badge>{d.role || '未定功能位'}</Badge>}
            empty="先建功能位，再写小传：主角 1 / 每卷主要对手 1 / 终极对手 1 / 助力者 2–3 / 情感线 1–2 / 对照组 1–2。"
            hint="每个人物只填三项：想要什么、阻碍是什么、和主角的关系变化曲线。这三项写不出，这个人物就是废的。"
          />
        </div>
      )}

      {tab === '力量体系' && <PowerEditor projectId={projectId} />}

      {tab === '名词表' && (
        <EntityList
          table={db.terms}
          projectId={projectId}
          fields={termFields}
          titleKey="name"
          addLabel="加一个名词"
          makeDefault={() => ({
            projectId,
            name: '',
            type: '物品',
            definition: '',
            firstChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => <Badge>{d.type}</Badge>}
          empty="专有名词表是这个软件最该干的事：写到 50 万字时人名写错、境界写乱，全靠它兜。"
          hint="称谓校验会读人物库的别名：同一人物在一章里用超过 3 种称呼会报警。"
        />
      )}

      {tab === '约束词典' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <p className="max-w-2xl text-[11px] leading-relaxed text-ink-soft">
              一条 = 能力词 + 禁区词。正文某一段里同时出现两者，就报「疑似越界」交你确认 ——
              软件不做语义判断，只做命中。词之间用 <code className="rounded-md bg-paper-deep px-1">|</code>{' '}
              分隔可以写多个。
            </p>
            <Btn
              onClick={async () => {
                const gfs = await db.goldenFingers.where('projectId').equals(projectId).toArray()
                const exists = new Set(
                  (await db.constraints.where('projectId').equals(projectId).toArray()).map((r) => r.label),
                )
                const clauses = gfs
                  .flatMap((g) => `${g.boundary}；${g.failCondition}`.split(/[；;。\n]/))
                  .map((s) => s.trim())
                  .filter((s) => s.length > 3 && /不能|不可|无法|禁止|只在|仅|必须|失效|无效|代价|限制/.test(s))
                const fresh = [...new Set(clauses)].filter((c) => !exists.has(c))
                if (!fresh.length) {
                  toast('没有提取到新的限制条款，也可以直接手动加一条')
                  return
                }
                await db.constraints.bulkAdd(
                  fresh.map((c) => ({
                    projectId,
                    label: c,
                    abilityKeyword: '',
                    forbidKeyword: '',
                    note: '来自金手指六问，请补上能力词与禁区词',
                    enabled: true,
                    createdAt: t,
                    updatedAt: t,
                  })),
                )
                toast(`提取了 ${fresh.length} 条限制条款，填上能力词和禁区词才会参与校验`)
              }}
            >
              从金手指六问提取候选
            </Btn>
          </div>
          <EntityList
            table={db.constraints}
            projectId={projectId}
            fields={constraintFields}
            titleKey="label"
            addLabel="加一条约束"
            makeDefault={() => ({
              projectId,
              label: '',
              abilityKeyword: '',
              forbidKeyword: '',
              note: '',
              enabled: true,
              createdAt: t,
              updatedAt: t,
            })}
            badge={(d) => (
              <Badge tone={!d.enabled ? 'muted' : d.abilityKeyword && d.forbidKeyword ? 'brand' : 'warn'}>
                {!d.enabled ? '已停用' : d.abilityKeyword && d.forbidKeyword ? '生效中' : '缺关键词'}
              </Badge>
            )}
            empty="例：能力词「飞」+ 禁区词「白天」→ 扫描到「他在白天飞了起来」就会报警，你再判断是笔误还是故意破例。"
            hint="只有两条都填了才会参与校验；判定结果一律是「候选」，最终由你确认。"
          />
        </div>
      )}

      {tab === '数值表' && (
        <EntityList
          table={db.numericFacts}
          projectId={projectId}
          fields={numericFields}
          titleKey="name"
          addLabel="加一条数值"
          makeDefault={() => ({
            projectId,
            name: '',
            value: 0,
            unit: '',
            note: '',
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => (
            <Badge>
              {d.value}
              {d.unit}
            </Badge>
          )}
          empty="登记那些「绝不能写错」的数：楼栋数、人数、距离、金额、年限。正文附近的数字对不上就会报。"
          hint="支持阿拉伯数字与中文数字（七栋 / 十二人 / 一百二十里）。单位留空则只比数字。"
        />
      )}

      <NextStepBar
        step="④ 设定"
        to="/outline"
        nextLabel="⑤ 大纲"
        note="设定不是越全越好：写下去会用到的那几条才值得写，空着的等用到了再补。"
      />
    </div>
  )
}

export function SettingPage() {
  return (
    <RequireProject>
      <SettingInner />
    </RequireProject>
  )
}
