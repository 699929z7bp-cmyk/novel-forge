import { useState } from 'react'
import { Popover } from './Popover'

/**
 * 顶栏提醒铃：把「今天必须处理的几件事」收到一个地方。
 *
 * 只收当前这本书的信号——跨书的红灯已经在项目库摊开，再收进来只会变成第二个待办清单。
 * 已读状态存本机（nf:notif-read）：这是给人看的提示，不是工单系统，不需要账号同步。
 * key 里带上日子：今天缺口点过就点过了，明天再欠是明天的事。
 */
export interface NotifItem {
  key: string
  text: string
  hint?: string
  tone: 'danger' | 'warn'
  to: string
}

const READ_KEY = 'nf:notif-read'
const MAX_READ = 200

function readKeys(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(READ_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

export function NotificationBell({ items, go }: { items: NotifItem[]; go: (to: string) => void }) {
  const [read, setRead] = useState<string[]>(readKeys)
  const unread = items.filter((i) => !read.includes(i.key))
  const danger = unread.some((i) => i.tone === 'danger')

  const mark = (keys: string[]) => {
    const next = [...new Set([...read, ...keys])].slice(-MAX_READ)
    setRead(next)
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(next))
    } catch {
      // 存不下就算了：下次再提醒一遍，好过为了存储把功能弄挂
    }
  }

  return (
    <Popover
      align="right"
      offset="mt-3.5"
      label="提醒"
      panelRole="dialog"
      panelClassName="w-[318px] overflow-hidden p-1.5 max-[479px]:fixed! max-[479px]:left-2! max-[479px]:right-2! max-[479px]:top-[60px]! max-[479px]:mt-0 max-[479px]:w-auto max-[479px]:max-w-none"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={unread.length > 0 ? `${unread.length} 条待处理` : '没有待处理的事'}
          aria-label={unread.length > 0 ? `提醒：${unread.length} 条未读` : '提醒：没有未读'}
          className="tap relative inline-flex h-7 items-center justify-center rounded-md px-1.5 text-ink-soft/85 transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
        >
          <svg aria-hidden width="15" height="15" viewBox="0 0 20 20" fill="none" className="shrink-0">
            <path
              d="M10 2.7a4.55 4.55 0 0 0-4.55 4.55v3.1L4.2 13.1h11.6l-1.25-2.75v-3.1A4.55 4.55 0 0 0 10 2.7Z"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M8.3 15.1a1.85 1.85 0 0 0 3.4 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          {unread.length > 0 && (
            <span
              className={`absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-micro font-semibold leading-none ${
                danger ? 'bg-accent text-surface' : 'bg-brand text-surface'
              }`}
              aria-hidden
            >
              {unread.length > 9 ? '9+' : unread.length}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between px-2 pb-1 pt-1.5">
            <span className="text-small tracking-[0.12em] text-ink-soft/85">提醒</span>
            {unread.length > 0 ? (
              <button
                type="button"
                onClick={() => mark(items.map((i) => i.key))}
                className="rounded px-1 text-small text-ink-soft/85 transition-colors hover:text-ink"
              >
                全部已读
              </button>
            ) : (
              <span className="text-small text-ink-soft/60">都看过了</span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="px-2 pb-2 pt-1">
              <div className="text-h3 leading-snug text-ink">今天没有要处理的事</div>
              <div className="mt-1 text-small leading-relaxed text-ink-soft/85">
                伏笔逾期、批注待处理、今日缺口、同步冲突，都会出现在这里
              </div>
            </div>
          ) : (
            <div className="max-h-[340px] overflow-y-auto thin-scroll">
              {items.map((it) => {
                const isNew = !read.includes(it.key)
                return (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => {
                      mark([it.key])
                      close()
                      go(it.to)
                    }}
                    className="menu-item flex w-full items-start gap-2 px-2 py-1.5 text-left"
                  >
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        it.tone === 'danger' ? 'bg-accent' : isNew ? 'bg-brand' : 'bg-line'
                      }`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-h3 leading-snug ${isNew ? 'text-ink' : 'text-ink-soft'}`}>{it.text}</span>
                      {it.hint && <span className="mt-0.5 block truncate text-small leading-snug text-ink-soft/85">{it.hint}</span>}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </Popover>
  )
}
