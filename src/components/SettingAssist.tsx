import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { projectById } from '../db/queries'
import { Select } from './ui'
import { AiCandidates } from './AiCandidates'
import { profileOf, worldDimsFor } from '../lib/genreProfile'
import { aiHealth } from '../lib/ai'
import { directionBrief } from '../lib/directionBrief'
import { conflictHints, goldenCostContext, worldContext, type SettingWorld } from '../lib/settingAiContext'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'

/** AI 未开启时，这块只值一行：想用的人自己点进去，不想用的人不用每次滑过它。 */
function AiOff({ what }: { what: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border border-dashed border-line/70 px-3 py-2 text-small leading-relaxed text-ink-soft/85">
      <span>{what}</span>
      <Link to="/settings?tab=ai" className="text-brand underline decoration-brand/25">
        AI 辅助未开启，去配置 →
      </Link>
    </div>
  )
}

/**   设定 · 世界观：给某个维度出内容候选，采纳后落成一行（或补进同维度的空行）。 */
export function WorldContentAi({ projectId }: { projectId: number }) {
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const dims = useLiveQuery(() => db.worldDims.where('projectId').equals(projectId).toArray(), [projectId])
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  const gfs = useLiveQuery(() => db.goldenFingers.where('projectId').equals(projectId).toArray(), [projectId])
  const factions = useLiveQuery(() => db.factions.where('projectId').equals(projectId).toArray(), [projectId])
  const terms = useLiveQuery(() => db.terms.where('projectId').equals(projectId).toArray(), [projectId])
  const cons = useLiveQuery(() => db.constraints.where('projectId').equals(projectId).toArray(), [projectId])
  const power = useLiveQuery(() => db.powerSystems.get(projectId), [projectId])
  const [dimPick, setDimPick] = useState<string>('')
  // 维度候选按题材收：本书没有的维度不该出现在下拉里（选了也建不出合法行）
  const dimOpts = worldDimsFor(profileOf(project))
  const dim = dimOpts.includes(dimPick) ? dimPick : dimOpts[0] ?? '地理'
  const ai = useApp((s) => s.ai)

  if (!project || !dims) return null
  if (!aiHealth(ai).ok) return <AiOff what="想让 AI 先给某个维度出几条候选？" />

  /** 给 AI 的「这本书已经长成什么样」：世界观 + 金手指 + 势力 + 名词 + 约束 + 力量体系 */
  const world = (): SettingWorld => ({
    project,
    direction: dir ?? null,
    dims,
    gfs: gfs ?? [],
    factions: factions ?? [],
    terms: terms ?? [],
    constraints: cons ?? [],
    power: power
      ? {
          tiers: (power.tiers ?? []).map((t) => (t.name ?? '').trim()).filter(Boolean),
          relation: power.relation,
          jumpRule: power.jumpRule,
        }
      : null,
  })

  const adopt = async (text: string) => {
    // 落库前先撞一遍已知设定：同名不同解释、踩禁区词、数字对不上
    const hints = conflictHints(text, world())
    if (hints.length) {
      toast(`这条可能撞车：${hints[0].with} —— ${hints[0].why}`, 'error')
    }
    const t = now()
    const same = dims.filter((d) => d.dimension === dim)
    const hole = same.find((d) => !d.content.trim())
    if (hole?.id != null) {
      await db.worldDims.update(hole.id, { content: text, updatedAt: t })
      return
    }
    // 一维只有一条：已经有内容就不要再建第二条，否则同一维度两份说法
    if (same.length) {
      toast(`「${dim}」这一维已经有内容了 —— 要换就在右栏直接改，不再建第二条`, 'error')
      return
    }
    await db.worldDims.add({
      projectId,
      dimension: dim,
      content: text,
      revealVolume: null,
      order: dims.reduce((m, d) => Math.max(m, (d as { order?: number }).order ?? 0), 0) + 1,
      createdAt: t,
      updatedAt: t,
    })
  }

  return (
    <div className="panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small font-medium text-ink-soft">要给哪个维度出候选</span>
        <Select
          value={dim}
          onChange={(e) => setDimPick(e.target.value)}
          className="w-auto px-2 py-1 text-small"
        >
          {dimOpts.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
      </div>
      <AiCandidates
        label={`给「${dim}」出 3 条内容`}
        task={`给世界观的「${dim}」这个维度出内容候选。要求：具体到一个能被写进正文的场景或规则，一句话讲清，不要形容词堆砌，不要「丰富」「完善」这类词。`}
        count={3}
        context={() => `${worldContext(world(), dim)}\n${directionBrief(dir).aiLines.join('\n')}`}
        onAdopt={adopt}
        note={
          dims.some((d) => d.dimension === dim && !d.content.trim())
            ? `「${dim}」有一行还空着，采纳会补进那一行。`
            : dims.some((d) => d.dimension === dim)
              ? `「${dim}」已经有内容，采纳会另起一行，合并或删除在下面表格里做。`
              : `采纳会落成一行「${dim}」，释放卷次留空。`
        }
      />
    </div>
  )
}

/**   设定 · 金手指：给选中的金手指出「代价」候选，采纳写进 cost 一格。 */
export function GoldenCostAi({ projectId }: { projectId: number }) {
  const project = useLiveQuery(() => projectById(projectId), [projectId])
  const gfs = useLiveQuery(() => db.goldenFingers.where('projectId').equals(projectId).toArray(), [projectId])
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  const dims = useLiveQuery(() => db.worldDims.where('projectId').equals(projectId).toArray(), [projectId])
  const factions = useLiveQuery(() => db.factions.where('projectId').equals(projectId).toArray(), [projectId])
  const terms = useLiveQuery(() => db.terms.where('projectId').equals(projectId).toArray(), [projectId])
  const cons = useLiveQuery(() => db.constraints.where('projectId').equals(projectId).toArray(), [projectId])
  const power = useLiveQuery(() => db.powerSystems.get(projectId), [projectId])
  const [pick, setPick] = useState<number | null>(null)
  const ai = useApp((s) => s.ai)

  if (!project || !gfs) return null
  if (gfs.length === 0) return null
  if (!aiHealth(ai).ok) return <AiOff what="想让 AI 先给这个金手指出几条「代价」？" />

  const current = gfs.find((g) => g.id === pick) ?? gfs[0]

  const world: SettingWorld = {
    project,
    direction: dir ?? null,
    dims: dims ?? [],
    gfs,
    factions: factions ?? [],
    terms: terms ?? [],
    constraints: cons ?? [],
    power: power
      ? {
          tiers: (power.tiers ?? []).map((t) => (t.name ?? '').trim()).filter(Boolean),
          relation: power.relation,
          jumpRule: power.jumpRule,
        }
      : null,
  }

  return (
    <div className="panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small font-medium text-ink-soft">要给哪个金手指出「代价」</span>
        <Select
          value={String(current.id ?? '')}
          onChange={(e) => setPick(Number(e.target.value))}
          className="w-auto px-2 py-1 text-small"
        >
          {gfs.map((g) => (
            <option key={g.id} value={String(g.id)}>
              {g.name || '（未命名）'}
            </option>
          ))}
        </Select>
        {current.cost.trim() && (
          <span className="text-small text-ink-soft/85">已有代价：{current.cost.slice(0, 30)}…（采纳会覆盖）</span>
        )}
      </div>
      <AiCandidates
        label="出 3 条代价写法"
        task="给这个金手指的「代价」出候选。要求：代价必须是读者能看见的具体损耗（钱、时间、身份、记忆、人际关系），会随使用次数累积，不要「消耗精神力」这种看不见的写法。"
        count={3}
        context={() => `${goldenCostContext(world, current)}\n${directionBrief(dir).aiLines.join('\n')}`}
        onAdopt={async (text) => {
          if (current.id == null) return
          const hints = conflictHints(text, world)
          if (hints.length) toast(`这条代价可能撞车：${hints[0].with} —— ${hints[0].why}`, 'error')
          await db.goldenFingers.update(current.id, { cost: text, updatedAt: now() })
        }}
        note="采纳直接写进「  代价」这一格，覆盖原内容。"
      />
    </div>
  )
}

