/**
 * 取素材面板：一个来源下拉 + 一个搜索框 + 最多 8 条结果，每条一个「插入」。
 *
 * 两处入口共用（正文页随查栏、细纲弹窗），只由调用方决定「插到哪」：
 * 定位语义（光标 / 章末 / 字段末尾）留在页面里，面板只给一段能直接落字的文本块。
 *
 * 取数见 lib/useMaterials.ts。插入前认一次「提示词骨架」——
 * 库里一大类是给 AI 的骨架，插进正文/细纲都得先改写成叙事，所以插完提醒一句。
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Btn, Select } from './ui'
import { toast } from '../lib/toast'
import { LIB_TAG, catName } from '../lib/library'
import { kindLabel, materialBlock, previewOf } from '../lib/insertMaterial'
import { useMaterials, type MatHit, type MatSource } from '../lib/useMaterials'

export interface MatInsertInfo {
  title: string
  /** 提示词 = 插进去得改写成叙事；片段 = 能直接用 */
  kind: '提示词' | '片段'
  framework?: string
}

export function MaterialPicker({
  projectId,
  note,
  onInsert,
  testid = 'mat',
  mineOnly = false,
  libraryHref,
}: {
  projectId: number
  /** 面板顶部那句「插到哪」的提示，由调用方给 */
  note?: string
  /** 把素材正文块交给页面去落字；面板不碰正文 */
  onInsert: (block: string, info: MatInsertInfo) => void
  /** data-testid 前缀，正文页与细纲页各用一套，互不串断言 */
  testid?: string
  /** 正文页：只给本项目素材，内置库退成一条外链（批次 C） */
  mineOnly?: boolean
  /** mineOnly 时那条「去素材库找」的去处 */
  libraryHref?: string
}) {
  const [q, setQ] = useState('')
  const [src, setSrc] = useState<MatSource>(mineOnly ? 'mine' : 'lib')
  const [busy, setBusy] = useState('')
  const { index, err, mine, hits, libBody, loadIndex, total, libCount } = useMaterials(projectId, q, src)

  /* 面板展开才挂载，所以挂载就等于「作者要看素材」—— 这时候拉索引最合适。
     mineOnly 不拉：1.1MB 索引只服务内置库，正文页默认不付这笔钱 */
  useEffect(() => {
    if (!mineOnly) void loadIndex()
  }, [])

  const nChars = (s: string) => s.replace(/\n/g, '').length

  const fire = (content: string, info: Omit<MatInsertInfo, 'kind'>) => {
    const block = materialBlock(content)
    if (!block) {
      toast('这条素材没有正文，可能只设了框架', 'error')
      return false
    }
    const kind = kindLabel(content)
    onInsert(block, { ...info, kind })
    if (kind === '提示词') toast(`已插入 ${nChars(block)} 字 · 提示词骨架要改写成叙事`)
    else toast(`已插入 ${nChars(block)} 字`)
    return true
  }

  const insertLib = async (hit: Extract<MatHit, { kind: 'lib' }>) => {
    setBusy(hit.it.id)
    let body = ''
    try {
      body = await libBody(hit.it)
    } catch (e) {
      setBusy('')
      toast(`取这条失败：${String((e as Error)?.message ?? e).slice(0, 40)}`, 'error')
      return
    }
    setBusy('')
    fire(body, { title: hit.it.title, framework: hit.it.framework })
  }

  const insertMine = (hit: Extract<MatHit, { kind: 'mine' }>) => {
    fire(hit.row.content, { title: hit.row.title })
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {mineOnly ? (
          <>
            <span className="text-micro tabular-nums text-ink-soft/85" data-testid={testid + '-mine-count'}>
              本项目 {mine == null ? '…' : mine.length + ' 条'}
            </span>
            {libraryHref && (
              <Link to={libraryHref} className="text-micro text-brand hover:underline" title="素材库里还有内置库和全书素材">
                去素材库找 →
              </Link>
            )}
          </>
        ) : (
        <Select
          compact
          aria-label="素材来源"
          value={src}
          onChange={(e) => {
            const v = e.target.value === 'mine' ? 'mine' : 'lib'
            setSrc(v)
            if (v === 'lib') loadIndex()
          }}
        >
          <option value="lib">内置库 {total} 条</option>
          <option value="mine">本项目 {(mine ?? []).length} 条</option>
        </Select>
        )}
        {note && <span className="text-micro text-ink-soft/85">{note}</span>}
      </div>

      <input
        aria-label="搜素材"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => loadIndex()}
        placeholder={src === 'lib' ? '退婚 / 开篇 / 打脸…' : '标题或正文里的词'}
        className="w-full rounded-md border border-line bg-surface px-2 py-1 text-small outline-none placeholder:text-ink-soft/60 focus:border-brand/45"
      />

      {src === 'lib' && !index && !err && (
        <div className="rounded-md border border-dashed border-line px-2 py-2 text-center">
          <span className="text-micro text-ink-soft">正在取索引…</span>
        </div>
      )}
      {err && <p className="text-micro leading-relaxed text-warn-ink-soft">{err}</p>}

      {/* 结果列表两种来源共用：原来它被包在 `src === 'lib'` 里，
          导致切到「本项目」永远一条都不显示（只显示空态），2026-12-27 修 */}
      {src === 'lib' && index && (
        <p className="text-micro tabular-nums text-ink-soft/85" data-testid={`${testid}-lib-count`}>
          {libCount == null ? `全库 ${total} 条` : `${libCount} 条命中 · 全库 ${total} 条 · 104 万字`}
        </p>
      )}

      {hits.map((h) =>
        h.kind === 'lib' ? (
          <div key={h.it.id} className="rounded-md border border-line/70 bg-surface px-2 py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-small font-medium text-ink" title={h.it.title}>
                {h.it.title}
              </span>
              <Btn
                className="shrink-0 px-1.5 py-0.5 text-micro"
                disabled={busy === h.it.id}
                title="把这条素材的正文插进去"
                data-testid={`${testid}-insert`}
                onClick={() => void insertLib(h)}
              >
                {busy === h.it.id ? '插入中' : '插入'}
              </Btn>
            </div>
            <div className="mt-0.5 text-micro text-ink-soft/85">
              {index ? catName(index, h.it.key) : ''} · {h.it.len} 字{h.it.framework ? ` · ${h.it.framework}` : ''}
            </div>
            {h.it.desc && (
              <div className="mt-0.5 line-clamp-2 text-micro leading-[1.6] text-ink-soft/85">{h.it.desc}</div>
            )}
          </div>
        ) : (
          <div key={h.row.id} className="rounded-md border border-line/70 bg-surface px-2 py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-small font-medium text-ink" title={h.row.title}>
                {h.row.title}
              </span>
              <Btn
                className="shrink-0 px-1.5 py-0.5 text-micro"
                data-testid={`${testid}-insert`}
                onClick={() => insertMine(h)}
              >
                插入
              </Btn>
            </div>
            <div className="mt-0.5 text-micro text-ink-soft/85">
              {h.row.kind}
              {(h.row.tags ?? []).includes(LIB_TAG) ? ' · 来自内置库' : ''}
              {' · '}
              {kindLabel(h.row.content)}
            </div>
            <div className="mt-0.5 line-clamp-2 text-micro leading-[1.6] text-ink-soft/85">
              {previewOf(h.row.content, 60)}
            </div>
          </div>
        ),
      )}

      {src === 'lib' && index && libCount === 0 && (
        <p className="rounded-md border border-dashed border-line px-2 py-2 text-center text-micro text-ink-soft">
          没搜到。换个更短的词试试，两个字最容易命中。
        </p>
      )}
      {src === 'mine' && (
        <>
          {mine && mine.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-2 py-2 text-center text-micro leading-relaxed text-ink-soft">
              还没收过素材。去 <span className="text-brand">素材库</span> 收两条，这里就能直接插。
            </p>
          )}
          {mine && mine.length > 0 && hits.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-2 py-2 text-center text-micro text-ink-soft">
              本项目素材卡里没有这个词。
            </p>
          )}
        </>
      )}
    </div>
  )
}
