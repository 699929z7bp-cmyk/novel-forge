import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { BenchmarkRow, MemberRole } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { PageHeader, Section, EmptyHint, Badge, Chip, Btn } from '../components/ui'
import { CoverThumb, RankMedal, MovementBadge, diffRank } from '../components/rankBits'
import { ConfirmButton } from '../components/ConfirmButton'
import { DsImportPanel } from '../components/DsImportPanel'
import { BenchManualEntry } from '../components/BenchManualEntry'
import { readDsKey, dsBoardEntries } from '../lib/daosearch'
import { can, loadRole, ROLE_HINT } from '../lib/permission'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'

/**
 * 对标榜单页（原「验证」）：只做一件事——从 DaoSearch 拉公开热度榜，
 * 勾选导入作对标参考。热度榜不含首订 / 均订，本页不做市场结论判定。
 *
 * 已导入对标按名次从上到下排列；可「刷新名次」回查最新排名与升降。
 */
function RankingsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const benchmarks = useLiveQuery(
    () => db.benchmarks.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  // 对标书是按项目同步的共享调研数据：写操作（导入 / 删除 / 刷新）按角色裁决，
  // 只读 / 运营只能看。身份在别的窗口改了，这里跟着变，不用刷新。
  const [role, setRole] = useState<MemberRole>(() => loadRole())
  useEffect(() => {
    const sync = () => setRole(loadRole())
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  /** 对标书属选题 / 规划材料：作者、编辑可写，运营、只读只读 */
  const canEdit = can(role, 'plan')
  const [refreshing, setRefreshing] = useState(false)

  /** 已有书名（去空格小写），联网导入时去重 */
  const existingTitles = useMemo(
    () => new Set((benchmarks ?? []).map((b) => b.title.replace(/\s+/g, '').toLowerCase())),
    [benchmarks],
  )

  /** 按名次从上到下；无名次的排末尾，再按录入时间倒序 */
  const rows = useMemo(
    () =>
      [...(benchmarks ?? [])].sort((a, b) => {
        const ra = a.rank ?? Number.MAX_SAFE_INTEGER
        const rb = b.rank ?? Number.MAX_SAFE_INTEGER
        if (ra !== rb) return ra - rb
        return (b.createdAt ?? 0) - (a.createdAt ?? 0)
      }),
    [benchmarks],
  )

  const remove = async (b: BenchmarkRow) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能看调研数据，不能删除`, 'error')
      return
    }
    try {
      await db.benchmarks.delete(b.id!)
      toast(`已删除《${b.title || '未命名'}》`, 'ok')
    } catch {
      toast('删除失败，请重试', 'error')
    }
  }

  /** 清空全部对标：二次确认由 ConfirmButton 承担，这里只做权限 + 事务删除 */
  const clearAll = async () => {
    if (!canEdit || !rows.length) return
    try {
      await db.benchmarks.bulkDelete(rows.map((r) => r.id!))
      toast('已清空全部对标书', 'ok')
    } catch {
      toast('清空失败，请重试', 'error')
    }
  }

  /** 回查最新名次：按来源/榜单分组重拉，匹配 sourceBookId 更新 rank 与 movement */
  const refreshRanks = async () => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能看调研数据，不能刷新名次`, 'error')
      return
    }
    const key = readDsKey()
    const mine = (benchmarks ?? []).filter((b) => b.source && b.sourceBookId && b.board)
    if (!key) {
      toast('先在上方填入 DaoSearch Key 再刷新名次', 'error')
      return
    }
    if (!mine.length) {
      toast('这些书没有来源/书目信息，无法回查名次', 'error')
      return
    }
    setRefreshing(true)
    try {
      const groups = new Map<string, BenchmarkRow[]>()
      for (const b of mine) {
        const k = `${b.source}||${b.board}`
        const arr = groups.get(k)
        if (arr) arr.push(b)
        else groups.set(k, [b])
      }
      for (const groupRows of groups.values()) {
        const src = groupRows[0].source!
        const bd = groupRows[0].board!
        const list = await dsBoardEntries(src, bd, key)
        const pos = new Map(list.map((e) => [e.sourceBookId, e.position]))
        for (const b of groupRows) {
          const oldRank = b.rank
          const newRank = pos.get(b.sourceBookId!)
          const d = diffRank(oldRank, newRank)
          // 跌出榜单是「这份榜当前没有它」，不是「名次往下掉」。
          // 保留 rank 作为历史（下次它重新上榜还能算出升降），只用 out 状态标记并让展示层显示「已下榜」。
          const movement: BenchmarkRow['movement'] = d
            ? d.kind
            : oldRank && !newRank
              ? 'out'
              : b.movement || ''
          await db.benchmarks.update(b.id!, {
            rank: newRank ?? oldRank,
            movement,
            updatedAt: now(),
          })
        }
      }
      toast('名次已刷新', 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '刷新名次失败，请重试', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◇"
        title="市场调研 · 对标榜单"
        desc="可选调研，不占主线八步。从 DaoSearch 拉公开热度榜（月票 / 读者数 / 收藏），挑几本同类热门书对照题材与卖点。热度榜不含首订、均订。"
      />

      {!canEdit && (
        <div className="rounded-xl border border-warn-line bg-warn-bg/60 px-4 py-3 text-xs leading-relaxed text-warn-ink">
          <span className="font-semibold">只读模式：</span>
          {ROLE_HINT[role]} 对标书是项目共享的调研数据，当前身份只能看，不能导入、删除或刷新名次。切回作者 / 编辑即可操作。
        </div>
      )}

      <Section
        title="联网榜单"
        desc="选平台 → 取榜单 → 拉取条目，勾选后导入；已在库里的书自动跳过。"
      >
        <DsImportPanel projectId={projectId} existingTitles={existingTitles} canEdit={canEdit} />
      </Section>

      <Section
        title="手动录入"
        desc="联网拉不到时的退路：网页版被跨域拦截、旧桌面版、当日额度用尽，都可粘贴书单录入。"
      >
        <BenchManualEntry projectId={projectId} existingTitles={existingTitles} canEdit={canEdit} />
      </Section>

      <Section
        title="已导入对标"
        desc="来自热度榜的参考书目，按名次排列，只作人气对照，可随时移除。"
        actions={
          <div className="flex items-center gap-2">
            <Btn size="sm" onClick={() => void refreshRanks()} disabled={refreshing || !rows.length || !canEdit}>
              {refreshing ? '刷新中…' : '刷新名次'}
            </Btn>
            {rows.length > 0 && canEdit && (
              <ConfirmButton
                title={`清空全部对标书（共 ${rows.length} 本）`}
                onConfirm={() => void clearAll()}
                className="inline-flex h-8 items-center rounded-md border border-danger-line/60 px-2 text-xs text-danger-ink transition-colors hover:bg-danger-bg"
              >
                清空
              </ConfirmButton>
            )}
            <Badge tone="brand">{rows.length} 本</Badge>
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyHint>
            <div className="text-sm font-semibold text-ink">还没有对标书</div>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-ink-soft">
              用上方「联网榜单」从 DaoSearch 挑几本同题材的热门书勾选导入。热度榜只反映当下人气，不含首订、均订。
            </p>
          </EmptyHint>
        ) : (
          <div className="space-y-2">
            {rows.map((b) => {
              const done = b.status === '完结' || b.status === 'completed'
              return (
                <div
                  key={b.id}
                  className="flex items-center gap-3 rounded-lg border border-line/70 bg-paper/70 px-3 py-2.5"
                >
                  <CoverThumb cover={b.cover} title={b.title} size="lg" />
                  <RankMedal rank={b.movement === 'out' ? undefined : b.rank} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-sans text-[15px] font-semibold leading-snug text-ink">
                        {b.title || '未命名'}
                      </span>
                      <MovementBadge kind={b.movement} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-soft">
                      <span>{b.author || '佚名'}</span>
                      {b.words > 0 && <span className="tabular-nums">{b.words} 万字</span>}
                      {b.status ? (
                        <Badge tone={done ? 'brand' : 'muted'}>{done ? '完结' : '连载'}</Badge>
                      ) : (
                        <span className="text-ink-soft/60">—</span>
                      )}
                      {b.hot && <span className="text-accent">{b.hot}</span>}
                    </div>
                    {b.blurb && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-soft/80">{b.blurb}</p>
                    )}
                    {b.tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {b.tags.map((t) => (
                          <Chip key={t}>{t}</Chip>
                        ))}
                      </div>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <ConfirmButton
                        title={`删除《${b.title || '未命名'}》`}
                        onConfirm={() => void remove(b)}
                        className="inline-flex h-6 items-center rounded-md px-1.5 text-xs text-ink-soft/85 transition-colors hover:bg-danger-bg hover:text-danger-ink"
                      >
                        删除
                      </ConfirmButton>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Section>

      <div className="rounded-lg border border-line/70 bg-paper/60 px-4 py-3 text-xs leading-relaxed text-ink-soft">
        <span className="font-medium text-ink">怎么用：</span>
        挑几本同题材、同量级的热门书，对照题材、标签和简介看市场在追捧什么；热度不等于这本书能成，首订、均订不公开展示，需要自己到平台分类榜核对。
        联网榜单拉不到时，用上面的「手动录入」粘贴书单即可。
      </div>
    </div>
  )
}

export function VerifyPage() {
  return (
    <RequireProject>
      <RankingsInner />
    </RequireProject>
  )
}
