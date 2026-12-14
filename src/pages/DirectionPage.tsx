import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chaptersOf, projectById } from '../db/queries'
import type { DirectionProfile } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, EmptyHint, Field, Input, PageHeader, PageSkeleton, Section, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { AiCandidates } from '../components/AiCandidates'
import { useDraft } from '../hooks/useDraft'
import { useApp } from '../store/app'
import { HOOK_TYPES, PLEASURE_TYPES, POVS, STRUCTURES, STYLES, TONES, type ChoiceDef } from '../lib/options'
import { composeOneLine, directionIssues, directionProgress } from '../lib/direction'

/** 每个选项的代价：选了它，等于放弃了什么。只写判断，不替人做判断。 */
const MEANS_POV: Record<string, string> = {
  第一人称: '只能写「我」知道的事——配角的秘密要靠行动暴露，不能直接写他的心理',
  第三人称限知: '主角不在场的戏只能靠转述或事后发现，别硬切过去',
  第三人称全知: '随时能切视角，但读者会失去「跟紧一个人」的紧张感',
  双视角交替: '两条线都得各自有钩子，切换时读者可能只追一条',
}

const MEANS_STRUCTURE: Record<string, string> = {
  单线推进: '所有支线都要能回到主线，写副线就是在欠债',
  双线并行: '每 3–5 章必须交汇一次，否则读者会以为你忘了那条线',
  单元剧: '主线推进慢，追更动力全靠单个事件的质量',
  群像多线: '每个视角都得有独立目标，人物一多读者就记不住',
}

const MEANS_TONE: Record<string, string> = {
  爽感优先: '逻辑可以让人一步，但每章都得有回报，低压章节会掉人',
  热血: '情绪要一直高，连续两章低气压读者就以为你写崩了',
  悬疑压迫: '读者要一直不安，爽点来得太早会泄气',
  轻松沙雕: '节奏必须快，一慢就尬',
  克制写实: '爽点少，靠细节留人，更新一慢就很吃亏',
}

const MEANS_STYLE: Record<string, string> = {
  白描快节奏: '句子短、形容词少，抒情段落会显得突兀',
  细节铺陈: '慢热，前 10 章要忍住不上强度',
  对白驱动: '人物说话必须能分辨是谁，否则整本糊成一片',
  文青叙述: '语言本身是卖点，但要牺牲速度',
}

const MEANS_PLEASURE: Record<string, string> = {
  打脸: '每 3–5 章要有一次「被看轻 → 翻盘」，否则这条线是空的',
  升级: '要给读者看得见的等级差，只写「变强了」不算',
  获得: '每次获得都该有代价，否则读者不珍惜',
  揭秘: '信息差得一直存在，答案给太快这条线就没了',
  情感: '关系变化要落到具体事件，只写「心动了」不算',
  经营: '得有一张读者记得住的账：收入、成本、增长',
  复仇: '目标要一直活着，仇报完书就完了',
  反转: '反转要能回看成立，不能靠藏信息作弊',
}

const MEANS_HOOK: Record<string, string> = {
  悬念: '每章留一个没答的问题，但别攒太多不收',
  反转: '章末翻一次认知，每章都翻会让人不信',
  新信息: '每章给一条读者不知道的事，这条最容易稳',
  危机: '章末把主角推到悬崖边，下章必须给出解法',
  承诺: '章末许一个明确的期待，下章要兑现，欠多了会掉信任',
}

const DISCIPLINE_TEMPLATES = [
  '不写超过 300 字的设定说明文',
  '不让主角连续两章被动挨打',
  '不为爽让反派降智',
  '每章至少推进一个具体目标',
  '不临时加体系，除非前文埋过',
  '章末不用「一切才刚刚开始」收尾',
]

const SECTIONS = [
  { id: 'sec-pov', label: '视角与结构' },
  { id: 'sec-tone', label: '基调与文风' },
  { id: 'sec-pleasure', label: '爽点与钩子' },
  { id: 'sec-formula', label: '定位公式' },
  { id: 'sec-disc', label: '写作纪律' },
]

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** clipboard 在无权限的浏览器里会直接拒绝，退回 textarea + execCommand */
function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(ta)
  return ok
}

function ChoiceRow({
  label,
  hint,
  options,
  value,
  means,
  onChange,
}: {
  label: string
  hint?: string
  options: readonly (ChoiceDef | string)[]
  value: string
  means?: Record<string, string>
  onChange: (v: string) => void
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-xs font-medium">{label}</span>
        {hint && <span className="text-xs text-ink-soft/85">{hint}</span>}
        <span className={`ml-auto text-xs ${value ? 'text-brand' : 'text-ink-soft/85'}`}>{value ? '已定' : '未定'}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const v = typeof o === 'string' ? o : o.value
          const desc = typeof o === 'string' ? '' : o.desc
          const on = value === v
          return (
            <button
              key={v}
              onClick={() => onChange(on ? '' : v)}
              title={desc}
              className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                on
                  ? 'border-brand bg-brand/8 text-brand ring-1 ring-brand/20'
                  : 'border-line bg-surface text-ink-soft hover:border-ink-soft/40 hover:text-ink'
              }`}
            >
              <span className={on ? 'font-medium' : ''}>{v}</span>
              {desc && <span className="mt-0.5 block text-xs leading-snug text-ink-soft/85">{desc}</span>}
            </button>
          )
        })}
      </div>
      {means && value && means[value] && (
        <p className="mt-2 border-l-2 border-brand/30 pl-2 text-xs leading-relaxed text-ink-soft">
          选了它意味着：{means[value]}
        </p>
      )}
    </div>
  )
}

function DirectionInner() {
  const projectId = useApp((s) => s.currentProjectId)!

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const chapters = useLiveQuery(() => chaptersOf(projectId), [projectId])
  const characters = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const direction = useLiveQuery(() => db.direction.get(projectId), [projectId])

  const { draft: dir, patch } = useDraft<DirectionProfile>(direction, (p) =>
    db.direction.update(projectId, { ...p, updatedAt: now() }),
  )

  const [copied, setCopied] = useState('')
  const [copyFallback, setCopyFallback] = useState('')

  /** 轻决策：在方向页就能签做 / 换角度 / 不做，不必先打开②验证；理由与备选仍在验证页补 */
  const saveVerdict = async (verdict: 'doing' | 'pivot' | 'not') => {
    await db.projects.update(projectId, { verdict, updatedAt: now() })
  }

  useEffect(() => {
    db.direction.get(projectId).then((d) => {
      if (!d) {
        db.direction.put({
          projectId,
          pov: '',
          structure: '',
          tone: '',
          style: '',
          mainPleasure: '',
          mainHook: '',
          likeWhat: '',
          different: '',
          oneLine: '',
          discipline: ['', '', ''],
          note: '',
          updatedAt: now(),
        })
      }
    })
  }, [projectId])

  const issues = useMemo(
    () => (dir && project && chapters && characters ? directionIssues(dir, project, chapters, characters) : []),
    [dir, project, chapters, characters],
  )
  const progress = useMemo(() => directionProgress(dir), [dir])

  const gaps = useMemo(
    () => [
      { label: '叙事视角', id: 'sec-pov', ok: !!dir?.pov },
      { label: '结构', id: 'sec-pov', ok: !!dir?.structure },
      { label: '情绪基调', id: 'sec-tone', ok: !!dir?.tone },
      { label: '文风', id: 'sec-tone', ok: !!dir?.style },
      { label: '主线爽点', id: 'sec-pleasure', ok: !!dir?.mainPleasure },
      { label: '钩子偏好', id: 'sec-pleasure', ok: !!dir?.mainHook },
      { label: '一句话定位', id: 'sec-formula', ok: !!(dir && composeOneLine(dir)) },
      { label: '纪律 3 条', id: 'sec-disc', ok: !!dir && dir.discipline.filter((x) => x.trim()).length >= 3 },
    ],
    [dir],
  )

  if (!project || !chapters || !characters || !dir) {
    return <PageSkeleton main="h-64" rows={2} />
  }

  const oneLine = composeOneLine(dir)
  const reds = issues.filter((i) => i.level === 'red')
  const yellows = issues.filter((i) => i.level === 'yellow')
  const openGaps = gaps.filter((g) => !g.ok)
  const ruleCount = dir.discipline.filter((x) => x.trim()).length
  const lineLen = oneLine.replace(/\s/g, '').length
  const halfLine = !dir.oneLine.trim() && !(dir.likeWhat.trim() && dir.different.trim())
  const lineHint = !oneLine
    ? '还没拼出来：上面两格至少填一格'
    : halfLine
      ? '只写了一半：补上「哪里不一样」，这句才算说清'
      : lineLen < 12
        ? '太短：说得清处境，说不清差别'
        : lineLen > 70
          ? '太长：一句话 40–60 字最好念，砍掉修辞'
          : '长度合适，念一遍不喘就是对的'

  const summary = [
    { key: '视角', value: dir.pov, id: 'sec-pov' },
    { key: '结构', value: dir.structure, id: 'sec-pov' },
    { key: '基调', value: dir.tone, id: 'sec-tone' },
    { key: '文风', value: dir.style, id: 'sec-tone' },
    { key: '爽点', value: dir.mainPleasure, id: 'sec-pleasure' },
    { key: '钩子', value: dir.mainHook, id: 'sec-pleasure' },
  ]

  const fillRule = (text: string) => {
    if (dir.discipline.includes(text)) return
    const idx = dir.discipline.findIndex((x) => !x.trim())
    if (idx < 0) return
    const next = [...dir.discipline]
    next[idx] = text
    patch({ discipline: next })
  }

  const copyDirection = async () => {
    const lines = [
      `《${project.title}》创作方向`,
      `视角 ${dir.pov || '未定'} · 结构 ${dir.structure || '未定'} · 基调 ${dir.tone || '未定'}`,
      `文风 ${dir.style || '未定'} · 爽点 ${dir.mainPleasure || '未定'} · 钩子 ${dir.mainHook || '未定'}`,
      oneLine ? `一句话：${oneLine}` : '',
      ruleCount > 0
        ? '纪律：' +
          dir.discipline
            .filter((x) => x.trim())
            .map((x, i) => `${i + 1}. ${x.trim()}`)
            .join('；')
        : '',
    ]
      .filter(Boolean)
      .join('\n')
    try {
      await navigator.clipboard.writeText(lines)
      setCopied('已复制')
      setCopyFallback('')
    } catch {
      if (fallbackCopy(lines)) {
        setCopied('已复制')
        setCopyFallback('')
      } else {
        setCopied('已备好，手动复制')
        setCopyFallback(lines)
      }
    }
    window.setTimeout(() => setCopied(''), 2000)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="③"
        title="创作方向"
        desc="这一页只做一件事：把「怎么写」定死。视角、结构、基调、爽点、钩子一旦定了，后面的设定和大纲都要按它来——方向不定，写到 30 章一定会漂。"
        actions={
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <span className="text-xs text-ink-soft">
              {progress.done}/{progress.total}
            </span>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          {project && (
            <div className="rounded-xl border border-line/80 bg-surface px-3.5 py-3 text-xs leading-relaxed shadow-[var(--shadow-card)]">
              <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-ink">
                市场决定（可选）
                {project.verdict && (
                  <Badge
                    tone={
                      project.verdict === 'doing'
                        ? 'brand'
                        : project.verdict === 'not'
                          ? 'danger'
                          : project.verdict === 'pivot'
                            ? 'warn'
                            : 'muted'
                    }
                  >
                    {project.verdict === 'doing'
                      ? '决定做'
                      : project.verdict === 'not'
                        ? '判定不做'
                        : project.verdict === 'pivot'
                          ? '换角度'
                          : '未签'}
                  </Badge>
                )}
              </div>

              {project.verdict ? (
                <>
                  {(project.verdictNote ?? '').trim() && <p className="text-ink-soft">理由：{project.verdictNote}</p>}
                  {(project.alternatives ?? []).filter((x) => x && x.trim()).length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      <div className="text-ink-soft/85">可选用的差异化备选（定方向时可挑一条落地）：</div>
                      {(project.alternatives ?? [])
                        .filter((x) => x && x.trim())
                        .map((a, i) => (
                          <div key={i} className="text-ink-soft">· {a}</div>
                        ))}
                    </div>
                  )}
                  <Link to="/verify" className="mt-1.5 inline-block text-ink-soft underline">
                    去②验证页补理由 / 备选
                  </Link>
                </>
              ) : (
                <>
                  <p className="text-ink-soft">还没做决定。想清楚这本书做不做，可直接在这里签一个，不必先打开验证页：</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void saveVerdict('doing')}
                      className="rounded-full border border-line px-2.5 py-1 text-xs text-ink hover:border-brand hover:text-brand"
                    >
                      决定做
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveVerdict('pivot')}
                      className="rounded-full border border-line px-2.5 py-1 text-xs text-ink hover:border-amber-500 hover:text-amber-600"
                    >
                      换角度
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveVerdict('not')}
                      className="rounded-full border border-line px-2.5 py-1 text-xs text-ink hover:border-danger hover:text-danger"
                    >
                      不做
                    </button>
                  </div>
                  <p className="mt-1.5 text-ink-soft/85">理由和 3 条差异化备选，到②验证页补。</p>
                </>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-line/80 bg-surface px-3.5 py-2.5 text-xs shadow-[var(--shadow-card)]">
            <span className="text-xs font-medium text-ink-soft/85">当前方向</span>
            {summary.map((s) => (
              <button
                key={s.key}
                onClick={() => jumpTo(s.id)}
                className={s.value ? 'text-ink hover:text-brand' : 'text-ink-soft/85 underline decoration-dotted underline-offset-2 hover:text-ink'}
              >
                <span className="text-xs text-ink-soft/85">{s.key}</span> {s.value || '未定'}
              </button>
            ))}
            <button
              onClick={copyDirection}
              className="ml-auto rounded-lg border border-line px-2 py-1 text-xs text-ink-soft transition hover:border-ink-soft/40 hover:text-ink"
            >
              {copied || '复制方向卡'}
            </button>
          </div>

          {copyFallback && (
            <textarea
              readOnly
              value={copyFallback}
              rows={6}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-xl border border-line bg-paper/60 p-2.5 font-mono text-xs leading-relaxed text-ink-soft"
            />
          )}

          <Section
            title="一致性检查"
            desc="机器能查的部分：方向和已经写下的东西对不上，或者几个选择之间互相打架。"
            actions={
              <span className="text-xs text-ink-soft">
                {reds.length} 红 · {yellows.length} 黄
              </span>
            }
          >
            {issues.length === 0 ? (
              <EmptyHint>
                {progress.done === 0
                  ? '还没填。先把下面六个维度和定位公式填完，这里才会开始查。'
                  : '没有发现矛盾：方向和你写下的细纲、人物、频道约束是一致的。'}
              </EmptyHint>
            ) : (
              <div className="space-y-2">
                {issues.map((i) => (
                  <div
                    key={i.key}
                    className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                      i.level === 'red' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={i.level === 'red' ? 'danger' : 'warn'}>{i.level === 'red' ? '矛盾' : '注意'}</Badge>
                      <span className="font-medium">{i.title}</span>
                      {i.to && (
                        <a href={`#${i.to}`} className="ml-auto underline decoration-current/30 underline-offset-2">
                          去处理 →
                        </a>
                      )}
                    </div>
                    <p className="mt-1 opacity-80">{i.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <div id="sec-pov" className="scroll-mt-24">
            <Section
              title="视角与结构"
              desc="谁在讲、故事怎么铺。这两项定了就别中途换——换视角等于换一本书。"
              actions={
                <Badge tone={dir.pov && dir.structure ? 'brand' : 'muted'}>
                  {[dir.pov, dir.structure].filter(Boolean).length}/2
                </Badge>
              }
            >
              <div className="grid gap-5 lg:grid-cols-2">
                <ChoiceRow
                  label="叙事视角"
                  options={POVS}
                  value={dir.pov}
                  means={MEANS_POV}
                  onChange={(pov) => patch({ pov })}
                />
                <ChoiceRow
                  label="结构"
                  options={STRUCTURES}
                  value={dir.structure}
                  means={MEANS_STRUCTURE}
                  onChange={(structure) => patch({ structure })}
                />
              </div>
            </Section>
          </div>

          <div id="sec-tone" className="scroll-mt-24">
            <Section
              title="基调与文风"
              desc="读起来是什么味道、句子长什么样。基调影响读者情绪，文风影响阅读速度。"
              actions={
                <Badge tone={dir.tone && dir.style ? 'brand' : 'muted'}>
                  {[dir.tone, dir.style].filter(Boolean).length}/2
                </Badge>
              }
            >
              <div className="grid gap-5 lg:grid-cols-2">
                <ChoiceRow
                  label="情绪基调"
                  options={TONES}
                  value={dir.tone}
                  means={MEANS_TONE}
                  onChange={(tone) => patch({ tone })}
                />
                <ChoiceRow
                  label="文风"
                  options={STYLES}
                  value={dir.style}
                  means={MEANS_STYLE}
                  onChange={(style) => patch({ style })}
                />
              </div>
            </Section>
          </div>

          <div id="sec-pleasure" className="scroll-mt-24">
            <Section
              title="爽点与钩子"
              desc="读者为什么追、章末靠什么留人。这两项会在 ⑥ 细纲里逐章对账。"
              actions={
                <Badge tone={dir.mainPleasure && dir.mainHook ? 'brand' : 'muted'}>
                  {[dir.mainPleasure, dir.mainHook].filter(Boolean).length}/2
                </Badge>
              }
            >
              <div className="grid gap-5 lg:grid-cols-2">
                <ChoiceRow
                  label="主线爽点"
                  hint="读者为什么追更"
                  options={PLEASURE_TYPES}
                  value={dir.mainPleasure}
                  means={MEANS_PLEASURE}
                  onChange={(mainPleasure) => patch({ mainPleasure })}
                />
                <ChoiceRow
                  label="钩子偏好"
                  hint="你最擅长用哪种收尾"
                  options={HOOK_TYPES}
                  value={dir.mainHook}
                  means={MEANS_HOOK}
                  onChange={(mainHook) => patch({ mainHook })}
                />
              </div>
            </Section>
          </div>

          <div id="sec-formula" className="scroll-mt-24">
            <Section
              title="定位公式"
              desc="填两格，第三格自动拼。这一句是你以后跟编辑、跟读者解释这本书时唯一要说的话。"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="像什么" hint="可对标的具体作品或类型">
                  <Input
                    value={dir.likeWhat}
                    placeholder="像《我在规则怪谈里当物业》这种规则流日常"
                    onChange={(e) => patch({ likeWhat: e.target.value })}
                  />
                </Field>
                <Field label="哪里不一样" hint="必须是读者在乎的差别">
                  <Input
                    value={dir.different}
                    placeholder="但主角靠业主满意度 KPI 存活，不是靠打怪"
                    onChange={(e) => patch({ different: e.target.value })}
                  />
                </Field>
              </div>

              <AiCandidates
                label="出几个「哪里不一样」"
                task="这本书要跟同类拉开差别。给出「哪里不一样」的候选，每一条都是一个具体变量（换个视角、换个代价、换个爽点来源等），不要形容词。"
                count={4}
                context={() =>
                  [
                    `书名：${project.title}`,
                    `题材：${project.genreGroup} / ${project.subGenres.join('、')}`,
                    `标签：${project.tags.join('、')}`,
                    `频道：${project.channel}`,
                    `卖点：${project.pitch || '（未填）'}`,
                    `像什么：${dir.likeWhat || '（未填）'}`,
                    dir.different ? `现在的答案：${dir.different}（可以更好）` : '',
                  ]
                    .filter(Boolean)
                    .join('\n')
                }
                onAdopt={(text) => patch({ different: text })}
              />

              <div className="mt-4 rounded-lg border border-line bg-paper/60 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-xs text-ink-soft">一句话定位{dir.oneLine.trim() ? '（手写）' : '（自动拼接）'}</div>
                  <div className={`text-xs ${oneLine && lineLen >= 12 && lineLen <= 70 ? 'text-brand' : 'text-ink-soft/85'}`}>
                    {oneLine ? `${lineLen} 字 · ` : ''}
                    {lineHint}
                  </div>
                </div>
                <div className="mt-1 font-serif text-sm leading-relaxed">
                  {oneLine || <span className="text-ink-soft/85">还没填够两格。</span>}
                </div>
              </div>

              <div className="mt-3">
                <Field label="手动覆盖（可选）" hint="自动拼的那句不够好用就自己写一句，留空则用公式。">
                  <Input
                    value={dir.oneLine}
                    placeholder="一句话说完这本书：谁、在什么处境、靠什么、图什么"
                    onChange={(e) => patch({ oneLine: e.target.value })}
                  />
                </Field>
              </div>
            </Section>
          </div>

          <div id="sec-disc" className="scroll-mt-24">
            <Section
              title="写作纪律"
              desc="写「我不写什么」。方向是油门，纪律是刹车，只有油门的小说写到中期必崩。"
              actions={
                <Badge tone={ruleCount >= 3 ? 'brand' : 'muted'}>
                  已填 {ruleCount}/3
                </Badge>
              }
            >
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-center text-xs text-ink-soft/85">{i + 1}</span>
                    <Input
                      value={dir.discipline[i] ?? ''}
                      placeholder={
                        i === 0
                          ? '不写超过 300 字的设定说明文'
                          : i === 1
                            ? '不让主角连续两章被动挨打'
                            : '不为了让读者爽而让反派降智'
                      }
                      onChange={(e) => {
                        const next = [...dir.discipline]
                        next[i] = e.target.value
                        patch({ discipline: next })
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-ink-soft/85">常用：</span>
                {DISCIPLINE_TEMPLATES.map((t) => {
                  const used = dir.discipline.includes(t)
                  const full = ruleCount >= dir.discipline.length && !used
                  return (
                    <button
                      key={t}
                      onClick={() => fillRule(t)}
                      disabled={used || full}
                      title={used ? '已经写了这一条' : full ? '三条都填满了，先删一条再加' : '点一下填进第一个空位'}
                      className={`rounded-md border px-2 py-1 text-xs transition ${
                        used
                          ? 'border-brand/30 bg-brand/8 text-brand/70'
                          : full
                            ? 'cursor-not-allowed border-line text-ink-soft/85'
                            : 'border-line text-ink-soft hover:border-ink-soft/40 hover:text-ink'
                      }`}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4">
                <Field label="备注">
                  <Textarea rows={2} value={dir.note} onChange={(e) => patch({ note: e.target.value })} />
                </Field>
              </div>
            </Section>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 text-xs leading-relaxed text-ink-soft">
            <div className="mb-1.5 text-xs font-semibold text-ink">为什么方向要单独一页</div>
            <p>· 它约束后面的三件事：④ 设定该细到什么程度、⑤ 大纲分几卷、⑥ 细纲每章配什么爽点。</p>
            <p>· 它是唯一能被「事后验证」的东西：细纲里爽点分布和这里对不上，就是漂了。</p>
            <p>· 它不进正文，也不生成任何文字——这一页只记录你的判断。</p>
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Section title="本页" desc="点一下跳过去" className="[&_header]:pb-2">
            <div className="flex flex-wrap gap-1.5">
              {SECTIONS.map((s) => (
                <button
                  key={s.id}
                  onClick={() => jumpTo(s.id)}
                  className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-soft transition hover:border-ink-soft/40 hover:text-ink"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </Section>

          <Section
            title="方向体检"
            desc="十格：六个维度 + 定位一句 + 三条纪律"
            actions={<span className="text-xs text-ink-soft">{progress.done}/{progress.total}</span>}
          >
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <div className="mt-3 space-y-1">
              {gaps.map((g) => (
                <button
                  key={g.label}
                  onClick={() => jumpTo(g.id)}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs hover:bg-paper-deep"
                >
                  <span className={g.ok ? 'text-brand' : 'text-ink-soft/85'}>{g.ok ? '✓' : '○'}</span>
                  <span className={g.ok ? 'text-ink-soft' : 'text-ink'}>{g.label}</span>
                  {!g.ok && <span className="ml-auto text-xs text-ink-soft/85">去填 →</span>}
                </button>
              ))}
            </div>
            {openGaps.length > 0 && (
              <button
                onClick={() => jumpTo(openGaps[0].id)}
                className="mt-3 w-full rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-paper transition hover:opacity-90"
              >
                去填第一个缺口 · {openGaps[0].label}
              </button>
            )}
          </Section>

          <button
            onClick={() => document.querySelector<HTMLElement>('main')?.scrollTo({ top: 0, behavior: 'smooth' })}
            className="w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-soft transition hover:border-ink-soft/40 hover:text-ink"
          >
            回到顶部
          </button>
        </div>
      </div>

      <NextStepBar
        step="③ 方向"
        items={gaps.map((g) => ({ label: g.label, ok: g.ok }))}
        minRatio={0.6}
        to="/setting"
        nextLabel="④ 设定"
        note={
          reds.length > 0
            ? `方向齐了，但和已有内容还有 ${reds.length} 处红线 —— 先看上面的检查再去写设定。`
            : '视角、结构、基调、爽点、钩子、定位都定了。④ 的设定要按这个尺子来，别另起一套。'
        }
      />
    </div>
  )
}

export function DirectionPage() {
  return (
    <RequireProject>
      <DirectionInner />
    </RequireProject>
  )
}
