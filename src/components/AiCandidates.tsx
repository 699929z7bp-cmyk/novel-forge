import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Btn } from './ui'
import { useApp } from '../store/app'
import { aiCandidates, aiHealth, type AiError } from '../lib/ai'

interface CandidateItem {
  id: number
  text: string
}

/**
 * 候选区：AI 唯一被允许出现的地方。
 * 它只负责「出几条候选」和「把被采纳的那条交出去」，自己不写任何库。
 */
export function AiCandidates({
  label = 'AI 出几条候选',
  task,
  context,
  count = 5,
  onAdopt,
  note,
}: {
  label?: string
  task: string
  context: () => string
  count?: number
  onAdopt: (text: string) => void
  note?: string
}) {
  const ai = useApp((s) => s.ai)
  const health = aiHealth(ai)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  // 条目带稳定 id：采纳标记按 id 存，丢掉中间项后不会串位到别的候选上。
  const [items, setItems] = useState<CandidateItem[]>([])
  const [taken, setTaken] = useState<number[]>([])
  const nextId = useRef(0)

  const run = async () => {
    setLoading(true)
    setErr('')
    setTaken([])
    try {
      const texts = await aiCandidates(ai, task, context(), count)
      setItems(texts.map((text) => ({ id: ++nextId.current, text })))
    } catch (e) {
      setItems([])
      setErr((e as AiError).message || '请求失败')
    } finally {
      setLoading(false)
    }
  }

  // 没开 AI 的时候只留一行：原来是一个虚线大框套一个禁用按钮，白占一块高度，
  // 而且「出候选」这个动作根本按不动，说明不了任何事。
  if (!health.ok) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small leading-relaxed text-ink-soft/85">
        <span>{label} —— AI 辅助未开启，</span>
        <Link to="/settings?tab=ai" className="text-brand underline decoration-brand/25">
          去配置 →
        </Link>
      </div>
    )
  }

  return (
    <div className="mt-3 rounded-lg border border-dashed border-line bg-paper/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          variant="ghost"
          className="border border-line bg-surface px-2.5 py-1 text-small"
          disabled={loading}
          onClick={run}
        >
          {loading ? '生成中…' : items.length ? '再出一批' : label}
        </Btn>
        <span className="text-small text-ink-soft/85">
          {note ?? '只出候选，不会写进任何字段；你点「采纳」它才进这一格。'}
        </span>
        {items.length > 0 && <Badge tone="muted">{items.length - taken.length} 条待选</Badge>}
      </div>

      {err && (
        <div className="mt-2 rounded-md border border-danger-line bg-danger-bg px-2.5 py-1.5 text-small leading-relaxed text-danger-ink">
          {err}
        </div>
      )}

      {items.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {items.map((item, i) => {
            const used = taken.includes(item.id)
            return (
              <li
                key={item.id}
                className={`flex items-start gap-2 rounded-md border bg-surface px-2.5 py-1.5 ${
                  used ? 'border-brand/25 opacity-50' : 'border-line'
                }`}
              >
                <span className="mt-0.5 w-4 shrink-0 text-center text-small text-ink-soft/85">{i + 1}</span>
                <span className="min-w-0 flex-1 text-small leading-relaxed">{item.text}</span>
                <Btn
                  variant={used ? 'ghost' : 'primary'}
                  className="shrink-0 px-2 py-0.5 text-small"
                  disabled={used}
                  onClick={() => {
                    onAdopt(item.text)
                    setTaken((t) => [...t, item.id])
                  }}
                >
                  {used ? '已采纳' : '采纳'}
                </Btn>
                <Btn
                  variant="ghost"
                  className="shrink-0 px-1.5 py-0.5 text-small"
                  disabled={used}
                  onClick={() => setItems((list) => list.filter((x) => x.id !== item.id))}
                >
                  丢掉
                </Btn>
              </li>
            )
          })}
        </ul>
      )}

      {items.length > 0 && (
        <div className="mt-2 text-small leading-relaxed text-ink-soft/85">
          采纳后请自己改一版。AI 写出来的东西最大的问题是「像所有书」，改的过程就是把这句变成你的。
        </div>
      )}
    </div>
  )
}
