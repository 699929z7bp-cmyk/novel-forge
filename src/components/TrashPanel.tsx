/**
 * 细纲页回收站面板（P3-2 拆组件）。
 * 纯展示 + 格式化，恢复/彻底删除等写库动作由页面通过 props 注入，
 * 这样组件可单测、页面只保留业务编排。
 */
import type { TrashRow } from '../db/types'
import { Btn, Section } from './ui'
import { ConfirmButton } from './ConfirmButton'
import { countWords } from '../lib/rules'
import { TRASH_DAYS, daysLeft } from '../lib/trash'

export function TrashPanel({
  trash,
  readOnly,
  onRestore,
  onPurge,
}: {
  trash: TrashRow[]
  readOnly: boolean
  /** 返回恢复后的章号，供页面跳转；返回 null 表示没恢复成 */
  onRestore: (id: number) => Promise<number | null>
  onPurge: (id: number) => void
}) {
  return (
    <Section
      title="回收站"
      desc={`删章不会真删，正文整章存在这里，${TRASH_DAYS} 天内随时可恢复。恢复时原章号空着就回原位，否则排到最后。`}
      actions={<span className="text-small text-ink-soft">{trash.length ? `${trash.length} 章` : '空的'}</span>}
    >
      {trash.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-small text-ink-soft">
          回收站是空的。
        </div>
      ) : (
        <div className="space-y-2">
          {[...trash]
            .sort((a, b) => b.deletedAt - a.deletedAt)
            .map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-small">
                    <span className="text-ink-soft/85">原第 {t.index} 章</span>
                    <span className="ml-2 font-medium">{t.chapter.title || '未命名'}</span>
                  </div>
                  <div className="mt-0.5 text-small text-ink-soft">
                    {countWords(t.chapter.content).toLocaleString()} 字 · 删于{' '}
                    {new Date(t.deletedAt).toLocaleString('zh-CN', { hour12: false })} · 还剩{' '}
                    {daysLeft(t)} 天
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!readOnly && (
                    <>
                      <Btn variant="ghost" onClick={() => void onRestore(t.id!)}>
                        恢复到第 {t.index} 章
                      </Btn>
                      <ConfirmButton
                        onConfirm={() => onPurge(t.id!)}
                        confirmText="彻底删除"
                        title="彻底删除这一章（不可恢复）"
                        className="rounded-md px-1.5 py-0.5 text-small text-ink-soft/85 hover:text-danger-ink"
                      />
                    </>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}
    </Section>
  )
}
