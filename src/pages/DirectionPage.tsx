import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chapterMetaOf, projectById } from '../db/queries'
import type { DirectionProfile } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, Btn, Field, PageHeader, PageSkeleton, Section, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { AiCandidates } from '../components/AiCandidates'
import { AiDirectionDraft } from '../components/AiDirectionDraft'
import { ConfirmButton } from '../components/ConfirmButton'
import { useDraft } from '../hooks/useDraft'
import { PILLAR_EXTRA_FIELDS } from '../lib/directionPillars'
import { useApp } from '../store/app'
import { aiHealth } from '../lib/ai'
import { toast } from '../lib/toast'
import { HOOK_TYPES, PLEASURE_TYPES, POVS, STRUCTURES, STYLES, TONES, verdictPastLabel, type ChoiceDef } from '../lib/options'
import { composeOneLineState, disciplineSlots, getDirectionStatus, manuscriptStyleOf } from '../lib/direction'
import { fillDirection } from '../lib/directionBrief'
import type { AiDirectionPlan } from '../lib/aiDirection'
import { applyDirectionTemplate, directionTemplatesFor, type DirectionTemplate } from '../lib/directionTemplates'
import { profileOf } from '../lib/genreProfile'
import { verifyChecks } from '../lib/verifyProgress'
import { APP_VERSION } from '../lib/appInfo'
import { downloadFile } from '../lib/export'
import { CRITICAL_FIELDS, describeEntry, directionImpact, lockDirection, saveDirection, unlockDirection } from '../lib/directionSave'
import { Dialog } from '../components/Dialog'
import { can } from '../lib/permission'
import { dsSourceZh } from '../lib/daosearch'
import { hotShort } from '../lib/marketSignal'
import { useRole } from '../lib/useRole'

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
  '不写没有具体目标的章',
  '不临时加体系，除非前文埋过',
  '章末不用「一切才刚刚开始」收尾',
]

function jumpTo(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  // 折叠段：跳过去的时候先展开，否则停在一条标题上找不到要改的格子
  const fold = el.querySelector('details')
  if (fold && !fold.open) fold.open = true
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** 可折叠的一段：标题常驻，右侧常显当前值，点开才给选项 */
function Fold({
  id,
  title,
  hint,
  state,
  testId,
  children,
}: {
  id?: string
  title: string
  hint?: string
  state?: string
  testId?: string
  children: ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <details
        data-testid={testId}
        className="group rounded-xl border border-line bg-surface shadow-[var(--shadow-card)]"
      >
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 text-small font-semibold text-ink">{title}</span>
          {hint && <span className="shrink-0 text-small text-ink-soft/85">{hint}</span>}
          <span className={`ml-auto min-w-0 truncate text-small ${state ? 'text-ink' : 'text-ink-soft/85'}`}>
            {state || '未选'}
          </span>
          <span className="shrink-0 text-micro text-ink-soft/85 transition-transform group-open:rotate-90">▸</span>
        </summary>
        <div className="border-t border-line/70 px-4 py-3">{children}</div>
      </details>
    </section>
  )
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
  disabled = false,
  onChange,
}: {
  label: string
  hint?: string
  options: readonly (ChoiceDef | string)[]
  value: string
  means?: Record<string, string>
  disabled?: boolean
  onChange: (v: string) => void
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-small font-medium">{label}</span>
        {hint && <span className="text-small text-ink-soft/85">{hint}</span>}
        <span className={`ml-auto text-small ${value ? 'text-brand' : 'text-ink-soft/85'}`}>
          {value ? (disabled ? '已锁' : '已选') : '未选'}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label={`${label}${hint ? `，${hint}` : ''}`}
        className="grid auto-rows-fr gap-1.5 grid-cols-2"
        onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
          if (disabled) return
          const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
          if (!keys.includes(e.key)) return
          const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
          if (!list.length) return
          const at = list.indexOf(document.activeElement as HTMLButtonElement)
          const from = at >= 0 ? at : list.findIndex((b) => b.getAttribute('aria-checked') === 'true')
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
          const next = list[(from + step + list.length) % list.length] ?? list[0]
          e.preventDefault()
          next.focus()
          const v = next.dataset.value ?? ''
          if (v && v !== value) onChange(v)
        }}
      >
        {options.map((o, idx) => {
          const v = typeof o === 'string' ? o : o.value
          const desc = typeof o === 'string' ? '' : o.desc
          const on = value === v
          const selectedIndex = options.findIndex((x) => (typeof x === 'string' ? x : x.value) === value)
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={selectedIndex >= 0 ? (on ? 0 : -1) : idx === 0 ? 0 : -1}
              data-value={v}
              disabled={disabled}
              aria-disabled={disabled || undefined}
              onClick={() => onChange(on ? '' : v)}
              title={disabled ? '方向已锁定，先解锁才能改' : desc}
              className={`min-h-7 flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/45 disabled:cursor-not-allowed disabled:opacity-60 ${
                on
                  ? 'border-brand bg-brand/8 text-brand ring-1 ring-brand/25'
                  : 'border-line bg-surface text-ink-soft hover:border-ink-soft/60 hover:text-ink'
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className={on ? 'font-medium' : ''}>{v}</span>
                {desc && <span className="mt-0.5 block text-small leading-snug text-ink-soft/85">{desc}</span>}
              </span>
              <span
                aria-hidden
                className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                  on ? 'border-brand bg-brand/8' : 'border-line bg-surface'
                }`}
              >
                {on && <span className="h-2 w-2 rounded-full bg-brand" />}
              </span>
            </button>
          )
        })}
      </div>
      {means && value && means[value] && (
        <p className="mt-2 border-l-2 border-brand/25 pl-2 text-small leading-relaxed text-ink-soft">
          选了它意味着：{means[value]}
        </p>
      )}
    </div>
  )
}

function DirectionInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  /** AI 没配置就不在页头摆一个点开只会劝你去配置的按钮 */
  const aiReady = aiHealth(useApp((s) => s.ai)).ok
  /**
   * 从对标页「与我的书对比」跳来时，带上书名 + id：
   * 有 id 就取整行（平台 / 字数 / 名次都摆出来），只有旧链接才退回书名。
   */
  const [searchParams] = useSearchParams()
  const compareId = Number(searchParams.get('compareId') ?? '')
  const compareRow = useLiveQuery(async () => {
    if (!Number.isFinite(compareId) || compareId <= 0) return undefined
    return db.benchmarks.get(compareId)
  }, [compareId])
  const compareTitle = (compareRow?.title ?? '').trim() || searchParams.get('compare')?.trim() || ''

  const project = useLiveQuery(() => projectById(projectId), [projectId])
  // 模板只给本书这一类的：写言情的作者不该在列表里看见「规则怪谈」
  const dirTpls = project ? directionTemplatesFor(profileOf(project)) : []
  // 只要 index / 爽点 / 钩子：不要把整本正文挂在 liveQuery 上（P1-12）
  const chapters = useLiveQuery(() => chapterMetaOf(projectId), [projectId])
  const characters = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const rawDirection = useLiveQuery(() => db.direction.get(projectId), [projectId])
  /**
   * 开书前还差什么（2027-01-02）。
   *
   * `verifyChecks` 早就写好了口径（信号 / 样本 / 开篇 / 读者 / 决定，再按决定追加备选或理由），
   * 但一直没有界面读它 —— 那等于「做完没有」这件事只存在于注释里。
   * 这里只显示**没过的那几项**，全过就整条不渲染：不再造一个「完成度 x/6」跟选题页的 9/11 打架。
   */
  const startMissing = useLiveQuery(async () => {
    const p = await projectById(projectId)
    if (!p || !p.verdict) return [] // 还没拍板，谈不上开书前核对
    const [signalCount, sampleCount, reader] = await Promise.all([
      db.signals.where('projectId').equals(projectId).count(),
      db.benchmarks.where('projectId').equals(projectId).count(),
      db.readers.get(projectId),
    ])
    const readerFilled = !!(
      reader &&
      (
        (reader.ageRange ?? '').trim() ||
        (reader.scene ?? '').trim() ||
        (reader.payHabit ?? '').trim() ||
        (reader.note ?? '').trim() ||
        (reader.pitfalls ?? []).length
      )
    )
    return verifyChecks({ project: p, signalCount, sampleCount, readerFilled })
      .filter((i) => !i.ok)
      .map((i) => i.label)
  }, [projectId])
  // 缺少字段的方向行（旧版本 / 导入的备份 / 半截写入）不该把整页打成错误边界：
  // 读的时候补空串，写回去仍然是真实值。
  const direction = useMemo(
    () => (rawDirection ? fillDirection(rawDirection) : rawDirection),
    [rawDirection],
  )

  const { draft: dir, patch: applyPatch, status: saveStatus, error: saveError, lastSavedAt, retry: retrySave } = useDraft<DirectionProfile>(direction, (p) =>
    saveDirection(projectId, p).then(() => undefined),
  )
  /** 角色也是写保护的一部分：编辑 / 运营 / 只读只能看方向，不能改选题。 */
  const role = useRole()
  const canEdit = can(role, 'edit')
  const locked = !!dir?.lockedAt || !canEdit
  const patch = (next: Partial<DirectionProfile>) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能查看方向；要改选题请切回作者`, 'error')
      return
    }
    applyPatch(next)
  }

  /** 把对标书名填进「像什么」：对照要落到一个确定的动作，否则这个 banner 只是口号 */
  const insertCompare = () => {
    if (!compareRow) return
    const name = `《${compareRow.title}》`
    if ((dir?.likeWhat ?? '').includes(name)) {
      toast('「像什么」里已经有这本了', 'ok')
      return
    }
    const base = (dir?.likeWhat ?? '').trim()
    patch({ likeWhat: (base ? `${base}，${name}` : name).slice(0, 120) })
    toast(`已把 ${name} 填进「像什么」`, 'ok')
  }

  const [copied, setCopied] = useState('')
  const [copyFallback, setCopyFallback] = useState('')
  /** 改关键项前的暂存：确认后才真正写库。必须在早退之前声明，否则 hooks 顺序会变 */
  const [pendingChange, setPendingChange] = useState<{ field: string; value: string; label: string; impact: Awaited<ReturnType<typeof directionImpact>> } | null>(null)
  const [loadError, setLoadError] = useState('')
  const [tplOpen, setTplOpen] = useState(false)
  const [tplOverwrite, setTplOverwrite] = useState(false)

  // 保存失败时，用户可能已经滚到页面底部；顶部的状态看不见，再补一条能直接重试的 toast。
  useEffect(() => {
    if (saveStatus === 'error') {
      toast('保存失败，改动还在', 'error', { label: '重试', run: retrySave })
    }
  }, [saveStatus, retrySave])


  useEffect(() => {
    db.direction
      .get(projectId)
      .then((d) => {
        if (!d) {
          db.direction
            .put({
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
            .catch(() => {
              setLoadError('方向记录创建失败')
              toast('方向记录创建失败，请刷新后重试', 'error')
            })
        }
      })
      .catch(() => {
        setLoadError('方向记录读取失败')
        toast('方向记录读取失败，请刷新后重试', 'error')
      })
  }, [projectId])

  /**
   * 方向状态只在这里算一次：分子分母、红线、黄线、样本提示全部同源。
   * 页头 / 右栏体检 / 底部条都不再各算一套，跨到总览、侧栏、项目卡时取的是同一个函数。
   */
  const status = useMemo(
    () => (dir && project && chapters && characters ? getDirectionStatus(dir, project, chapters, characters, manuscriptStyleOf(chapters)) : null),
    [dir, project, chapters, characters],
  )

  if (!project || !chapters || !characters || !dir) {
    if (loadError) {
      return (
        <div className="rounded-xl border border-danger-line bg-danger-bg px-5 py-4 text-sm text-danger-ink-strong">
          <div className="font-medium">{loadError}</div>
          <p className="mt-1 text-danger-ink-strong/80">方向记录没有读出来，先别继续填；刷新后再试一次。</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-7 mt-3 rounded-md border border-danger-line-strong px-3 py-1.5 text-small font-medium hover:bg-danger-bg-strong"
          >
            重新加载
          </button>
        </div>
      )
    }
    return <PageSkeleton main="h-64" rows={2} />
  }

  if (!status) return <PageSkeleton main="h-64" rows={2} />

  const oneLineState = composeOneLineState(dir)
  /**
   * 补充区的已填数：只报数，不打分、不进 NextStepBar。
   * 平台只有一个家——选题页写的 `Project.platform`；这里的老补充字段与它同源，只当快捷编辑口，
   * 不然同一件事两个地方各写一遍，改完对不上。
   */
  const projectPlatform = String(project?.platform ?? '').trim()
  const extraVals = {
    ...(dir.pillars ?? {}),
    ...(projectPlatform ? { 'aud.platform': projectPlatform } : {}),
  } as Record<string, string>
  const extraFilled = PILLAR_EXTRA_FIELDS.filter((f) => (extraVals[f.key] ?? '').trim()).length
  const oneLine = oneLineState.text
  const progress = status.completion
  const gaps = status.gaps.map((g) => ({ label: g.label, id: g.section, ok: g.ok }))
  const sortedIssues = status.issues
  const reds = status.blocking
  const yellows = status.warnings
  const infos = status.info
  const openGaps = gaps.filter((g) => !g.ok)
  const slots = disciplineSlots(dir)
  const ruleCount = dir.discipline.filter((x) => x.trim()).length
  const lineLen = oneLine.replace(/\s/g, '').length
  const lineOk = oneLineState.complete && lineLen <= 70
  const lineHint =
    oneLineState.reason === 'empty'
      ? '还没拼出来：上面两格至少填一格'
      : oneLineState.reason === 'like-only'
        ? '只写了一半：补上「哪里不一样」，这句才算说清'
        : oneLineState.reason === 'diff-only'
          ? '只写了一半：补上「像什么」，这句才算说清'
          : oneLineState.reason === 'too-short'
            ? '太短：至少 12 个字，说清处境和差别'
            : oneLineState.reason === 'auto-short'
              ? '两格都填了，但信息太少：各写具体一点'
              : lineLen > 70
                ? '太长：一句话 40–60 字最好念，砍掉修辞'
                : lineLen < 12
                  ? '已算完成，但偏短；40–60 字最好念'
                  : '长度合适，念一遍不喘就是对的'

  const summary = [
    { key: '视角', value: dir.pov, id: 'sec-pov' },
    { key: '结构', value: dir.structure, id: 'sec-pov' },
    { key: '基调', value: dir.tone, id: 'sec-tone' },
    { key: '文风', value: dir.style, id: 'sec-tone' },
    { key: '爽点', value: dir.mainPleasure, id: 'sec-pleasure' },
    { key: '钩子', value: dir.mainHook, id: 'sec-pleasure' },
  ]

  /* 认不出的旧值写「旧记录」，与项目库同一套（见 options.ts 的 verdictPastLabel） */
  const verdictLabel = verdictPastLabel(project?.verdict)

  const fillRule = (text: string) => {
    if (dir.lockedAt) return
    if (dir.discipline.includes(text)) return
    const idx = dir.discipline.findIndex((x) => !x.trim())
    if (idx < 0) return
    const next = [...dir.discipline]
    next[idx] = text
    patch({ discipline: next })
  }

  /** 锁 / 解锁：锁定是「别再改」，不是「不能再写」，所以文案只说方向 */
  const doLock = async () => {
    if (!canEdit) {
      toast('只有「作者」能锁定方向', 'error')
      return
    }
    await lockDirection(projectId)
    toast('方向已锁定：六维与纪律只读，解锁要再点一次确认', 'ok')
  }
  const doUnlock = async () => {
    if (!canEdit) {
      toast('只有「作者」能解锁方向', 'error')
      return
    }
    await unlockDirection(projectId)
    toast('已解锁：可以改方向了', 'ok')
  }

  /** 改关键项前先问：已经写了这么多东西，你确定要换「怎么写」吗 */

  const choose = async (field: string, value: string) => {
    if (dir.lockedAt) {
      toast('方向已锁定：先解锁才能改', 'error')
      return
    }
    if ((CRITICAL_FIELDS as readonly string[]).includes(field) && value && value !== (dir as unknown as Record<string, string>)[field]) {
      const impact = await directionImpact(projectId)
      if (impact.settings + impact.volumes + impact.chapters + impact.manuscript > 0) {
        setPendingChange({ field, value, label: { pov: '视角', structure: '结构', tone: '基调', style: '文风' }[field] ?? field, impact })
        return
      }
    }
    patch({ [field]: value } as Partial<DirectionProfile>)
  }

  /** 交付用的那一页：书名、频道、题材、字数、决策、六维、定位、纪律、版本，缺一不可。 */
  const sheet = () => {
    const d = new Date(project.updatedAt || now()).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    const dims = [
      ['叙事视角', dir.pov || '未定'],
      ['结构', dir.structure || '未定'],
      ['情绪基调', dir.tone || '未定'],
      ['文风', dir.style || '未定'],
      ['主线爽点', dir.mainPleasure || '未定'],
      ['章末钩子', dir.mainHook || '未定'],
    ]
    const disciplines = dir.discipline.filter((x) => x.trim())
    const words = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n % 10000 === 0 ? 0 : 1)} 万字` : `${n} 字`)
    return {
      title: `《${project.title}》创作方向`,
      channel: project.channel || '未定',
      genre: [project.genreGroup, ...(project.subGenres ?? [])].filter(Boolean).join(' · ') || '未定',
      tags: (project.tags ?? []).join(' / ') || '未设',
      scale: `目标 ${words(project.targetWords || 0)} · 单章 ${project.chapterWords || 0} 字`,
      decision: project.verdict
        ? `${verdictLabel} · 记录于 ${d}${project.verdictNote ? ` · 理由：${project.verdictNote}` : ''}`
        : '旧记录 · 未做市场决策',
      alternatives: (project.alternatives ?? []).filter(Boolean),
      dims,
      oneLine: oneLine || '未填',
      disciplines,
      note: dir.note || '',
      stamp: `墨稿 v${APP_VERSION} · 方向更新 ${new Date(dir.updatedAt || now()).toLocaleDateString('zh-CN')}`,
      date: d,
    }
  }

  /** 纯文本：粘贴到微信 / 飞书不掉格式，不依赖 Markdown 渲染。 */
  const shareText = () => {
    const s = sheet()
    return [
      s.title,
      `频道：${s.channel}`,
      `题材：${s.genre}`,
      `标签：${s.tags}`,
      `篇幅：${s.scale}`,
      `决策：${s.decision}`,
      s.alternatives.length ? `备选：${s.alternatives.join('；')}` : '',
      '',
      ...s.dims.map(([k, v]) => `${k}：${v}`),
      '',
      `一句话定位：${s.oneLine}`,
      s.disciplines.length ? `写作纪律：${s.disciplines.map((x, i) => `${i + 1}. ${x.trim()}`).join('；')}` : '',
      s.note ? `备注：${s.note}` : '',
      '',
      s.stamp,
    ]
      .filter((x, i, arr) => x || (arr[i - 1] !== '' && arr[i + 1] !== ''))
      .join('\n')
  }

  const markdown = () => {
    const s = sheet()
    return [
      `# ${s.title}`,
      '',
      `- 频道：${s.channel}`,
      `- 题材：${s.genre}`,
      `- 标签：${s.tags}`,
      `- 篇幅：${s.scale}`,
      `- 决策：${s.decision}`,
      s.alternatives.length ? `- 备选：${s.alternatives.join('；')}` : '',
      '',
      '| 维度 | 选择 |',
      '| --- | --- |',
      ...s.dims.map(([k, v]) => `| ${k} | ${v} |`),
      '',
      '## 一句话定位',
      '',
      s.oneLine,
      '',
      '## 写作纪律',
      '',
      ...(s.disciplines.length ? s.disciplines.map((x, i) => `${i + 1}. ${x.trim()}`) : ['（未设）']),
      s.note ? `\n## 备注\n\n${s.note}` : '',
      '',
      `_${s.stamp}_`,
      '',
    ]
      .filter((x, i, arr) => x !== '' || arr[i - 1] !== '')
      .join('\n')
  }

  const copyDirection = async () => {
    const lines = shareText()
    try {
      await navigator.clipboard.writeText(lines)
      setCopied('已复制')
      setCopyFallback('')
      toast('方向卡已复制，可直接粘给编辑', 'ok')
    } catch {
      if (fallbackCopy(lines)) {
        setCopied('已复制')
        setCopyFallback('')
        toast('方向卡已复制，可直接粘给编辑', 'ok')
      } else {
        setCopied('已备好，手动复制')
        setCopyFallback(lines)
        toast('浏览器没给剪贴板权限，文本已放好，请手动选中复制', 'error')
      }
    }
    window.setTimeout(() => setCopied(''), 2000)
  }

  const downloadMarkdown = () => {
    const safe = project.title.replace(/[\\/:*?"<>|]/g, '')
    downloadFile({
      name: `${safe}-创作方向.md`,
      mime: 'text/markdown;charset=utf-8',
      bytes: new TextEncoder().encode(markdown()),
    })
    toast('已导出 Markdown，可直接发给编辑', 'ok')
  }

  /** 打印 / PDF：独立窗口 + A4 样式，不依赖应用内布局，一页放下。 */
  const printDirection = () => {
    const s = sheet()
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
    const w = window.open('', '_blank', 'width=820,height=1100')
    if (!w) {
      toast('浏览器拦下了打印窗口，请允许后重试', 'error')
      return
    }
    const rows = s.dims.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')
    const wHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(s.title)}</title>
<style>
@page { size: A4; margin: 14mm; }
body { font: 12px/1.55 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; color:#1a1a1a; margin:0; }
h1 { font-size:20px; margin:0 0 6px; }
.meta { color:#555; margin-bottom:12px; }
table { width:100%; border-collapse:collapse; margin:8px 0 12px; }
th,td { border:1px solid #ddd; padding:5px 8px; text-align:left; vertical-align:top; }
th { width:88px; background:#f6f6f4; font-weight:600; }
h2 { font-size:13px; margin:12px 0 4px; padding-bottom:3px; border-bottom:1px solid #eee; }
.decision { background:#f6f6f4; border-left:3px solid #888; padding:7px 10px; margin:8px 0; }
ol { margin:4px 0 8px 18px; padding:0; }
.stamp { color:#888; font-size:10px; margin-top:14px; border-top:1px solid #eee; padding-top:6px; }
</style></head><body>
<h1>${esc(s.title)}</h1>
<div class="meta">${esc(s.channel)} · ${esc(s.genre)} · 标签 ${esc(s.tags)}<br>${esc(s.scale)}</div>
<div class="decision"><strong>决策：</strong>${esc(s.decision)}${s.alternatives.length ? `<br><strong>备选：</strong>${esc(s.alternatives.join('；'))}` : ''}</div>
<table>${rows}</table>
<h2>一句话定位</h2><div>${esc(s.oneLine)}</div>
<h2>写作纪律</h2>${s.disciplines.length ? `<ol>${s.disciplines.map((x) => `<li>${esc(x.trim())}</li>`).join('')}</ol>` : '<div>（未设）</div>'}
${s.note ? `<h2>备注</h2><div>${esc(s.note)}</div>` : ''}
<div class="stamp">${esc(s.stamp)}</div>
</body></html>`
    w.document.write(wHtml)
    w.document.close()
    w.focus()
    window.setTimeout(() => w.print(), 400)
  }

  /** 旧市场结论已降级为历史记录：清理它，不应该再影响分组或检查。 */
  const clearVerdict = async () => {
    const prev = {
      verdict: project.verdict ?? '',
      verdictNote: project.verdictNote ?? '',
      alternatives: project.alternatives ?? [],
    }
    try {
      await db.projects.update(projectId, {
        verdict: '',
        verdictNote: '',
        alternatives: [],
        updatedAt: now(),
      })
      toast('已清除旧决定，它不再影响项目分组与一致性检查', 'ok', {
        label: '撤销',
        run: () => {
          void db.projects.update(projectId, { ...prev, updatedAt: now() })
        },
      })
    } catch {
      toast('清除失败，旧记录还在；请重试', 'error')
    }
  }

  /** 清空本页的选择与文字；旧决策、版本历史、锁定都不动。 */
  const clearPage = () => {
    const prev = {
      pov: dir.pov,
      structure: dir.structure,
      tone: dir.tone,
      style: dir.style,
      mainPleasure: dir.mainPleasure,
      mainHook: dir.mainHook,
      likeWhat: dir.likeWhat,
      different: dir.different,
      oneLine: dir.oneLine,
      discipline: [...(dir.discipline ?? [])],
      note: dir.note,
    }
    patch({
      pov: '',
      structure: '',
      tone: '',
      style: '',
      mainPleasure: '',
      mainHook: '',
      likeWhat: '',
      different: '',
      oneLine: '',
      discipline: [],
      note: '',
    })
    toast('已清空本页；这是可撤销的', 'ok', { label: '撤销', run: () => patch(prev) })
  }

  const useTemplate = (tpl: DirectionTemplate) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能查看方向；要改选题请切回作者`, 'error')
      return
    }
    if (dir.lockedAt) {
      toast('方向已锁定：先解锁才能套模板', 'error')
      return
    }
    const { patch: next, filled } = applyDirectionTemplate(dir, tpl, tplOverwrite)
    if (!filled) {
      toast('这套模板想填的项都已有内容；要替换请勾「覆盖已填」', 'error')
      return
    }
    // 撤销只需要还原这次真正改过的键；没动的字段不碰，免得盖掉别人刚同步来的值
    const prev: Record<string, unknown> = {}
    for (const key of Object.keys(next)) {
      prev[key] = (dir as unknown as Record<string, unknown>)[key]
    }
    patch(next)
    setTplOpen(false)
    toast(`已套用「${tpl.name}」模板：补了 ${filled} 项`, 'ok', {
      label: '撤销',
      run: () => patch(prev as Partial<DirectionProfile>),
    })
  }

  /** AI 草稿同样走「先预览、再套用」；撤销只还原这次真正改过的键。 */
  const applyAiDraft = (next: Partial<DirectionProfile>, filled: number, plan: AiDirectionPlan) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能查看方向；要改选题请切回作者`, 'error')
      return
    }
    if (dir.lockedAt) {
      toast('方向已锁定：先解锁才能套用 AI 草稿', 'error')
      return
    }
    const prev: Record<string, unknown> = {}
    for (const key of Object.keys(next)) {
      prev[key] = (dir as unknown as Record<string, unknown>)[key]
    }
    patch(next)
    toast(`已套用 AI 草稿（${plan.pov} · ${plan.structure}）：补了 ${filled} 处`, 'ok', {
      label: '撤销',
      run: () => patch(prev as Partial<DirectionProfile>),
    })
  }

  return (
    <div className="space-y-4">
      {compareTitle && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-brand/25 bg-brand/8 px-4 py-2.5 text-small leading-relaxed text-ink-soft">
          <Badge tone="brand">对标对照</Badge>
          <span className="min-w-0">
            你正在对照《{compareTitle}》定方向。把它的题材、爽点、基调填进下面六维，再自查能不能写出差别——对标只是参照，不是答案。
          </span>
          {/* 有整行就把实情摆出来：只给一个书名，作者还得自己回去翻台账 */}
          {compareRow && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-ink-soft/90">
              {compareRow.author && <span>{compareRow.author}</span>}
              {compareRow.source && <span>{dsSourceZh(compareRow.source)}</span>}
              {compareRow.words > 0 && <span className="tabular-nums">{compareRow.words} 万字</span>}
              {compareRow.rank ? <span className="tabular-nums">榜上第 {compareRow.rank} 名</span> : null}
              {compareRow.hot && <span className="text-accent">{hotShort(compareRow.hot)}</span>}
              {compareRow.firstOrder > 0 && (
                <span className="tabular-nums" title="人工记录，非平台公开数据">首订 {compareRow.firstOrder}</span>
              )}
            </span>
          )}
          {compareRow && (
            <Btn size="xs" variant="outline" className="ml-auto" onClick={insertCompare} title="把书名写进下面「像什么」一栏">
              填进「像什么」
            </Btn>
          )}
        </div>
      )}
      <PageHeader
        back="/setup"
        step="②"
        title="创作方向"
        desc="定六维、写定位、立纪律，再查和细纲人物对不对得上。"
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {aiReady && (
              <AiDirectionDraft
                dir={dir}
                project={project}
                canEdit={canEdit}
                locked={locked}
                role={role}
                onApply={applyAiDraft}
              />
            )}
            <button
              type="button"
              onClick={() => setTplOpen(true)}
              disabled={locked}
              title={!canEdit ? `当前身份「${role}」不能改方向` : dir.lockedAt ? '方向已锁定：解锁后可套模板' : '按题材预填六维与纪律，只补空白，不覆盖已写内容'}
              className="min-h-7 rounded-lg border border-line bg-surface px-3 py-1.5 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 "
            >
              用题材模板
            </button>
            {dir.lockedAt && (
              <Badge tone="brand" dot>
                已锁定 · {new Date(dir.lockedAt).toLocaleDateString('zh-CN')}
              </Badge>
            )}
            {dir.lockedAt ? (
              <ConfirmButton
                onConfirm={doUnlock}
                title="解锁后可以改视角 / 结构等"
                confirmText="确认解锁"
                className="rounded-lg border border-line px-2.5 py-1.5 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink"
                confirmClassName="rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-small text-danger"
              >
                解锁
              </ConfirmButton>
            ) : (
              <button
                type="button"
                onClick={doLock}
                title="锁定后六维只读，防止写到一半换方向"
                className="min-h-7 rounded-lg border border-line bg-surface px-3 py-1.5 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink"
              >
                锁定方向
              </button>
            )}
            <div className="flex min-h-5 items-center gap-1.5 text-small" aria-live="polite">
              {saveStatus === 'saving' && <span className="text-ink-soft">保存中…</span>}
              {saveStatus === 'error' && (
                <span className="flex items-center gap-1.5 text-danger" title={saveError}>
                  保存失败，改动还在
                  <button
                    type="button"
                    onClick={retrySave}
                    className="min-h-7 rounded px-1 underline decoration-current/40 underline-offset-2 hover:bg-danger/10"
                  >
                    重试
                  </button>
                </span>
              )}
              {saveStatus === 'saved' && lastSavedAt && (
                <span className="text-ink-soft/85">
                  已保存 {new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div
                role="progressbar"
                aria-label="方向完成度"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.done}
                aria-valuetext={`${progress.done} / ${progress.total} 格已填`}
                className="h-1.5 w-20 overflow-hidden rounded-full bg-line"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${progress.done === progress.total && reds.length > 0 ? 'bg-danger' : 'bg-brand'}`}
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
              <span className="text-small text-ink-soft">
                {progress.done}/{progress.total}
              </span>
              {progress.done === progress.total && reds.length > 0 && (
                <span className="text-small font-medium text-danger">· {reds.length} 处红线</span>
              )}
            </div>
          </div>
        }
      />

      {!canEdit && (
        <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink" role="status">
          当前身份是「{role}」：方向只读，六维、定位、纪律都不能改。要给意见请去正文页写批注；要改选题，在「协作与权限」切回作者。
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-4">

          {/* 开书前还差什么：只列没过的项，全过就整条不出现（不是折叠） */}
          {!!startMissing?.length && (
            <div
              data-testid="start-missing"
              className="rounded-xl border border-line/80 bg-paper-deep/40 px-4 py-2.5 text-small leading-relaxed text-ink-soft"
            >
              <span className="font-semibold text-ink">开书前还差 {startMissing.length} 项：</span>
              {startMissing.join(' · ')}
              <span className="text-ink-soft/85">。补齐了这条会自己消失。</span>
            </div>
          )}

          {project?.verdict && (
            <details className="rounded-xl border border-line/80 bg-surface px-4 py-2.5 text-small leading-relaxed shadow-[var(--shadow-card)]">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                曾经的判断（只读）
                <Badge tone="muted">{verdictLabel}</Badge>
                <span className="ml-auto text-small font-normal text-ink-soft/85">展开</span>
              </summary>
              <div className="mt-2 space-y-1.5">
                <p className="text-ink-soft/85">这是旧记录，不影响分组和一致性检查；要清掉可以点下面的「清除旧决定」。</p>
                {(project.verdictNote ?? '').trim() && <p className="text-ink-soft">当时的理由：{project.verdictNote}</p>}
                {(project.alternatives ?? []).filter((x) => x && x.trim()).length > 0 && (
                  <div>
                    <div className="text-ink-soft/85">当时的备选：</div>
                    {(project.alternatives ?? [])
                      .filter((x) => x && x.trim())
                      .map((a, i) => (
                        <div key={i} className="text-ink-soft">· {a}</div>
                      ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
                  <span className="text-ink-soft/85">只作历史，不影响分组与检查。</span>
                  <ConfirmButton
                    onConfirm={clearVerdict}
                    title="清除这条旧决定"
                    confirmText="确认清除"
                    className="ml-auto text-small text-ink-soft underline decoration-dotted underline-offset-2 hover:text-danger"
                  >
                    清除旧决定
                  </ConfirmButton>
                </div>
              </div>
            </details>
          )}
          <div className="sticky top-2 z-10 rounded-xl border border-line/80 bg-surface px-4 py-2.5 text-small shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-small font-medium text-ink-soft/85">当前方向</span>
            {summary.map((s) => (
              <button
                key={s.key}
                onClick={() => jumpTo(s.id)}
                className={`min-h-7 inline-flex items-center ${s.value ? 'text-ink hover:text-brand' : 'text-ink-soft/85 underline decoration-dotted underline-offset-2 hover:text-ink'}`}
              >
                <span className="text-small text-ink-soft/85">{s.key}</span> {s.value || '未定'}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1.5">
              <button
                onClick={copyDirection}
                className="min-h-7 inline-flex min-w-[4.5rem] items-center justify-center rounded-lg border border-line px-2 py-1 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink "
              >
                <span role="status" aria-live="polite">{copied || '复制'}</span>
              </button>
              <button
                onClick={downloadMarkdown}
                className="min-h-7 rounded-lg border border-line px-2 py-1 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink "
              >
                Markdown
              </button>
              <button
                onClick={printDirection}
                className="min-h-7 rounded-lg border border-line px-2 py-1 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink "
              >
                打印 / PDF
              </button>
            </span>
            </div>
            <div
              data-testid="sticky-gaps"
              className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line/70 pt-1.5"
            >
              <span className={`font-medium ${openGaps.length ? 'text-ink' : 'text-brand'}`}>
                {openGaps.length ? `缺口 ${openGaps.length} 格` : '十格齐'}
              </span>
              <span className="text-ink-soft/85">
                {openGaps.length ? `下一格：${openGaps[0].label}` : progress.total + ' 格都填了'}
              </span>
              {reds.length > 0 && <Badge tone="danger">{reds.length} 处红线</Badge>}
              {reds.length === 0 && yellows.length > 0 && <Badge tone="warn">{yellows.length} 处注意</Badge>}
              {openGaps.length > 0 && (
                <button
                  onClick={() => jumpTo(openGaps[0].id)}
                  className="min-h-7 ml-auto rounded-lg bg-brand px-2.5 py-1 text-small font-medium text-paper transition hover:opacity-90"
                >
                  去填 · {openGaps[0].label} →
                </button>
              )}
            </div>
          </div>

          {copyFallback && (
            <textarea
              readOnly
              value={copyFallback}
              rows={6}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-xl border border-line bg-paper/60 p-2.5 font-sans text-small leading-relaxed whitespace-pre-wrap text-ink-soft"
            />
          )}



          <Section
            title="一致性检查"
            desc="机器能查的部分：方向和已经写下的东西对不上，或者几个选择之间互相打架。"
            actions={
              <span className="text-small text-ink-soft" role="status" aria-live="polite" aria-label="一致性检查结果">
                {reds.length} 红 · {yellows.length} 黄
                {infos.length > 0 ? ` · ${infos.length} 条样本提示` : ''}
              </span>
            }
          >
            {progress.done === 0 ? (
              <p className="text-small leading-relaxed text-ink-soft/85">方向还没开始填，填完后这里会自动对账。</p>
            ) : sortedIssues.length === 0 ? (
              <p className="text-small leading-relaxed text-ink-soft">
                已对账：方向和已写的细纲、人物、频道约束一致，没有发现矛盾。
              </p>
            ) : (
              <div className="space-y-2">
                {sortedIssues.map((i) => (
                  <div
                    key={i.key}
                    className={`rounded-lg border px-3 py-2 text-small leading-relaxed ${
                      i.level === 'red'
                        ? 'border-danger-line bg-danger-bg text-danger-ink-strong'
                        : i.level === 'yellow'
                          ? 'border-warn-line bg-warn-bg text-warn-ink'
                          : 'border-line bg-surface text-ink-soft'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={i.level === 'red' ? 'danger' : i.level === 'yellow' ? 'warn' : 'muted'}>
                        {i.level === 'red' ? '矛盾' : i.level === 'yellow' ? '注意' : '样本'}
                      </Badge>
                      <span className="font-medium text-ink">{i.title}</span>
                      {i.to && (
                        <a
                          href={i.to.startsWith('#') ? i.to : `#${i.to}`}
                          target="_blank"
                          rel="noreferrer noopener"
                          title="在新窗口打开去处理，本页不动"
                          aria-label={`${i.title}：在新窗口打开去处理，本页不动`}
                          className="ml-auto px-1 py-1 underline decoration-current/30 underline-offset-2"
                        >
                          {i.level === 'info' ? '去补样本 ↗' : '去处理 ↗'}
                        </a>
                      )}
                    </div>
                    <p className="mt-1 opacity-80">{i.detail}</p>
                    {i.evidence && <p className="mt-1 text-micro text-ink-soft/85">{i.evidence}</p>}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Fold
            id="sec-pov"
            title="视角与结构"
            hint="谁在讲、故事怎么铺"
            state={[dir.pov, dir.structure].filter(Boolean).join(' · ')}
            testId="fold-pov"
          >
            <p className="text-small leading-relaxed text-ink-soft/85">这两项定了就别中途换——换视角等于换一本书。</p>
            <div className="mt-3 grid grid-cols-2 gap-4">
                <ChoiceRow
                  label="叙事视角"
                  options={POVS}
                  value={dir.pov}
                  means={MEANS_POV}
                  disabled={locked}
                  onChange={(v) => void choose('pov', v)}
                />
                <ChoiceRow
                  label="结构"
                  options={STRUCTURES}
                  value={dir.structure}
                  means={MEANS_STRUCTURE}
                  disabled={locked}
                  onChange={(v) => void choose('structure', v)}
                />
              </div>
          </Fold>

          <Fold
            id="sec-tone"
            title="基调与文风"
            hint="读起来什么味道、句子长什么样"
            state={[dir.tone, dir.style].filter(Boolean).join(' · ')}
            testId="fold-tone"
          >
            <p className="text-small leading-relaxed text-ink-soft/85">基调影响读者情绪，文风影响阅读速度。</p>
            <div className="mt-3 grid grid-cols-2 gap-4">
                <ChoiceRow
                  label="情绪基调"
                  options={TONES}
                  value={dir.tone}
                  means={MEANS_TONE}
                  disabled={locked}
                  onChange={(v) => void choose('tone', v)}
                />
                <ChoiceRow
                  label="文风"
                  options={STYLES}
                  value={dir.style}
                  means={MEANS_STYLE}
                  disabled={locked}
                  onChange={(v) => void choose('style', v)}
                />
              </div>
          </Fold>

          <Fold
            id="sec-pleasure"
            title="爽点与钩子"
            hint="读者为什么追、章末靠什么留人"
            state={[dir.mainPleasure, dir.mainHook].filter(Boolean).join(' · ')}
            testId="fold-pleasure"
          >
            <p className="text-small leading-relaxed text-ink-soft/85">这两项会在 ⑤ 细纲里逐章对账。</p>
            <div className="mt-3 grid grid-cols-2 gap-4">
                <ChoiceRow
                  label="主线爽点"
                  hint="读者为什么追更"
                  options={PLEASURE_TYPES}
                  value={dir.mainPleasure}
                  means={MEANS_PLEASURE}
                  disabled={locked}
                  onChange={(v) => void choose('mainPleasure', v)}
                />
                <ChoiceRow
                  label="钩子偏好"
                  hint="你最擅长用哪种收尾"
                  options={HOOK_TYPES}
                  value={dir.mainHook}
                  means={MEANS_HOOK}
                  disabled={locked}
                  onChange={(v) => void choose('mainHook', v)}
                />
              </div>
          </Fold>

          <Fold
            id="sec-formula"
            title="定位公式"
            hint="填两格，第三格自动拼"
            state={oneLine || (dir.likeWhat || dir.different ? '还差一格' : '')}
            testId="fold-formula"
          >
            <p className="text-small leading-relaxed text-ink-soft/85">
              这一句是你以后跟编辑、跟读者解释这本书时唯一要说的话。
            </p>
            <div className="mt-3 grid gap-4 grid-cols-2">
                <Field label="像什么" hint={`可对标的具体作品或类型 · ${dir.likeWhat.length} 字`}>
                  <Textarea
                    value={dir.likeWhat}
                    grow
                    rows={2}
                    maxLength={120}
                    disabled={locked}
                    placeholder="《我在规则怪谈里当物业》这种规则流日常"
                    onChange={(e) => patch({ likeWhat: e.target.value })}
                  />
                </Field>
                <Field label="哪里不一样" hint={`必须是读者在乎的差别 · ${dir.different.length} 字`}>
                  <Textarea
                    value={dir.different}
                    grow
                    rows={2}
                    maxLength={120}
                    disabled={locked}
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
                    `已选方向：${[dir.pov, dir.structure, dir.tone, dir.style].filter(Boolean).join(' · ') || '（未选）'}`,
                    dir.different ? `现在的答案：${dir.different}（可以更好）` : '',
                  ]
                    .filter(Boolean)
                    .join('\n')
                }
                onAdopt={(text) => patch({ different: text })}
              />

              <div className="mt-4 rounded-lg border border-line bg-paper/60 p-4">
                <div className="space-y-1">
                  <div className="text-small text-ink-soft">一句话定位{dir.oneLine.trim() ? '（手写）' : '（自动拼接）'}</div>
                  <div className={`text-small leading-relaxed ${lineOk ? 'text-brand' : 'text-ink-soft/85'}`}>
                    {oneLineState.complete ? '✓ 已完成 · ' : ''}
                    {oneLine ? `${lineLen} 字 · ` : ''}
                    {lineHint}
                  </div>
                </div>
                <div className="mt-2 whitespace-pre-wrap break-words font-serif text-sm leading-relaxed">
                  {oneLine || <span className="text-ink-soft/85">还没填够两格。</span>}
                </div>
              </div>

              <div className="mt-3">
                <Field label="手动覆盖（可选）" hint="自动拼的那句不够好用就自己写一句，留空则用公式；至少 12 个字才算完成。">
                  <Textarea
                    value={dir.oneLine}
                    rows={3}
                    maxLength={200}
                    disabled={locked}
                    placeholder="一句话说完这本书：谁、在什么处境、靠什么、图什么"
                    onChange={(e) => patch({ oneLine: e.target.value })}
                  />
                </Field>
              </div>
          </Fold>

          <div id="sec-disc" className="scroll-mt-24">
            <Section
              title="写作纪律"
              desc="写「我不写什么」。方向是油门，纪律是刹车；三条能覆盖节奏、人物、爽点三类，少于三条通常只治一个毛病。"
            >
              <div className="space-y-2">
                {Array.from({ length: slots }, (_, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <span className="mt-2.5 w-5 shrink-0 text-center text-small text-ink-soft/85">{i + 1}</span>
                    <Textarea
                      aria-label={`写作纪律第 ${i + 1} 条`}
                      value={dir.discipline[i] ?? ''}
                      grow
                      rows={1}
                      maxLength={160}
                      disabled={locked}
                      placeholder={
                        i === 0
                          ? '不写超过 300 字的设定说明文'
                          : i === 1
                            ? '不让主角连续两章被动挨打'
                            : i === 2
                              ? '不为了让读者爽而让反派降智'
                              : `第 ${i + 1} 条：旧记录里的纪律，可改可删`
                      }
                      onChange={(e) => {
                        const next = [...dir.discipline]
                        while (next.length < slots) next.push('')
                        next[i] = e.target.value
                        patch({ discipline: next })
                      }}
                    />
                  </div>
                ))}
              </div>
              {slots > 3 && (
                <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
                  这本书记着 {slots} 条纪律（旧的导入或同步留下的）。分母按实际条数算，{slots + 7} 格；清空几条就自动收回
                  3 格。
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-small text-ink-soft/85">常用：</span>
                {DISCIPLINE_TEMPLATES.map((t) => {
                  const used = dir.discipline.includes(t)
                  const full = ruleCount >= slots && !used
                  const title = used
                    ? '已经写了这一条'
                    : full
                      ? `纪律槽 ${slots} 个都填满了，先清一条再加`
                      : '点一下填进第一个空位'
                  return (
                    <button
                      key={t}
                      onClick={() => fillRule(t)}
                      disabled={used || full || locked}
                      title={title}
                      className={`min-h-7 rounded-md border px-2 py-1 text-small transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/45 ${
                        used
                          ? 'border-brand/25 bg-brand/8 text-brand/100'
                          : full
                            ? 'cursor-not-allowed border-line text-ink-soft/85'
                            : 'border-line text-ink-soft hover:border-ink-soft/60 hover:text-ink'
                      }`}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4">
                <Field label="备注" hint={`给三个月后的自己留话 · ${dir.note.length} 字`}>
                  <Textarea
                    rows={2}
                    value={dir.note}
                    disabled={locked}
                    placeholder="例如：这次想试双线，写到 20 章回来复盘：哪条线先掉读者。"
                    onChange={(e) => patch({ note: e.target.value })}
                  />
                </Field>
              </div>
            </Section>
          </div>

          <details
            data-testid="sec-extra"
            className="rounded-xl border border-line bg-surface px-4 py-3 text-small leading-relaxed text-ink-soft"
          >
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 text-small font-semibold text-ink [&::-webkit-details-marker]:hidden">
              补充（可选）
              <span className="font-normal text-ink-soft/85">受众、母题、平台这些写下来更好用，不写也不卡进度</span>
              <span className="ml-auto font-normal tabular-nums text-ink-soft/85">{extraFilled}/7</span>
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {PILLAR_EXTRA_FIELDS.map((f) =>
                f.long ? (
                  <Field key={f.key} label={f.label} className="col-span-2">
                    <textarea
                      rows={2}
                      value={extraVals[f.key] ?? ''}
                      disabled={locked}
                      aria-label={`补充 ${f.label}`}
                      placeholder={f.hint}
                      onChange={(e) => patch({ pillars: { ...extraVals, [f.key]: e.target.value } })}
                      className="w-full rounded-lg border border-line bg-paper/60 px-2.5 py-1.5 text-small leading-relaxed text-ink outline-none focus:border-brand disabled:opacity-60"
                    />
                  </Field>
                ) : (
                  <Field key={f.key} label={f.label}>
                    <input
                      value={extraVals[f.key] ?? ''}
                      disabled={locked}
                      aria-label={`补充 ${f.label}`}
                      placeholder={f.hint}
                      onChange={(e) => {
                        const v = e.target.value
                        if (f.key === 'aud.platform') {
                          void db.projects.update(projectId, { platform: v, updatedAt: Date.now() })
                        }
                        patch({ pillars: { ...extraVals, [f.key]: v } })
                      }}
                      className="h-8 w-full rounded-lg border border-line bg-paper/60 px-2.5 text-small text-ink outline-none focus:border-brand disabled:opacity-60"
                    />
                  </Field>
                ),
              )}
            </div>
            <p className="mt-2 text-micro leading-relaxed text-ink-soft/85">
              这几项不进任何百分比，也不挡你去③；写了，修订页的「定调落地」才有东西可对。
            </p>
          </details>

          <details className="rounded-xl border border-line bg-surface px-4 py-3 text-small leading-relaxed text-ink-soft">
            <summary className="cursor-pointer list-none text-small font-semibold text-ink [&::-webkit-details-marker]:hidden">
              方向版本 · v{dir.version ?? 1} · {(dir.history ?? []).length} 次改动
              <span className="ml-2 font-normal text-ink-soft/85">点开看谁在什么时候改了什么</span>
            </summary>
            {(dir.history ?? []).length === 0 ? (
              <p className="mt-2">还没有改动记录。以后每次改视角 / 结构 / 基调 / 文风 / 纪律，都会在这里留一条，最多 20 条。</p>
            ) : (
              <div className="mt-2 space-y-2">
                {[...(dir.history ?? [])].reverse().slice(0, 6).map((e, i) => (
                  <div key={`${e.at}-${i}`} className="border-l-2 border-line pl-2">
                    <div className="text-ink">
                      {new Date(e.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      <span className="text-ink-soft/85"> · {e.by} · {e.changed.join('、')}</span>
                    </div>
                    <ul className="mt-0.5 space-y-0.5">
                      {describeEntry(e).map((line) => (
                        <li key={line}>· {line}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="text-ink-soft/85">只留最近 20 条；旧记录不删书，只删记录。</p>
              </div>
            )}
          </details>
        </div>

      <NextStepBar
        step="② 方向"
        items={gaps.map((g) => ({ label: g.label, ok: g.ok }))}
        hard
        blocking={reds.length}
        hideCount
        to="/setting"
        nextLabel="③ 设定"
        note={
          reds.length > 0
            ? `十格都填了，但还有 ${reds.length} 处红线 —— 改完再去写设定，否则设定是照着矛盾的方向做的。`
            : yellows.length > 0
              ? `方向和已有内容有 ${yellows.length} 处要注意，不挡你去③；写设定时记得对照。`
              : '视角、结构、基调、爽点、钩子、定位都定了。③ 的设定要按这个尺子来，别另起一套。'
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        {!locked && (
          <ConfirmButton
            onConfirm={clearPage}
            title="清空本页的选择、定位、纪律和备注"
            confirmText="确认清空"
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-small text-ink-soft transition hover:border-danger/50 hover:text-danger "
          >
            清空本页
          </ConfirmButton>
        )}
        <button
          onClick={() => document.querySelector<HTMLElement>('main')?.scrollTo({ top: 0, behavior: 'smooth' })}
          className="min-h-7 ml-auto rounded-lg border border-line bg-surface px-3 py-1.5 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink "
        >
          回到顶部
        </button>
      </div>

      {tplOpen && (
        <Dialog onClose={() => setTplOpen(false)} label="题材模板">
          <div className="max-h-[86vh] w-[560px] max-w-full overflow-y-auto rounded-2xl border border-line bg-surface p-5 text-sm shadow-[var(--shadow-card)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-ink">从题材模板开始</div>
                <p className="mt-1 text-small leading-relaxed text-ink-soft">
                  模板只预填六维、定位和三条纪律，省掉第一轮空白；套用后仍可逐项改。默认只补空白，已写过的内容不动。
                </p>
              </div>
              <button
                onClick={() => setTplOpen(false)}
                className="min-h-7 shrink-0 rounded-lg border border-line px-2 py-1 text-small text-ink-soft"
                aria-label="关闭模板"
              >
                关闭
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {dirTpls.map((tpl) => (
                <div key={tpl.id} role="group" aria-label={`${tpl.name}模板`} className="rounded-xl border border-line bg-paper/50 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{tpl.name}</span>
                    <Badge tone="muted">{tpl.tag}</Badge>
                    <button
                      onClick={() => useTemplate(tpl)}
                      aria-label={`用「${tpl.name}」模板`}
                      className="min-h-7 ml-auto rounded-lg bg-brand px-3 py-1.5 text-small font-medium text-paper "
                    >
                      用这套
                    </button>
                  </div>
                  <p className="mt-1 text-small leading-relaxed text-ink-soft">{tpl.pitch}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-micro text-ink-soft">
                    {[tpl.values.pov, tpl.values.structure, tpl.values.tone, tpl.values.style, tpl.values.mainPleasure, tpl.values.mainHook].map((v) => (
                      <span key={v} className="rounded-full border border-line px-2 py-0.5">
                        {v}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 text-micro leading-relaxed text-ink-soft/85">纪律：{tpl.discipline.join('；')}</div>
                </div>
              ))}
            </div>

            <label className="mt-3 flex cursor-pointer items-center gap-2 text-small text-ink-soft">
              <input
                type="checkbox"
                checked={tplOverwrite}
                onChange={(e) => setTplOverwrite(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              覆盖已填的 8 项与纪律（默认只补空白）
            </label>
          </div>
        </Dialog>
      )}

      {pendingChange && (
        <Dialog onClose={() => setPendingChange(null)} label="改动影响面">
          <div className="w-[440px] max-w-full rounded-2xl border border-line bg-surface p-5 text-sm shadow-[var(--shadow-card)]">
            <div className="text-base font-semibold text-ink">
              把「{pendingChange.label}」改成「{pendingChange.value}」？
            </div>
            <p className="mt-2 text-small leading-relaxed text-ink-soft">
              这本书已经有：设定 {pendingChange.impact.settings} 条 · 大纲 {pendingChange.impact.volumes} 卷 · 细纲{' '}
              {pendingChange.impact.chapters} 章 · 正文 {pendingChange.impact.manuscript} 章。改完后这些内容可能和方向对不上，
              建议改完先跑一次一致性检查。
            </p>
            <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
              原值：{(dir as unknown as Record<string, string>)[pendingChange.field] || '未定'} → 新值：{pendingChange.value}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setPendingChange(null)}
                className="min-h-7 rounded-lg border border-line px-3 py-1.5 text-small text-ink-soft "
              >
                先不改
              </button>
              <button
                onClick={() => {
                  patch({ [pendingChange.field]: pendingChange.value } as Partial<DirectionProfile>)
                  setPendingChange(null)
                }}
                className="min-h-7 rounded-lg bg-brand px-3 py-1.5 text-small font-medium text-paper "
              >
                仍然要改
              </button>
            </div>
          </div>
        </Dialog>
      )}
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








