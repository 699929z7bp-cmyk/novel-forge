import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ID, VolumeRow } from '../db/types'
import {
  BRIEF_LABEL,
  BRIEF_ORDER,
  BRIEF_TAB,
  chapterSettingBrief,
  type ChapterSettingBrief as Brief,
} from '../lib/chapterSettingBrief'

/**
 * 细纲弹层里的「本章设定清单」（U-2）。
 *
 * 只做三件事：列出这一章正文里已经提到的设定（按表分组，带引用次数）、
 * 把作者自己写下但本章没兑现的承诺点出来（金手指首次使用章 / 本卷解锁等级）、
 * 每条都能一点跳到设定页那一条 —— 设定改完回细纲，不用来回找。
 */
export function ChapterSettingBrief({
  projectId,
  chapterId,
  chapterIndex,
  volumes,
}: {
  projectId: ID
  chapterId: ID
  chapterIndex: number
  volumes: VolumeRow[]
}) {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    chapterSettingBrief(projectId, { id: chapterId, index: chapterIndex }, volumes)
      .then((r) => {
        if (alive) setBrief(r)
      })
      .catch(() => {
        // 读索引失败不该把细纲弹层搞白：给「算不出来」的实话，别给假空态
        if (alive) setBrief({ hits: [], total: 0, gaps: [], built: false, hasText: true })
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // volumes 只在卷边界变动时才有意义，按条数 + 首尾卷号比对，避免每次渲染都重算
  }, [projectId, chapterId, chapterIndex, volumes.length, volumes[0]?.index, volumes[volumes.length - 1]?.index])

  if (loading && !brief) {
    return (
      <div data-testid="nf-chapter-brief" className="mt-4 rounded-xl border border-line bg-paper-deep/40 p-3 text-small text-ink-soft">
        本章设定清单：正在对索引…
      </div>
    )
  }

  const b = brief
  const groups = BRIEF_ORDER.map((t) => ({ table: t, items: (b?.hits ?? []).filter((h) => h.table === t) })).filter(
    (g) => g.items.length > 0,
  )

  return (
    <div data-testid="nf-chapter-brief" className="mt-4 rounded-xl border border-line bg-paper-deep/40 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-small font-medium text-ink">本章设定清单</div>
        <div className="text-small text-ink-soft">
          {b?.hasText === false
            ? '本章还没有正文'
            : !b?.built
              ? '索引暂时读不出来'
              : b && b.total > 0
                ? `提到 ${b.hits.length} 条设定 · 共 ${b.total} 处`
                : '正文里没提到任何已登记的设定'}
        </div>
      </div>

      {b?.hasText === false && (
        <p className="mt-2 text-small leading-relaxed text-ink-soft">
          写完正文、回到这里再看，就能对上「这一章用到了哪些设定」。
        </p>
      )}

      {b?.hasText !== false && !b?.built && (
        <p className="mt-2 text-small leading-relaxed text-ink-soft">
          引用索引没建起来（可能是刚导入的书）。去「设定」页打开一次，索引会自动重建，回来就有。
        </p>
      )}

      {groups.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {groups.map((g) => (
            <div key={g.table} className="flex flex-wrap items-baseline gap-1.5">
              <span className="w-11 shrink-0 text-small text-ink-soft">{BRIEF_LABEL[g.table]}</span>
              {g.items.map((h) => (
                <Link
                  key={`${h.table}:${h.id}`}
                  to={`/setting?tab=${encodeURIComponent(BRIEF_TAB[h.table])}&id=${h.id}`}
                  data-testid="nf-chapter-brief-item"
                  data-brief-table={h.table}
                  title={`去设定页看「${h.name}」`}
                  className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-small text-ink hover:border-ink-soft/50"
                >
                  {h.name}
                  <span className="ml-1 text-ink-soft">×{h.count}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}

      {b && b.gaps.length > 0 && (
        <div data-testid="nf-chapter-brief-gaps" className="mt-3 space-y-1 border-t border-line pt-2">
          {b.gaps.map((g) => (
            <p key={g} className="text-small leading-relaxed text-warn">
              ⚠ {g}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
