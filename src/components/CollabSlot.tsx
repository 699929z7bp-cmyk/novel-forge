import { collabSummary, type Collaborator } from '../lib/collab'

/**
 * 顶栏协作头像槽位（占位）。
 *
 * 当前为单人产品：传入空列表时不渲染。后续接入协作者 / 邀请成员后，
 * 头像堆叠、在线绿点、冲突红点都从这个组件出，避免在导航里散落状态。
 */
export function CollabSlot({
  collaborators,
  maxAvatars = 3,
}: {
  collaborators: Collaborator[]
  maxAvatars?: number
}) {
  const s = collabSummary(collaborators, maxAvatars)
  if (s.count === 0) return null
  const rest = s.count - s.shown.length

  return (
    <div
      className="flex items-center"
      aria-label={`${s.count} 位协作者${s.onlineCount ? `，${s.onlineCount} 位在线` : ''}`}
    >
      <div className="flex -space-x-1">
        {s.shown.map((c) => (
          <span
            key={c.id}
            className="relative grid h-5 w-5 place-items-center rounded-full border border-surface bg-line text-small font-semibold text-ink-soft"
            title={c.name}
          >
            {c.name.slice(0, 1).toUpperCase()}
            <span
              className={`absolute -bottom-0 -right-0 h-1.5 w-1.5 rounded-full border border-surface ${
                c.conflict ? 'bg-danger-dot' : c.online ? 'bg-brand' : 'bg-ink-soft/30'
              }`}
              aria-hidden
            />
          </span>
        ))}
      </div>
      {rest > 0 && <span className="ml-1 text-small text-ink-soft/85">+{rest}</span>}
    </div>
  )
}
