import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { Project } from '../db/types'
import { CHANNELS, GENRE_GROUPS, SUB_GENRES, TAG_POOL } from '../lib/options'
import { useApp } from '../store/app'
import { RequireProject } from '../components/RequireProject'
import { TagInput } from '../components/TagInput'
import { NextStepBar } from '../components/NextStepBar'
import { PageSkeleton, Badge, Btn, Checkbox, Field, Input, PageHeader, ProgressRing, Section, Select, Textarea } from '../components/ui'

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-[11px] leading-relaxed">
      <span className={ok ? 'text-brand' : 'text-red-500'}>{ok ? '✓' : '✗'}</span>
      <span className={ok ? 'text-ink-soft' : 'text-red-700'}>{children}</span>
    </div>
  )
}

/** 字数这类数字没人愿意一个个敲：给几档常见的，点一下就行 */
function Presets({ list, onPick, suffix }: { list: number[]; onPick: (v: number) => void; suffix?: string }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {list.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className="rounded-md border border-line bg-paper/60 px-2 py-0.5 text-[10px] tabular-nums text-ink-soft transition-[color,background-color,border-color] hover:border-brand/40 hover:text-brand"
        >
          {v >= 10000 ? `${v / 10000} 万` : v.toLocaleString()}
          {suffix}
        </button>
      ))}
    </div>
  )
}

/** 卖点三条验收线：软件判不了好坏，但可以记住你勾过哪几条 */
const PITCH_LINES = [
  '陌生人听完会追问「然后呢」',
  '这一句能反推出 20 个以上具体冲突',
  '能和榜单前 20 名指出一处不同',
]


function SetupInner() {
  const id = useApp((s) => s.currentProjectId)!
  const project = useLiveQuery(() => db.projects.get(id), [id])

  const [draft, setDraft] = useState<Project | null>(null)
  const [saved, setSaved] = useState(false)
  const navigate = useNavigate()
  /** 三条验收线存本机：换设备不跟走，但它本来就是个提醒，不是数据 */
  const pitchKey = `novel-forge-pitch-check-${id}`
  const [pitchOk, setPitchOk] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(pitchKey) ?? '[]') as string[]
    } catch {
      return []
    }
  })
  const togglePitch = (label: string) => {
    const next = pitchOk.includes(label) ? pitchOk.filter((x) => x !== label) : [...pitchOk, label]
    setPitchOk(next)
    localStorage.setItem(pitchKey, JSON.stringify(next))
  }
  const dirty = useRef(false)
  const pending = useRef<Partial<Project>>({})
  const timer = useRef<number | undefined>(undefined)
  const savedTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (project && !dirty.current) setDraft(project)
  }, [project])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(savedTimer.current)
    },
    [],
  )

  const patch = (p: Partial<Project>) => {
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const changes = { ...pending.current, updatedAt: Date.now() }
      pending.current = {}
      await db.projects.update(id, changes)
      dirty.current = false
      // 停手 350ms 才写库，不给个回执，人不知道到底存没存
      setSaved(true)
      window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setSaved(false), 2600)
    }, 350)
  }

  if (!draft) return <PageSkeleton main="h-64" rows={2} />

  const subs = draft.subGenres
  const tagsOk = draft.tags.length >= 3 && draft.tags.length <= 5
  const subOk = subs.length >= 1 && subs.length <= 2
  const channelDef = CHANNELS.find((c) => c.value === draft.channel)

  /**
   * 体检结果只在一处算（项数随频道口径浮动，别再写死「六项」）：右侧面板逐条显示，顶部卡只取通过数画环，
   * 免得两处口径慢慢走偏（改了一条忘了另一条）。
   */
  const checks = [
    { ok: !!draft.genreGroup, label: '大类已选（只选 1 个）' },
    { ok: subOk, label: `子类 1–2 个（当前 ${subs.length}）` },
    { ok: tagsOk, label: `标签 3–5 个（当前 ${draft.tags.length}）` },
    { ok: !!draft.channel, label: '频道已选' },
    { ok: draft.pitch.trim().length >= 20, label: '卖点写够一句话' },
    { ok: draft.chapterWords > 0 && draft.dailyWords > 0, label: '单章字数 / 日更已填' },
    // 频道口径里的「单章 2000 字左右」原来只印一行字、不参与判定；这里落成第 7 项
    ...(channelDef?.chapterWordsMax
      ? [
          {
            ok: draft.chapterWords > 0 && draft.chapterWords <= channelDef.chapterWordsMax,
            label: `单章 ≤ ${channelDef.chapterWordsMax} 字（${channelDef.value}口径，当前 ${draft.chapterWords}）`,
          },
        ]
      : []),
  ]
  const passed = checks.filter((c) => c.ok).length

  /** 篇幅倒推：这几个数在三个地方要用（顶部卡、统计条、校验），一次算清 */
  const chapters = Math.ceil(draft.targetWords / Math.max(1, draft.chapterWords))
  const writeDays = Math.ceil(draft.targetWords / Math.max(1, draft.dailyWords))
  const stockDays = Math.floor(draft.stockWords / Math.max(1, draft.dailyWords))
  const endMonth = (() => {
    if (!draft.targetWords || !draft.dailyWords) return ''
    const d = new Date(Date.now() + writeDays * 86400000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })()
  // 日更写不满一章，等于永远断在半章上，节奏会散 —— 这是真实约束，不是评分
  const shortChapter =
    draft.chapterWords > 0 && draft.dailyWords > 0 && draft.dailyWords < draft.chapterWords

  /** 卖点字数：只提示长度，不评价写得好不好 */
  const pitchLen = draft.pitch.trim().length
  const pitchHint =
    pitchLen === 0
      ? ''
      : pitchLen < 40
        ? '偏短 —— 可能只写了类型，没写冲突'
        : pitchLen > 200
          ? '偏长 —— 一句话念不完，砍掉形容词'
          : '长度合适'
  /** 章数过多：单本追到一千章以上的人很少，提醒一下不算评判 */
  const tooManyChapters = chapters > 1200

  const toggleSub = (s: string) => {
    if (subs.includes(s)) patch({ subGenres: subs.filter((x) => x !== s) })
    else if (subs.length < 2) patch({ subGenres: [...subs, s] })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="①"
        title="选题"
        desc="软件在这里只做三件事：把选择结构化、卡住明显不成立的选择、把你自己的判断记下来。卖点、差异化这些不生成 —— 生成出来的几乎都是套路合集。"
      />

      {/* 选题卡：四段表单填完，得有个地方能一眼看到「这本书现在是什么样」 */}
      <section className="relative overflow-hidden rounded-2xl border border-line/70 bg-surface">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_0%_-60%,var(--paper-glow)_0%,transparent_65%)]"
        />
        <div className="relative flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
          <div
            className="min-w-0 cursor-pointer"
            title="点了跳到下面填这一句的地方"
            onClick={() => document.getElementById('sec-genre')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <div className="truncate text-[17px] font-semibold leading-snug text-ink">
              {draft.topicLine?.trim() || (
                <span className="text-[13px] font-normal text-ink-soft/85">
                  还没写一句话题材 —— 下面填完，这里就是这本书的门面
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {draft.genreGroup ? <Badge tone="brand">{draft.genreGroup}</Badge> : <Badge tone="muted">未选大类</Badge>}
              {subs.map((s) => (
                <Badge key={s}>{s}</Badge>
              ))}
              {draft.channel && <Badge tone="muted">{draft.channel}</Badge>}
              {draft.tags.map((t) => (
                <span key={t} className="rounded-md bg-paper-deep px-1.5 py-0.5 text-[11px] text-ink-soft">
                  #{t}
                </span>
              ))}
              {saved && <span className="text-[10px] text-brand/60">已自动保存</span>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-4 sm:gap-6">
            <div className="flex items-center gap-4 text-center sm:gap-5">
              <div>
                <div className="font-serif text-[16px] leading-none text-ink">
                  {draft.targetWords ? (draft.targetWords / 10000).toFixed(0) : '—'}
                </div>
                <div className="mt-1 text-[10px] text-ink-soft/85">万字</div>
              </div>
              <div>
                <div className="font-serif text-[16px] leading-none text-ink">
                  {draft.chapterWords ? chapters : '—'}
                </div>
                <div className="mt-1 text-[10px] text-ink-soft/85">章</div>
              </div>
              <div>
                <div className="whitespace-nowrap font-serif text-[16px] leading-none text-ink">{endMonth || '—'}</div>
                <div className="mt-1 text-[10px] text-ink-soft/85">写完</div>
              </div>
            </div>

            <ProgressRing pct={(passed / checks.length) * 100} size={62} stroke={6}>
              <span className="font-serif text-[13px] leading-none text-ink">
                {passed}
                <span className="text-[10px] text-ink-soft">/{checks.length}</span>
              </span>
            </ProgressRing>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5">
          <div id="sec-genre" className="scroll-mt-24">
          <Section title="题材（三层组合）" desc="大类定读者池，子类定竞争密度，标签定点击率。">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="大类（只选 1 个）" required>
                <Select
                  value={draft.genreGroup}
                  onChange={(e) => patch({ genreGroup: e.target.value, subGenres: [] })}
                >
                  <option value="">请选择</option>
                  {GENRE_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="频道（决定指标与节奏）" required>
                <Select value={draft.channel} onChange={(e) => patch({ channel: e.target.value })}>
                  <option value="">请选择</option>
                  {CHANNELS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.value}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-xs font-medium text-ink-soft">
                  子类（1–2 个）<span className="ml-1 text-[10px] font-normal">选三个以上说明没想清楚</span>
                </span>
                <span className="text-[10px] text-ink-soft/85">{subs.length} / 2</span>
              </div>
              {draft.genreGroup ? (
                <div className="flex flex-wrap gap-1.5">
                  {(SUB_GENRES[draft.genreGroup] ?? []).map((s) => {
                    const on = subs.includes(s)
                    const disabled = !on && subs.length >= 2
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleSub(s)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                          on
                            ? 'border-brand bg-brand/10 font-medium text-brand'
                            : disabled
                              ? 'cursor-not-allowed border-line/60 text-ink-soft/85'
                              : 'border-line bg-surface text-ink-soft hover:border-ink-soft/40'
                        }`}
                      >
                        {s}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-ink-soft/85">先选大类</p>
              )}
            </div>

            <div className="mt-4">
              <Field label="标签（3–5 个）" required>
                <TagInput
                  value={draft.tags}
                  onChange={(tags) => patch({ tags })}
                  suggestions={TAG_POOL}
                  max={5}
                  placeholder="回车添加，如：规则怪谈"
                />
              </Field>
            </div>

            <div className="mt-4">
              <Field label="一句话题材描述" hint="不要求是卖点，只要能让别人一秒知道这是什么书。">
                <Input
                  value={draft.topicLine ?? ''}
                  placeholder="一个只能看见未来 24 小时报修单的夜班物业……"
                  onChange={(e) => patch({ topicLine: e.target.value })}
                />
              </Field>
            </div>
          </Section>
          </div>

          <div id="sec-pitch" className="scroll-mt-24">
          <Section
            title="核心卖点一句话"
            desc="公式：谁 + 什么困境 + 什么独特手段 + 什么情绪回报。这一句要能反推出 20 个具体冲突。"
          >
            <Textarea
              rows={4}
              value={draft.pitch}
              placeholder="谁：被业主投诉到想辞职的夜班物业；困境：整栋楼变成怪谈；手段：一张只能看见未来 24 小时报修单的值班表；回报：从想跑路到把业主满意度做到 4.9。"
              onChange={(e) => patch({ pitch: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] text-ink-soft/85">
              <span className="tabular-nums">{pitchLen} 字</span>
              {pitchHint && <span>{pitchHint}</span>}
              <button
                type="button"
                title="把四要素拆成四行照着填；不想用可以删掉"
                onClick={() =>
                  patch({
                    pitch: (draft.pitch.trim() ? draft.pitch.trimEnd() + '\n\n' : '') + '谁：\n困境：\n手段：\n回报：',
                  })
                }
                className="rounded-md border border-line bg-paper/60 px-2 py-0.5 text-[10px] text-ink-soft transition-[color,background-color,border-color] hover:border-brand/40 hover:text-brand"
              >
                插入四要素骨架
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[
                { t: '设定卖点', d: '金手指本身新奇', e: '能看见他人寿元，在修仙界做寿命买卖' },
                { t: '关系卖点', d: '人物搭配反常识', e: '退休杀手给仇人的女儿当保姆' },
                { t: '情绪卖点', d: '情绪承诺明确', e: '被当提款机的长姐重生后先撕户口本' },
              ].map((m) => (
                <div key={m.t} className="rounded-lg border border-line bg-paper/60 p-3">
                  <div className="text-[11px] font-medium">{m.t}</div>
                  <div className="mt-0.5 text-[10px] text-ink-soft/85">{m.d}</div>
                  <div className="mt-1.5 text-[10px] leading-relaxed text-ink-soft">「{m.e}」</div>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-lg border border-line bg-paper/50 p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-medium">三条验收线（自己勾，软件不评分）</span>
                <span className="text-[10px] tabular-nums text-ink-soft">{pitchOk.length} / 3</span>
              </div>
              <div className="mt-1.5 space-y-1">
                {PITCH_LINES.map((line) => {
                  const on = pitchOk.includes(line)
                  return (
                    <label key={line} className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed">
                      <Checkbox size="sm" className="mt-0.5" checked={on} onChange={() => togglePitch(line)} />
                      <span className={on ? 'text-ink-soft/85 line-through' : 'text-ink'}>{line}</span>
                    </label>
                  )
                })}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-ink-soft/85">
                这三条只能人来判。填完自己念一遍 —— 勾上是给自己留个记号，不参与评分。
              </p>
            </div>
          </Section>
          </div>

          <div id="sec-length" className="scroll-mt-24">
          <Section title="篇幅与更新（倒推产能）" desc="先把字数与节奏定死，再决定日更能不能撑住。">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="目标总字数">
                <Input
                  type="number"
                  value={draft.targetWords || ''}
                  onChange={(e) => patch({ targetWords: Number(e.target.value) || 0 })}
                />
                <Presets list={[300000, 600000, 1000000, 2000000]} onPick={(v) => patch({ targetWords: v })} />
              </Field>
              <Field label="单章字数" hint={`当前频道建议：${draft.channel === '男频免费' ? '1800–2200' : draft.channel === '男频付费' ? '2500–3500' : '按频道习惯'}`}>
                <Input
                  type="number"
                  value={draft.chapterWords || ''}
                  onChange={(e) => patch({ chapterWords: Number(e.target.value) || 0 })}
                />
                <Presets list={[1500, 2000, 3000]} suffix=" 字" onPick={(v) => patch({ chapterWords: v })} />
              </Field>
              <Field label="日更字数">
                <Input
                  type="number"
                  value={draft.dailyWords || ''}
                  onChange={(e) => patch({ dailyWords: Number(e.target.value) || 0 })}
                />
                <Presets list={[3000, 6000, 9000]} suffix=" 字" onPick={(v) => patch({ dailyWords: v })} />
              </Field>
              <Field label="现有存稿字数">
                <Input
                  type="number"
                  value={draft.stockWords || ''}
                  onChange={(e) => patch({ stockWords: Number(e.target.value) || 0 })}
                />
              </Field>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
                <div className="text-[10px] text-ink-soft/85">预计章节</div>
                <div className="mt-1 font-serif text-[15px] leading-none text-ink">
                  {draft.targetWords && draft.chapterWords ? `${chapters} 章` : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
                <div className="text-[10px] text-ink-soft/85">纯写天数</div>
                <div className="mt-1 font-serif text-[15px] leading-none text-ink">
                  {draft.targetWords && draft.dailyWords ? `${writeDays} 天` : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
                <div className="text-[10px] text-ink-soft/85">存稿能顶</div>
                <div className="mt-1 font-serif text-[15px] leading-none text-ink">
                  {draft.dailyWords ? `${stockDays} 天` : '—'}
                </div>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-soft">
              {endMonth && <span>按当前日更，{endMonth} 写完</span>}
              {draft.targetWords > 0 && draft.stockWords > 0 && (
                <span>存稿覆盖 {Math.min(100, Math.round((draft.stockWords / draft.targetWords) * 100))}%</span>
              )}
            </div>

            {shortChapter && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                日更 {draft.dailyWords} 字写不满单章 {draft.chapterWords} 字 —— 每天都在半章上断，节奏会散。要么把单章压到{' '}
                {Math.max(500, Math.floor(draft.dailyWords / 500) * 500)} 字，要么把日更提到{' '}
                {Math.ceil(draft.chapterWords / 100) * 100} 字。
              </div>
            )}

            {tooManyChapters && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                按这个字数与单章，要写 {chapters.toLocaleString()} 章 —— 单本很少有人在平台上追到一千章以上。
                要么压目标字数，要么把单章加长。
              </div>
            )}
          </Section>
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-xs font-semibold">本页</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { id: 'sec-genre', label: '题材' },
                { id: 'sec-pitch', label: '卖点' },
                { id: 'sec-length', label: '篇幅' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="rounded-md border border-line bg-paper/60 px-2 py-1 text-[11px] text-ink-soft transition-[color,background-color,border-color] hover:border-brand/40 hover:text-brand"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              passed === checks.length ? 'border-brand/40 bg-brand/[0.04]' : 'border-line bg-surface'
            }`}
          >
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold">选题体检</span>
              <span className={`text-[10px] ${passed === checks.length ? 'text-brand' : 'text-ink-soft/85'}`}>
                {passed}/{checks.length}
              </span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full min-w-[2px] rounded-full bg-brand transition-[width] duration-500"
                style={{ width: `${(passed / checks.length) * 100}%` }}
              />
            </div>
            <div className="mt-3 space-y-2">
              {checks.map((c) => (
                <Check key={c.label} ok={c.ok}>
                  {c.label}
                </Check>
              ))}
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-[10px] leading-relaxed text-ink-soft/85">
                {passed === checks.length
                  ? `${checks.length} 项都过了。这只是最低门槛，不等于选题好 —— 往②走之前，自己把卖点念一遍。`
                  : '这里只检查「有没有想清楚」，不检查「好不好」。第 2、3 项超限时输入控件会直接拦住。'}
              </p>
              {passed === checks.length && (
                <Btn variant="primary" className="mt-2 w-full" onClick={() => navigate('/verify')}>
                  去②验证 →
                </Btn>
              )}
            </div>
          </div>

          {channelDef && (
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">频道硬约束</span>
                <Badge tone="brand">{channelDef.value}</Badge>
              </div>
              <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed">
                <div className="text-ink-soft">
                  核心指标：<span className="text-ink">{channelDef.metrics}</span>
                </div>
                <div className="text-ink-soft">
                  硬约束：<span className="text-ink">{channelDef.constraint}</span>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-[11px] leading-relaxed text-amber-900">
            <div className="font-semibold">选题小提醒</div>
            <p className="mt-1.5">只点大类（「我写玄幻」）还不算选题成立：得落到 1–2 个具体子类。子类贪多容易写散，聚焦一两个才立得住。</p>
          </div>

          <Btn
            variant="ghost"
            className="w-full"
            onClick={() => document.querySelector<HTMLElement>('main')?.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            回到顶部
          </Btn>
        </div>
      </div>

      <NextStepBar
        step="① 选题"
        items={checks}
        hard
        to="/verify"
        nextLabel="② 验证"
        note="选题能往下走了。②要做的第一件事是对标，不是继续想 —— 去想之前先看榜单前 20 名。"
      />
    </div>
  )
}

export function SetupPage() {
  return (
    <RequireProject>
      <SetupInner />
    </RequireProject>
  )
}