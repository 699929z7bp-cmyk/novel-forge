import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { DIRECTION_ROUTE, directionBrief } from '../lib/directionBrief'

/**
 * 方向尺：设定 / 大纲 / 细纲 / 正文页顶部那条。
 * 方向页填的六个维度如果只在方向页存在，那它就是个填表页；
 * 这条尺子的作用是把「你定过的方向」摆到写正文的人眼前，并留一个改回去的入口。
 */
export function DirectionRuler({ projectId, note }: { projectId: number; note?: string }) {
  const dir = useLiveQuery(() => db.direction.get(projectId), [projectId])
  const brief = directionBrief(dir)
  if (!brief.filled) return null
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border border-line/70 bg-paper-deep/35 px-3 py-2 text-small">
      <span className="shrink-0 text-ink-soft/85">方向</span>
      <span className="min-w-0 flex-1 leading-relaxed text-ink/85">{brief.line}</span>
      {note && <span className="shrink-0 text-ink-soft/85">{note}</span>}
      <Link to={DIRECTION_ROUTE} className="shrink-0 text-brand/100 hover:underline">
        改方向
      </Link>
    </div>
  )
}
