import { useEffect, useId, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { BIBLE_FORMAT_LABEL, type BibleBlock, type BibleItem, type BibleSection } from '../lib/export/bible'
import {
  addShareNote,
  deleteShareNote,
  downloadShareDoc,
  listShareNotes,
  loadShare,
  noteShareView,
  resolveShareNote,
  type ShareLoad,
} from '../lib/share'
import type { ShareNoteRow, ShareRow } from '../db/types'
import { Badge, Btn, EmptyHint, PageSkeleton } from '../components/ui'

/**
 * 只读设定集（D2 + D3）。
 *
 * 这一页刻意不复用工作台外壳：编辑/合作者打开链接时不该看到「同步」「设置」「项目库」，
 * 那些是他的书，不是他的事。没有侧栏、没有输入框能改到设定本身，
 * 唯一能写的是批注 —— 而且批注只存在这份快照上，改不到原稿。
 *
 * 页面自己读库（不依赖 Layout 里的当前项目），因为链接里只有 token。
 *
 * 版式：署名前置到页头、即时持久化；批注走一条常驻的提交条（先选条目、再写、再提交），
 * 避免每条各弹一个输入框导致「写了却忘点提交」。
 */

const T = (at: number): string => {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const REASON: Record<Exclude<ShareLoad, { ok: true }>['reason'], string> = {
  missing: '找不到这条链接：本机没有，云端也没有。请确认链接没抄错，或让作者重新发一条。',
  revoked: '这条链接已经被作者作废了。要最新的设定，请找他要一条新的。',
  'bad-version': '这条链接来自更新版本的《墨稿》，当前版本读不了。升级后再打开。',
  broken: '这条链接里的内容坏了（快照解析失败）。请让作者重新发一条。',
  offline: '本机没有这份快照，暂时也连不上云端。检查网络后再打开；若作者没登录同步账号，这条链接只在他本机有效。',
  unavailable: '云端还没开通分享功能，这条链接在当前服务器上读不到。请让作者改用导出的设定集文件，或等云端更新后再打开。',
}

/** 批注目标：定位到某一条目，提交时挂到它下面 */
type DraftTarget = { sectionId: string; itemTitle: string }

export function SharePage() {
  const { token = '' } = useParams()
  const [state, setState] = useState<ShareLoad | null>(null)
  const [notes, setNotes] = useState<ShareNoteRow[]>([])
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('nf:share-name') || ''
    } catch {
      return ''
    }
  })
  /** 统一提交条的状态：当前批注目标 + 草稿 */
  const [target, setTarget] = useState<DraftTarget | null>(null)
  const [draft, setDraft] = useState('')
  const draftInputId = useId()

  useEffect(() => {
    let on = true
    void (async () => {
      const res = await loadShare(token)
      if (!on) return
      setState(res)
      if (res.ok) {
        void noteShareView(token)
        if (res.fromCloud) {
          const { noteShareViewCloud } = await import('../lib/shareCloud')
          void noteShareViewCloud(token)
        }
        setNotes(await listShareNotes(token))
      }
    })()
    return () => {
      on = false
    }
  }, [token])

  /** 署名即时持久化：写批注前一定已经填好，作者看到的不是「读者说」 */
  const changeName = (v: string) => {
    setName(v)
    try {
      if (v.trim()) localStorage.setItem('nf:share-name', v.trim())
      else localStorage.removeItem('nf:share-name')
    } catch {
      /* 隐私模式存不了，不影响本次批注 */
    }
  }

  const notesByItem = useMemo(() => {
    const map = new Map<string, ShareNoteRow[]>()
    for (const n of notes) {
      const key = `${n.sectionId}|${n.itemTitle}`
      const arr = map.get(key) ?? []
      arr.push(n)
      map.set(key, arr)
    }
    return map
  }, [notes])

  const addNote = async (sectionId: string, itemTitle: string, text: string) => {
    const row = await addShareNote(token, { sectionId, itemTitle }, text, name)
    if (!row) return
    changeName(name.trim())
    setNotes((prev) => [...prev, row])
  }

  /** 提交条：署名缺失时先挡住，草稿清空，避免「写了却没提交」 */
  const submitDraft = () => {
    if (!target || !draft.trim()) return
    if (!name.trim()) return
    void addNote(target.sectionId, target.itemTitle, draft.trim())
    setDraft('')
    setTarget(null)
  }

  if (state == null) return <PageSkeleton />
  if (!state.ok)
    return (
      <main className="mx-auto w-full max-w-2xl px-6 py-16">
        <h1 className="text-lg font-semibold text-ink">打不开这条分享</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{REASON[state.reason]}</p>
        <p className="mt-6 text-small text-ink-soft/85">
          分享是只读的：他不会因为你打开过而少一个字，也不会因为你看错而改一个字。
        </p>
      </main>
    )

  const { doc, row } = state
  const open = notes.filter((n) => !n.resolved).length

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10 pb-40">
      <header className="border-b border-line pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warn">只读</Badge>
          <span className="text-small text-ink-soft/85">
            {row.by} 分享 · {T(row.createdAt)} · 共 {doc.sections.length} 节
            {open > 0 ? ` · ${open} 条批注待处理` : ''}
          </span>
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">{doc.project} · 设定集</h1>
        <p className="mt-1 text-small text-ink-soft/85">{doc.meta.join(' · ')}</p>

        {/* 署名前置：写批注前就被看到，并即时存住 */}
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-3.5 py-2.5">
          <label htmlFor="share-name" className="text-small font-medium text-ink-soft">
            我的署名
          </label>
          <input
            id="share-name"
            value={name}
            onChange={(e) => changeName(e.target.value)}
            placeholder="怎么称呼你（作者会看到）"
            className="min-w-[12rem] flex-1 rounded-md border border-line bg-paper px-2 py-1.5 text-small text-ink outline-none focus:border-brand"
          />
          <span className="text-small text-ink-soft/85">
            {name.trim() ? '已记下，换设备也会带上' : '写给作者前先填一下'}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Btn size="sm" variant="outline" onClick={() => downloadShareDoc(doc, 'md')}>
            下载 {BIBLE_FORMAT_LABEL.md}
          </Btn>
          <Btn size="sm" variant="ghost" onClick={() => downloadShareDoc(doc, 'html')}>
            下载 {BIBLE_FORMAT_LABEL.html}
          </Btn>
          <span className="text-small text-ink-soft/85">
            下载到本机，格式见按钮；这份设定集冻结在分享那一刻，作者之后改的原稿不会影响它。
          </span>
        </div>
      </header>

      {doc.counts.length > 0 && (
        <section className="mt-6 grid grid-cols-2 gap-x-6 gap-y-1.5 text-small text-ink-soft sm:grid-cols-3">
          {doc.counts.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between border-b border-line/60 pb-1">
              <span>{k}</span>
              <span className="tabular-nums text-ink">{v}</span>
            </div>
          ))}
        </section>
      )}

      <nav aria-label="目录" className="mt-6">
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-small">
          {doc.sections.map((s, i) => (
            <li key={s.id}>
              <a className="text-brand hover:underline" href={`#${s.id}`}>
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {doc.sections.map((s, i) => (
        <SectionBlock
          key={s.id}
          index={i}
          section={s}
          notesByItem={notesByItem}
          onStartNote={(itemTitle) => {
            setTarget({ sectionId: s.id, itemTitle })
            setDraft('')
          }}
          onResolve={(id, v) => {
            void resolveShareNote(id, v)
            setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, resolved: v } : n)))
          }}
          onDelete={(id) => {
            void deleteShareNote(id)
            setNotes((prev) => prev.filter((n) => n.id !== id))
          }}
        />
      ))}

      <footer className="mt-14 border-t border-line pt-4 text-small leading-relaxed text-ink-soft/85">
        <p>本设定集由《墨稿》导出 · {T(doc.generatedAt)}</p>
        <p className="mt-1">
          批注只挂在这份快照上：作者在设定页能看到未处理条数，处理完可以勾掉。它改不到原稿一个字。
        </p>
      </footer>

      {/* 统一提交条：常驻底部，选条目 → 写 → 提交，显式提示未提交草稿 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-end gap-2 px-6 py-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2 text-small">
              <span className="font-medium text-ink-soft">
                {target ? `批注：${target.itemTitle}` : '给某一条写批注'}
              </span>
              {draft.trim() && <span className="text-warn-ink">草稿未提交</span>}
            </div>
            <label className="sr-only" htmlFor={draftInputId}>
              批注内容
            </label>
            <textarea
              id={draftInputId}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              disabled={!target}
              className="w-full resize-none rounded-md border border-line bg-paper px-2.5 py-1.5 text-small text-ink outline-none focus:border-brand disabled:opacity-60"
              placeholder={target ? '例：师承关系跟第三章对不上' : '先点某一条右侧的「写批注」'}
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!name.trim() && <span className="text-small text-warn-ink">先填上方署名</span>}
            <Btn size="sm" variant="ghost" onClick={() => { setTarget(null); setDraft('') }} disabled={!target}>
              取消
            </Btn>
            <Btn size="sm" onClick={submitDraft} disabled={!target || !draft.trim() || !name.trim()}>
              提交批注
            </Btn>
          </div>
        </div>
      </div>
    </main>
  )
}

function SectionBlock({
  index,
  section,
  notesByItem,
  onStartNote,
  onResolve,
  onDelete,
}: {
  index: number
  section: BibleSection
  notesByItem: Map<string, ShareNoteRow[]>
  onStartNote: (itemTitle: string) => void
  onResolve: (id: number, v: boolean) => void
  onDelete: (id: number) => void
}) {
  return (
    <section id={section.id} className="mt-10 scroll-mt-4">
      <h2 className="border-b border-line pb-2 text-base font-semibold text-ink">
        {index + 1}. {section.title}
      </h2>
      {section.intro && <p className="mt-2 text-small leading-relaxed text-ink-soft">{section.intro}</p>}
      <div className="mt-4 space-y-2">
        {section.blocks.map((b, bi) => (
          <Block
            key={bi}
            block={b}
            sectionId={section.id}
            notesByItem={notesByItem}
            onStartNote={onStartNote}
            onResolve={onResolve}
            onDelete={onDelete}
          />
        ))}
      </div>
    </section>
  )
}

function Block({
  block,
  sectionId,
  notesByItem,
  onStartNote,
  onResolve,
  onDelete,
}: {
  block: BibleBlock
  sectionId: string
  notesByItem: Map<string, ShareNoteRow[]>
  onStartNote: (itemTitle: string) => void
  onResolve: (id: number, v: boolean) => void
  onDelete: (id: number) => void
}) {
  if (block.kind === 'p') return <p className="text-small text-ink-soft">{block.text}</p>
  if (block.kind === 'kv')
    return <Fields rows={block.rows} />
  if (block.kind === 'table')
    return (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr>
              {block.head.map((h) => (
                <th key={h} className="border border-line bg-paper-deep px-2 py-1.5 text-left font-medium text-ink">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="border border-line px-2 py-1.5 align-top text-ink-soft">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  return (
    <>
      {block.items.map((it) => (
        <Item
          key={it.title}
          item={it}
          notes={notesByItem.get(`${sectionId}|${it.title}`) ?? []}
          onStartNote={onStartNote}
          onResolve={onResolve}
          onDelete={onDelete}
        />
      ))}
    </>
  )
}

function Fields({ rows }: { rows: [string, string][] }) {
  if (!rows.length) return null
  return (
    <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 text-small">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft/85">{k}</dt>
          <dd className="whitespace-pre-wrap text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Item({
  item,
  notes,
  onStartNote,
  onResolve,
  onDelete,
}: {
  item: BibleItem
  notes: ShareNoteRow[]
  onStartNote: (itemTitle: string) => void
  onResolve: (id: number, v: boolean) => void
  onDelete: (id: number) => void
}) {
  const pending = notes.filter((n) => !n.resolved).length

  return (
    <article className="panel px-3.5 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-medium text-ink">{item.title}</h3>
        {item.meta && <span className="text-small text-ink-soft/85">{item.meta}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {notes.length > 0 && (
            <span className="text-small tabular-nums text-ink-soft/85">
              批注 {notes.length}
              {pending > 0 ? ` · ${pending} 未处理` : ''}
            </span>
          )}
          <Btn size="xs" variant="ghost" onClick={() => onStartNote(item.title)} aria-label={`写批注「${item.title}」`}>
            写批注
          </Btn>
        </span>
      </div>

      <div className="mt-2">
        <Fields rows={item.fields} />
      </div>

      {notes.length > 0 && (
        <ul className="mt-2.5 space-y-1.5 border-t border-line/70 pt-2">
          {notes.map((n) => (
            <li key={n.id} className="flex items-start gap-2 text-small">
              <span className={`mt-0.5 shrink-0 ${n.resolved ? 'text-ink-soft/60' : 'text-danger-ink'}`}>
                {n.resolved ? '✓' : '●'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-ink-soft/85">
                  {n.author} · {T(n.at)}
                </span>
                <span className={`ml-1.5 ${n.resolved ? 'text-ink-soft/70 line-through' : 'text-ink'}`}>{n.text}</span>
              </span>
              <button
                type="button"
                onClick={() => n.id != null && onResolve(n.id, !n.resolved)}
                className="shrink-0 text-ink-soft/80 hover:text-brand hover:underline"
              >
                {n.resolved ? '重开' : '勾掉'}
              </button>
              <button
                type="button"
                onClick={() => n.id != null && onDelete(n.id)}
                className="shrink-0 text-ink-soft/60 hover:text-danger-ink hover:underline"
              >
                删
              </button>
            </li>
          ))}
        </ul>
      )}
      {!item.fields.length && !notes.length && <EmptyHint>这一条只写了名字，还没有内容。</EmptyHint>}
    </article>
  )
}

/** 供作者端「分享」弹层复用：一条分享的摘要 */
export function shareSummary(row: ShareRow): string {
  return `${row.by} 分享 · ${T(row.createdAt)}${row.revokedAt ? ' · 已作废' : ''} · 打开 ${row.views ?? 0} 次`
}
