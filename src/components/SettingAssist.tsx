import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { projectById } from '../db/queries'
import { Select } from './ui'
import { AiCandidates } from './AiCandidates'
import { WORLD_DIMENSIONS } from '../lib/options'
import { aiHealth } from '../lib/ai'
import { directionBrief } from '../lib/directionBrief'
import { useApp } from '../store/app'

/** AI 未开启时，这块只值一行：想用的人自己点进去，不想用的人不用每次滑过它。 */
function AiOff({ what }: { what: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border border-dashed border-line/70 px-3 py-2 text-xs leading-relaxed text-ink-soft/85">
      <span>{what}</span>
      <Link to="/ai" className="text-brand underline decoration-brand/30">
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
  const [dim, setDim] = useState<string>(WORLD_DIMENSIONS[0])
  const ai = useApp((s) => s.ai)

  if (!project || !dims) return null
  if (!aiHealth(ai).ok) return <AiOff what="想让 AI 先给某个维度出几条候选？" />

  const adopt = async (text: string) => {
    const t = now()
    const hole = dims.find((d) => d.dimension === dim && !d.content.trim())
    if (hole?.id != null) {
      await db.worldDims.update(hole.id, { content: text, updatedAt: t })
      return
    }
    await db.worldDims.add({
      projectId,
      dimension: dim,
      content: text,
      revealVolume: null,
      order: dims.length + 1,
      createdAt: t,
      updatedAt: t,
    })
  }

  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ink-soft">要给哪个维度出候选</span>
        <Select
          value={dim}
          onChange={(e) => setDim(e.target.value)}
          className="w-auto px-2 py-1 text-xs"
        >
          {WORLD_DIMENSIONS.map((d) => (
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
        context={() =>
          [
            `书名：${project.title}`,
            `题材：${project.genreGroup} / ${project.subGenres.join('、')}`,
            `频道：${project.channel}`,
            `卖点：${project.pitch || '（未填）'}`,
            dims.length
              ? `已有世界观：${dims
                  .slice(0, 8)
                  .map((d) => `${d.dimension}-${d.content ? d.content.slice(0, 24) : '空'}`)
                  .join('；')}`
              : '已有世界观：无',
            ...directionBrief(dir).aiLines,
          ].join('\n')
        }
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
  const [pick, setPick] = useState<number | null>(null)
  const ai = useApp((s) => s.ai)

  if (!project || !gfs) return null
  if (gfs.length === 0) return null
  if (!aiHealth(ai).ok) return <AiOff what="想让 AI 先给这个金手指出几条「代价」？" />

  const current = gfs.find((g) => g.id === pick) ?? gfs[0]

  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ink-soft">要给哪个金手指出「代价」</span>
        <Select
          value={String(current.id ?? '')}
          onChange={(e) => setPick(Number(e.target.value))}
          className="w-auto px-2 py-1 text-xs"
        >
          {gfs.map((g) => (
            <option key={g.id} value={String(g.id)}>
              {g.name || '（未命名）'}
            </option>
          ))}
        </Select>
        {current.cost.trim() && (
          <span className="text-xs text-ink-soft/85">已有代价：{current.cost.slice(0, 30)}…（采纳会覆盖）</span>
        )}
      </div>
      <AiCandidates
        label="出 3 条代价写法"
        task="给这个金手指的「代价」出候选。要求：代价必须是读者能看见的具体损耗（钱、时间、身份、记忆、人际关系），会随使用次数累积，不要「消耗精神力」这种看不见的写法。"
        count={3}
        context={() =>
          [
            `书名：${project.title}`,
            `卖点：${project.pitch || '（未填）'}`,
            `金手指：${current.name || '（未命名）'}`,
            `能力：${current.ability || '（未填）'}`,
            `边界：${current.boundary || '（未填）'}`,
            `现有代价：${current.cost || '（空）'}`,
            ...directionBrief(dir).aiLines,
          ].join('\n')
        }
        onAdopt={async (text) => {
          if (current.id == null) return
          await db.goldenFingers.update(current.id, { cost: text, updatedAt: now() })
        }}
        note="采纳直接写进「  代价」这一格，覆盖原内容。"
      />
    </div>
  )
}

