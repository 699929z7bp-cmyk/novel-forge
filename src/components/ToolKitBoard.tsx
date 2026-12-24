/**
 * 工具台：443 个可填模板（从内置库里认出来的「带空骨架」）。
 *
 * 用法是三步：选模板 → 填空 → 生成一段完整提示词。
 * 生成结果可以复制走，也可以存进本项目素材卡 —— 存了之后正文页 / 细纲 / 大纲三处都能直接插。
 *
 * 为什么不做「点一下就 AI 写完整篇」：那需要 key、需要等、需要花钱，而且资深作者本来就有自己惯用的模型；
 * 这里只解决「把骨架拼好」这一件最烦的事 —— 5 个空逐个手改，比写正文还累。
 */
import { useEffect, useMemo, useState } from 'react'
import { db, now } from '../db/db'
import type { ID } from '../db/types'
import { Btn } from './ui'
import { toast } from '../lib/toast'
import { noteError } from '../lib/errorLog'
import { fillPrompt, holesOf, missingOf } from '../lib/toolKit'
import { loadTools, searchTools, toolBody, toolCats, type ToolIndex, type ToolItem } from '../lib/tools'

export function ToolKitBoard({ projectId, readOnly }: { projectId: ID; readOnly: boolean }) {
  const [idx, setIdx] = useState<ToolIndex | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  /** 列表一次只放这么多条：443 条摊开是一堵墙，且页面上不会出现被切一半的行 */
  const [more, setMore] = useState(10)
  const [sel, setSel] = useState<ToolItem | null>(null)
  const [body, setBody] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [out, setOut] = useState('')

  useEffect(() => {
    loadTools()
      .then((i) => setIdx(i))
      .catch((e) => setErr(`工具索引没取到：${String((e as Error)?.message ?? e).slice(0, 60)}`))
  }, [])

  const tools = idx?.tools ?? []
  const cats = useMemo(() => toolCats(tools), [tools])
  const hits = useMemo(() => {
    const base = cat ? tools.filter((t) => t.cat === cat) : tools
    return searchTools(base, q, Number.POSITIVE_INFINITY)
  }, [tools, cat, q])
  /** 实际渲染的条数：列表长了会成一堵墙，且页面上不该出现被切一半的行 */
  const shown = hits.slice(0, more)

  const holes = useMemo(() => holesOf(body), [body])
  const missing = useMemo(() => missingOf(body, values), [body, values])

  const pick = async (t: ToolItem) => {
    setSel(t)
    setValues({})
    setOut('')
    setBody('')
    try {
      setBody(await toolBody(t))
    } catch (e) {
      toast(`这条正文没取到：${String((e as Error)?.message ?? e).slice(0, 40)}`, 'error')
    }
  }

  const gen = () => {
    const text = fillPrompt(body, values)
    setOut(text)
    if (missing.length) toast(`还有 ${missing.length} 个空没填，生成结果里保留着原占位`)
    else toast('生成好了，可以复制或存进素材卡')
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(out)
      toast('已复制到剪贴板')
    } catch {
      toast('复制失败：浏览器不让写剪贴板，手动选一下', 'error')
    }
  }

  const save = async () => {
    if (readOnly) return
    const rows = await db.materials.where('projectId').equals(projectId).toArray()
    const order = rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1
    try {
      await db.materials.add({
        projectId,
        kind: '资料',
        title: sel ? `${sel.title}（已填）` : '工具台生成',
        content: out,
        tags: ['工具台', sel?.cat ?? ''].filter(Boolean),
        chapterRef: null,
        order,
        createdAt: now(),
        updatedAt: now(),
      } as never)
      toast('已存进素材卡，正文 / 细纲 / 大纲里都能插')
    } catch (e) {
      noteError(e, 'toolkit-save')
      toast('没存进本机；再试一次', 'error')
    }
  }

  if (err) {
    return (
      <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-small leading-relaxed text-warn-ink-soft">
        {err}
        <div className="mt-1 text-ink-soft">大概率是构建时没生成 tools.json：跑一次 npm run build 就好。</div>
      </div>
    )
  }
  if (!idx) {
    return (
      <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-small text-ink-soft">
        正在取工具索引…
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-small tabular-nums text-ink-soft" data-testid="tool-count">
        全库认出 <b className="text-ink">{tools.length}</b> 个可填模板 · {cats.length} 类 · 每个至少 2 个空 · 填完就是一段能直接用的提示词
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          aria-label="搜工具"
          value={q}
          onChange={(e) => { setQ(e.target.value); setMore(12) }}
          placeholder="书名 / 开篇 / 钩子 / 主角名…"
          className="ctl h-8 w-56 px-2 text-small"
        />
        <button
          type="button"
          aria-pressed={!cat}
          onClick={() => { setCat(''); setMore(12) }}
          className={`rounded-lg border px-2 py-0.5 text-small ${!cat ? 'border-brand/35 bg-brand/10 font-medium text-brand' : 'border-line text-ink-soft hover:text-ink'}`}
        >
          全部 {tools.length}
        </button>
        {cats.slice(0, 12).map((c) => (
          <button
            key={c.cat}
            type="button"
            aria-pressed={cat === c.cat}
            onClick={() => { setCat(cat === c.cat ? '' : c.cat); setMore(12) }}
            className={`rounded-lg border px-2 py-0.5 text-small ${cat === c.cat ? 'border-brand/35 bg-brand/10 font-medium text-brand' : 'border-line text-ink-soft hover:text-ink'}`}
          >
            {c.cat} {c.n}
          </button>
        ))}
        {cats.length > 12 && (
          <span className="px-1 text-micro text-ink-soft">还有 {cats.length - 12} 类 · 用搜索更快</span>
        )}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <div className="space-y-1.5 rounded-xl border border-line bg-surface p-2">
          {shown.length === 0 && (
            <p className="rounded-lg border border-dashed border-line px-2 py-6 text-center text-small text-ink-soft">
              没搜到。换个短词，或者清掉分类再试。
            </p>
          )}
          {shown.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => void pick(t)}
              aria-pressed={sel?.id === t.id}
              data-testid="tool-item"
              className={`block w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                sel?.id === t.id ? 'border-brand/40 bg-brand/8' : 'border-line/70 hover:border-ink-soft/30'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-small font-medium text-ink" title={t.title}>
                  {t.title}
                </span>
                <span className="shrink-0 text-micro tabular-nums text-ink-soft/80">{t.holes.length} 空</span>
              </div>
              <div className="mt-0.5 truncate text-micro text-ink-soft/70">
                {t.cat}
                {t.fw ? ` · ${t.fw}` : ''} · {t.len} 字
              </div>
            </button>
          ))}
          {hits.length > shown.length && (
            <button
              type="button"
              onClick={() => setMore(more + 20)}
              data-testid="tool-more"
              className="mt-1 w-full rounded-lg border border-dashed border-line px-2 py-1.5 text-small text-ink-soft transition-colors hover:border-ink-soft/30 hover:text-ink"
            >
              再显示 20 条 · 还有 {hits.length - shown.length} 条
            </button>
          )}
        </div>

        <div className="min-w-0 self-start rounded-xl border border-line bg-surface p-3">
          {!sel ? (
            <div className="flex min-h-[13rem] flex-col items-center justify-center gap-1 text-center">
              <span className="text-small font-medium text-ink">左边选一个模板</span>
              <span className="text-small text-ink-soft">
                选完这里会出现它的空（书名、主角名、类型…），填完点「生成」。
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-small font-semibold text-ink" title={sel.title}>{sel.title}</div>
                  <div className="mt-0.5 text-micro text-ink-soft/85">
                    {sel.cat}
                    {sel.fw ? ` · ${sel.fw}` : ''} · {sel.len} 字 · {holes.length} 个空
                  </div>
                </div>
                {sel.desc && <span className="max-w-[60%] text-micro leading-relaxed text-ink-soft/80">{sel.desc}</span>}
              </div>

              {holes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-small text-ink-soft">
                  这条正文还没取到（分片可能没加载成功）。换一条，或刷新再试。
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {holes.map((h, i) => (
                    <label key={h} className="block">
                      <span className="mb-1 block text-micro font-medium text-ink-soft">
                        {i + 1}. {h}
                      </span>
                      <input
                        aria-label={`填 ${h}`}
                        value={values[h] ?? ''}
                        onChange={(e) => setValues((v) => ({ ...v, [h]: e.target.value }))}
                        placeholder={h}
                        className="ctl h-8 w-full px-2 text-small"
                      />
                    </label>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Btn variant="primary" disabled={!body} onClick={gen} data-testid="tool-gen">
                  生成提示词
                </Btn>
                {missing.length > 0 && <span className="text-micro text-ink-soft">还有 {missing.length} 个空</span>}
                {missing.length === 0 && holes.length > 0 && <span className="text-micro text-brand/90">空都填完了，可以生成</span>}
              </div>

              {out && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-micro tabular-nums text-ink-soft">
                      {(out.match(/[^\s\n]/g) ?? []).length} 字 · 缺 {missing.length} 个空
                    </span>
                    <div className="flex items-center gap-2">
                      <Btn size="xs" onClick={() => void copy()} data-testid="tool-copy">复制</Btn>
                      <Btn size="xs" variant="ghost" disabled={readOnly} onClick={() => void save()} data-testid="tool-save">
                        存进素材卡
                      </Btn>
                    </div>
                  </div>
                  <textarea
                    readOnly
                    aria-label="生成的提示词"
                    value={out}
                    rows={Math.min(18, Math.max(8, out.split('\n').length + 1))}
                    className="w-full resize-y rounded-lg border border-line bg-paper/60 px-2.5 py-2 text-small leading-relaxed text-ink outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
