import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { ShareNoteRow } from '../db/types'
import { toast } from '../lib/toast'
import { BIBLE_FORMAT_LABEL, exportSettingBible, type BibleFormat } from '../lib/export'
import { copyShareLink, createShare, revokeShare, shareLink } from '../lib/share'
import { readSettings } from '../lib/sync'
import { Badge, Btn } from './ui'
import { Dialog } from './Dialog'
import { Popover } from './Popover'
import type { SettingExportApi } from './SettingWorkbench'

/**
 * 设定集导出（D1）+ 只读分享（D2）入口。
 *
 * 为什么放在设定页页头，而不是塞进正文页那个「导出」菜单：
 * 导正文和导设定是两个场景（投稿 / 交接），混在一个菜单里，投稿的人会点到设定集。
 *
 * 三种格式各自解决一个真实场景：
 *   md   —— 进 Obsidian / 思源继续写，或者丢给 AI 做一致性检查；
 *   docx —— 交给编辑、编剧、合作作者，他们会直接在上面批注；
 *   html —— 一个文件双击就开，发给不装任何软件的人看。
 *
 * 分享的边界写在弹层里：登录同步账号时快照会推上云端，编辑在别的设备也能打开；
 * 没登录则只在本机有效。批注始终只在本机（见阶段 D 23）。
 */
const DESC: Record<BibleFormat, string> = {
  md: '纯文本带层级，进笔记软件或喂给 AI 查一致性',
  docx: '给编辑、合作作者，可直接批注改稿',
  html: '单个网页文件，双击就看，不用装软件',
}

export function SettingBibleMenu({
  projectId,
  disabled,
  current,
}: {
  projectId: number | null
  disabled?: boolean
  /** D-08：当前这一栏能导出什么，由 SettingWorkbench 上报（没有工作台时可空着） */
  current?: SettingExportApi | null
}) {
  const [busy, setBusy] = useState<BibleFormat | null>(null)
  const [shareOpen, setShareOpen] = useState(false)

  const run = async (format: BibleFormat) => {
    if (projectId == null || busy) return
    setBusy(format)
    try {
      const { file, doc } = await exportSettingBible(projectId, format)
      const items = doc.sections.reduce(
        (n, s) => n + s.blocks.reduce((m, b) => m + (b.kind === 'items' ? b.items.length : 1), 0),
        0,
      )
      toast(`已导出 ${doc.sections.length} 节 / ${items} 条：${file.name}`, 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : '导出失败：再试一次', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <Popover
        align="right"
        panelRole="menu"
        label="导出"
        panelClassName="w-72 p-1.5"
        trigger={({ toggle, open }) => (
          <Btn
            size="sm"
            variant="outline"
            onClick={toggle}
            aria-expanded={open}
            disabled={disabled || projectId == null || busy != null}
          >
            {busy ? '导出中…' : '导出'}
          </Btn>
        )}
      >
        {(close) => (
          <div className="space-y-0.5">
            {/* D-08：导出只留这一个入口。上面是「当前这一栏」（跟着筛选和勾选走），
                下面是「整本设定集」—— 两者粒度不同，但作者只需要记住一件事：导出在这里。 */}
            {current && (
              <div className="space-y-0.5 pb-1">
                <p className="px-2 pb-0.5 text-small font-medium text-ink-soft/85">当前这一栏</p>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="nf-export-visible"
                  disabled={current.visibleCount === 0}
                  className="min-h-7 menu-item w-full px-2 py-1.5 text-left disabled:opacity-45"
                  onClick={() => {
                    close()
                    current.exportVisibleCsv()
                  }}
                >
                  <span className="block text-small font-medium text-ink">导出清单 · CSV</span>
                  <span className="block text-small text-ink-soft/85">
                    {current.visibleCount} 条，按当前筛选与卷次
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="nf-export-visible-md"
                  disabled={current.visibleCount === 0}
                  className="min-h-7 menu-item w-full px-2 py-1.5 text-left disabled:opacity-45"
                  onClick={() => {
                    close()
                    current.exportVisibleMd()
                  }}
                >
                  <span className="block text-small font-medium text-ink">导出清单 · Markdown</span>
                  <span className="block text-small text-ink-soft/85">
                    {current.visibleCount} 条，字段标题在前，空字段不占行
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="nf-export-picked-csv"
                  disabled={current.pickedCount === 0}
                  className="min-h-7 menu-item w-full px-2 py-1.5 text-left disabled:opacity-45"
                  onClick={() => {
                    close()
                    current.exportPickedCsv()
                  }}
                >
                  <span className="block text-small font-medium text-ink">选中的几条 · CSV</span>
                  <span className="block text-small text-ink-soft/85">
                    {current.pickedCount === 0 ? '还没勾选（勾选后这里会变）' : `${current.pickedCount} 条`}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="nf-export-picked-md"
                  disabled={current.pickedCount === 0}
                  className="min-h-7 menu-item w-full px-2 py-1.5 text-left disabled:opacity-45"
                  onClick={() => {
                    close()
                    current.exportPickedMd()
                  }}
                >
                  <span className="block text-small font-medium text-ink">选中的几条 · Markdown</span>
                  <span className="block text-small text-ink-soft/85">
                    {current.pickedCount === 0 ? '发给编辑或喂给 AI 查一致性' : `${current.pickedCount} 条，字段标题在前`}
                  </span>
                </button>
              </div>
            )}
            <p className="mt-1 border-t border-line px-2 pb-0.5 pt-1.5 text-small font-medium text-ink-soft/85">
              整本设定集
            </p>
            {(Object.keys(BIBLE_FORMAT_LABEL) as BibleFormat[]).map((f) => (
              <button
                key={f}
                type="button"
                role="menuitem"
                data-testid={`nf-export-bible-${f}`}
                className="min-h-7 menu-item w-full px-2 py-1.5 text-left"
                onClick={() => {
                  close()
                  void run(f)
                }}
              >
                <span className="block text-small font-medium text-ink">{BIBLE_FORMAT_LABEL[f]}</span>
                <span className="block text-small text-ink-soft/85">{DESC[f]}</span>
              </button>
            ))}
            <div className="border-t border-line pt-0.5">
              <button
                type="button"
                role="menuitem"
                className="min-h-7 menu-item w-full px-2 py-1.5 text-left"
                disabled={projectId == null}
                onClick={() => {
                  close()
                  setShareOpen(true)
                }}
              >
                <span className="block text-small font-medium text-ink">分享只读链接…</span>
                <span className="block text-small text-ink-soft/85">给编辑看的那份，冻结在发的这一刻</span>
              </button>
            </div>
            <p className="px-2 pb-0.5 pt-1.5 text-small text-ink-soft/85">
              只导设定，不含正文；空字段不会出现在文件里。
            </p>
          </div>
        )}
      </Popover>

      {shareOpen && projectId != null && <ShareDialog projectId={projectId} onClose={() => setShareOpen(false)} />}
    </>
  )
}

function ShareDialog({ projectId, onClose }: { projectId: number; onClose: () => void }) {
  const [creating, setCreating] = useState(false)
  /** 登录了才能把快照推上云端；没登录也能生成本机链接 */
  const signed = !!readSettings()
  const shares = useLiveQuery(
    () =>
      db.shares
        .where('projectId')
        .equals(projectId)
        .toArray()
        .then((r) => r.sort((a, b) => b.createdAt - a.createdAt)),
    [projectId],
    [],
  )
  const tokenKey = shares.map((s) => s.token).join(',')
  const notes: ShareNoteRow[] =
    useLiveQuery(async () => {
      if (!tokenKey) return [] as ShareNoteRow[]
      return await db.shareNotes
        .where('token')
        .anyOf(tokenKey.split(','))
        .toArray()
    }, [tokenKey]) ?? []

  const create = async () => {
    if (creating) return
    setCreating(true)
    try {
      const { row, cloud } = await createShare(projectId, '作者', true)
      const url = await copyShareLink(row.token)
      toast(
        cloud
          ? `已生成并复制链接：…${url.slice(-12)}（已上云，可发给别的设备）`
          : signed
            ? `已生成并复制链接：…${url.slice(-12)}（云端还没开通分享，暂只在本机可打开）`
            : `已生成并复制链接：…${url.slice(-12)}（未登录，仅本机可打开）`,
        'ok',
      )
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成失败：再试一次', 'error')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog
      label="分享只读设定集"
      panelClassName="w-full max-w-lg rounded-2xl border border-line bg-surface p-4"
      onClose={onClose}
    >
      <h2 className="text-sm font-semibold text-ink">分享只读设定集</h2>
      <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
        链接打开的是<strong className="font-medium text-ink">发出去那一刻的快照</strong>：作者之后改原稿，读者手里那份不会跟着变。要更新就再发一条。
      </p>
      <p className="mt-1.5 text-small leading-relaxed text-ink-soft/85">
        {signed
          ? '已登录同步账号：链接会存到云端，编辑在别的设备打开也能读到这份快照。批注仍只在本机。'
          : '未登录：链接只在本机有效。登录同步账号后再生成，链接才能发给别的设备的编辑。'}
      </p>

      <div className="mt-3">
        <Btn size="sm" onClick={() => void create()} disabled={creating}>
          {creating ? '生成中…' : '生成新链接并复制'}
        </Btn>
      </div>

      <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
        {shares.length === 0 && (
          <li className="text-small text-ink-soft/85">还没有分享过。生成第一条后，把链接发给编辑。</li>
        )}
        {shares.map((s) => {
          const mine = notes.filter((n) => n.token === s.token)
          const openCount = mine.filter((n) => !n.resolved).length
          return (
            <li key={s.token} className="rounded-lg border border-line px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2 text-small">
                <span className="font-mono text-ink-soft">#{s.token.slice(0, 6)}</span>
                <span className="text-ink-soft/85">
                  {new Date(s.createdAt).toLocaleString('zh-CN', { hour12: false })}
                </span>
                <span className="text-ink-soft/85">打开 {s.views ?? 0} 次</span>
                {openCount > 0 && <Badge tone="warn">{openCount} 条批注未处理</Badge>}
                {s.revokedAt && <Badge tone="warn">已作废</Badge>}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-small">
                <button
                  type="button"
                  className="min-h-7 text-brand hover:underline"
                  onClick={async () => {
                    await copyShareLink(s.token)
                    toast('链接已复制', 'ok')
                  }}
                >
                  复制链接
                </button>
                <a className="text-brand hover:underline" href={`#/s/${s.token}`} target="_blank" rel="noreferrer">
                  打开看看
                </a>
                <span className="truncate text-ink-soft/85" title={shareLink(s.token)}>
                  {shareLink(s.token).replace(/^https?:\/\//, '')}
                </span>
                {!s.revokedAt && (
                  <button
                    type="button"
                    className="min-h-7 ml-auto text-ink-soft hover:text-danger-ink hover:underline"
                    onClick={async () => {
                      await revokeShare(s.token)
                      toast('已作废：这条链接打不开了，批注还留着', 'ok')
                    }}
                  >
                    作废
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <div className="mt-3 flex justify-end">
        <Btn size="sm" variant="ghost" onClick={onClose}>
          关掉
        </Btn>
      </div>
    </Dialog>
  )
}
