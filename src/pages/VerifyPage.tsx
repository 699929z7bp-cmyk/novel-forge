import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import {
  PageHeader,
  Section,
  EmptyHint,
  Badge,
  Chip,
  TableBox,
  THead,
  Th,
  Tr,
  Td,
} from '../components/ui'
import { ConfirmButton } from '../components/ConfirmButton'
import { DsImportPanel } from '../components/DsImportPanel'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'

/**
 * 对标榜单页（原「验证」）：只做一件事——从 DaoSearch 拉公开热度榜，
 * 勾选导入作对标参考。热度榜不含首订 / 均订，本页不做市场结论判定。
 */
function RankingsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const benchmarks = useLiveQuery(
    () => db.benchmarks.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  /** 已有书名（去空格小写），联网导入时去重 */
  const existingTitles = useMemo(
    () => new Set((benchmarks ?? []).map((b) => b.title.replace(/\s+/g, '').toLowerCase())),
    [benchmarks],
  )

  /** 新导入的排前面，录完立刻看得见 */
  const rows = useMemo(
    () => [...(benchmarks ?? [])].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    [benchmarks],
  )

  const remove = async (b: BenchmarkRow) => {
    try {
      await db.benchmarks.delete(b.id!)
      toast(`已删除《${b.title || '未命名'}》`, 'ok')
    } catch {
      toast('删除失败，请重试', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◇"
        title="市场调研 · 对标榜单"
        desc="可选调研，不占主线八步。从 DaoSearch 拉公开热度榜（月票 / 读者数 / 收藏），挑几本同类热门书对照题材与卖点。热度榜不含首订、均订。"
      />

      <Section
        title="联网榜单"
        desc="选平台 → 取榜单 → 拉取条目，勾选后导入；已在库里的书自动跳过。"
      >
        <DsImportPanel projectId={projectId} existingTitles={existingTitles} onImported={() => {}} />
      </Section>

      <Section
        title="已导入对标"
        desc="来自热度榜的参考书目，只作人气对照，可随时移除。"
        actions={<Badge tone="brand">{rows.length} 本</Badge>}
      >
        {rows.length === 0 ? (
          <EmptyHint>
            <div className="text-sm font-semibold text-ink">还没有对标书</div>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-ink-soft">
              用上方「联网榜单」从 DaoSearch 挑几本同题材的热门书勾选导入。热度榜只反映当下人气，不含首订、均订。
            </p>
          </EmptyHint>
        ) : (
          <TableBox minWidth={780}>
            <caption className="sr-only">已导入对标书目</caption>
            <THead>
              <tr>
                <Th>书名</Th>
                <Th>作者</Th>
                <Th className="text-right">万字</Th>
                <Th>状态</Th>
                <Th>标签</Th>
                <Th>简介</Th>
                <Th className="w-16 text-right" />
              </tr>
            </THead>
            <tbody>
              {rows.map((b) => {
                const done = b.status === '完结' || b.status === 'completed'
                return (
                  <Tr key={b.id}>
                    <Td className="font-medium text-ink">{b.title || '未命名'}</Td>
                    <Td className="text-ink-soft">{b.author || '—'}</Td>
                    <Td className="text-right tabular-nums">{b.words ? b.words : '—'}</Td>
                    <Td>
                      {b.status ? (
                        <Badge tone={done ? 'brand' : 'muted'}>{done ? '完结' : '连载'}</Badge>
                      ) : (
                        <span className="text-ink-soft/60">—</span>
                      )}
                    </Td>
                    <Td>
                      <div className="flex max-w-[180px] flex-wrap gap-1">
                        {b.tags.length ? (
                          b.tags.map((t) => (
                            <Chip key={t}>{t}</Chip>
                          ))
                        ) : (
                          <span className="text-ink-soft/60">—</span>
                        )}
                      </div>
                    </Td>
                    <Td className="max-w-[280px]">
                      <span className="line-clamp-2 text-ink-soft">{b.blurb || '—'}</span>
                    </Td>
                    <Td className="text-right">
                      <ConfirmButton
                        title={`删除《${b.title || '未命名'}》`}
                        onConfirm={() => void remove(b)}
                        className="inline-flex h-6 items-center rounded-md px-1.5 text-xs text-ink-soft/85 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        删除
                      </ConfirmButton>
                    </Td>
                  </Tr>
                )
              })}
            </tbody>
          </TableBox>
        )}
      </Section>

      <div className="rounded-lg border border-line/70 bg-paper/60 px-4 py-3 text-xs leading-relaxed text-ink-soft">
        <span className="font-medium text-ink">怎么用：</span>
        挑几本同题材、同量级的热门书，对照题材、标签和简介看市场在追捧什么；热度不等于这本书能成，首订、均订不公开展示，需要自己到平台分类榜核对。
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
