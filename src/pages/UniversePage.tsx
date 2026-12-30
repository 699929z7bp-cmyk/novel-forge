import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { CharacterRow, Project, TermRow, UniverseRow } from '../db/types'
import { Badge, Btn, EmptyHint, Field, Input, PageHeader, Section, Select, Textarea } from '../components/ui'
import { ConfirmButton } from '../components/ConfirmButton'
import { booksOf, universeHint, universeLine } from '../lib/universe'
import { useApp } from '../store/app'

/** 一本书的字数：按章节正文现算，不拿「目标字数」冒充 */
function useWordMap() {
  return (
    useLiveQuery(async () => {
      const rows = await db.chapters.toArray()
      const map = new Map<number, number>()
      for (const r of rows) {
        const n = (r.content ?? '').replace(/\s/g, '').length
        map.set(r.projectId as number, (map.get(r.projectId as number) ?? 0) + n)
      }
      return map
    }) ?? new Map<number, number>()
  )
}

/** 跨书索引条目：人物 / 设定名词，带上所属书，便于跳过去 */
type IndexEntry =
  | { kind: 'character'; id: number; name: string; sub: string; projectId: number; book: string }
  | { kind: 'term'; id: number; name: string; sub: string; projectId: number; book: string }

function UniverseCard({
  row,
  projects,
  wordMap,
  currentId,
  characters,
  terms,
}: {
  row: UniverseRow
  projects: Project[]
  wordMap: Map<number, number>
  currentId?: number
  characters: CharacterRow[]
  terms: TermRow[]
}) {
  const [name, setName] = useState(row.name)
  const [note, setNote] = useState(row.note)
  const books = booksOf(projects, row.id!, (p) => wordMap.get(p.id as number) ?? 0)
  const bookIds = new Set(books.map((b) => b.project.id as number))
  const bookName = (pid: number) => projects.find((p) => p.id === pid)?.title || '未命名作品'

  const [query, setQuery] = useState('')
  const [indexKind, setIndexKind] = useState<'all' | 'character' | 'term'>('all')
  const index = useMemo<IndexEntry[]>(() => {
    const out: IndexEntry[] = []
    for (const c of characters) {
      if (!bookIds.has(c.projectId as number)) continue
      out.push({ kind: 'character', id: c.id!, name: c.name, sub: c.role || '人物', projectId: c.projectId as number, book: bookName(c.projectId as number) })
    }
    for (const t of terms) {
      if (!bookIds.has(t.projectId as number)) continue
      out.push({ kind: 'term', id: t.id!, name: t.name, sub: t.type || '设定', projectId: t.projectId as number, book: bookName(t.projectId as number) })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characters, terms, row.id, projects])

  const filteredIndex = useMemo(() => {
    const q = query.trim().toLowerCase()
    return index.filter((e) =>
      (indexKind === 'all' || e.kind === indexKind) &&
      (!q || e.name.toLowerCase().includes(q) || e.book.toLowerCase().includes(q) || e.sub.toLowerCase().includes(q)),
    )
  }, [index, query, indexKind])

  /** 作品时间线：按创建时间排，没写 storyDay 就用项目的 createdAt 作锚点 */
  const timeline = useMemo(
    () => [...books].sort((a, b) => (a.project.createdAt ?? 0) - (b.project.createdAt ?? 0)),
    [books],
  )

  const saveName = async () => {
    const next = name.trim()
    if (!next || next === row.name) return
    await db.universes.update(row.id!, { name: next, updatedAt: now() })
  }
  const saveNote = async () => {
    if (note === row.note) return
    await db.universes.update(row.id!, { note, updatedAt: now() })
  }
  const attach = async (pid: number) => {
    await db.projects.update(pid, { universeId: row.id! })
  }
  const detach = async (pid: number) => {
    await db.projects.update(pid, { universeId: null })
  }

  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <span className="truncate">{row.name || '未命名宇宙'}</span>
          <Badge tone="muted">{universeLine(row, books)}</Badge>
        </span>
      }
      desc={universeHint(books, note)}
      actions={
        <Link to="/projects" className="text-small text-brand hover:underline">
          项目管理
        </Link>
      }
    >
      <div className="grid gap-3 grid-cols-2">
        <Field label="宇宙名" hint="系列总名，例如「长夜三部曲」">
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} maxLength={40} />
        </Field>
        <Field label="挂一本书" hint={currentId ? '当前项目排在最上面' : '选一本书挂到这个宇宙下'}>
          <Select
            aria-label="挂一本书"
            defaultValue=""
            onChange={(e) => {
              const v = Number(e.target.value)
              if (v) void attach(v)
              e.currentTarget.value = ''
            }}
          >
            <option value="">选择要挂进来的书…</option>
            {[...projects]
              .filter((p) => p.id !== currentId && p.universeId !== row.id)
              .sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || '未命名作品'}
                </option>
              ))}
          </Select>
        </Field>
      </div>

      <Field label="共享设定" hint="世界观、力量体系、时间线口径、不能改的规则。写短了等于没写。" className="mt-3">
        <Textarea
          grow
          rows={3}
          value={note}
          placeholder="例：三本书共用「潮汐历」，每 49 天一次大潮；主角不能跨城瞬移；第一本里死掉的人不许在第二本复活。"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => void saveNote()}
        />
      </Field>

      {/* 作品时间线：几本书在同一世界观里的先后 */}
      <div className="mt-4">
        <div className="mb-2 text-small font-medium text-ink">作品时间线</div>
        {timeline.length === 0 ? (
          <EmptyHint>还没有书挂进来。挂两本以上，共享设定才有意义。</EmptyHint>
        ) : (
          <ol className="relative ml-2 space-y-2 border-l border-line pl-4">
            {timeline.map(({ project, words }) => (
              <li key={project.id} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5">
                  <Badge tone={project.id === currentId ? 'brand' : 'muted'}>{project.channel || '未设频道'}</Badge>
                  <Link to="/setup" className="truncate text-small text-ink hover:text-brand">
                    {project.title || '未命名作品'}
                  </Link>
                  <span className="shrink-0 text-small text-ink-soft/85">{words ? `${(words / 10000).toFixed(1)} 万字` : '还没写'}</span>
                  <button
                    type="button"
                    onClick={() => void detach(project.id!)}
                    className="ml-auto inline-flex h-7 shrink-0 items-center rounded-md px-1.5 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink"
                  >
                    移出
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* 跨书人物 / 设定索引 */}
      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-small font-medium text-ink">跨书人物 / 设定索引</div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜人物、设定、书…"
              aria-label="搜索宇宙索引"
              className="h-8 w-40 text-small"
            />
            <Select compact value={indexKind} onChange={(e) => setIndexKind(e.target.value as 'all' | 'character' | 'term')} aria-label="索引类型">
              <option value="all">全部</option>
              <option value="character">人物</option>
              <option value="term">设定</option>
            </Select>
          </div>
        </div>
        {filteredIndex.length === 0 ? (
          <EmptyHint>没有匹配的条目。给各书建人物、填名词后，这里会自动汇总。</EmptyHint>
        ) : (
          <div className="grid gap-1.5 grid-cols-2">
            {filteredIndex.map((e) => (
              <Link
                key={`${e.kind}-${e.id}`}
                to={e.kind === 'character' ? '/characters' : '/setting'}
                className="flex items-center gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5 text-small transition-colors hover:border-brand/45"
              >
                <Badge tone={e.kind === 'character' ? 'brand' : 'muted'}>{e.kind === 'character' ? '人物' : '设定'}</Badge>
                <span className="font-medium text-ink">{e.name}</span>
                <span className="text-ink-soft/85">{e.sub}</span>
                <span className="ml-auto truncate text-ink-soft/85">《{e.book}》</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      <ConfirmButton
        onConfirm={async () => {
          await db.projects.where('universeId').equals(row.id!).modify({ universeId: null })
          await db.universes.delete(row.id!)
        }}
        itemName={row.name}
        title="删除宇宙（挂在上面的书会变回独立单本，书本身不动）"
        className="mt-3 text-small text-ink-soft/85 hover:text-danger-ink"
      >
        删除这个宇宙
      </ConfirmButton>
    </Section>
  )
}

export function UniversePage() {
  const { currentProjectId } = useApp()
  const universes = useLiveQuery(() => db.universes.toArray(), []) ?? []
  const projects = useLiveQuery(() => db.projects.toArray(), []) ?? []
  const characters = useLiveQuery(() => db.characters.toArray(), []) ?? []
  const terms = useLiveQuery(() => db.terms.toArray(), []) ?? []
  const wordMap = useWordMap()
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [sort, setSort] = useState<'recent' | 'name'>('recent')
  // 空态优先：没有宇宙时不直接摆表单，点「+ 新建第一个宇宙」才出来
  const [showForm, setShowForm] = useState(false)

  const sortedUniverses = useMemo(() => {
    const arr = [...universes]
    if (sort === 'name') return arr.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    return arr.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [universes, sort])

  const create = async () => {
    const n = name.trim()
    if (!n) return
    const row: UniverseRow = { name: n, note: note.trim(), createdAt: now(), updatedAt: now() }
    const id = (await db.universes.add(row)) as number
    // 建完顺手把当前项目挂进去：新建宇宙的人，八成就是为了当前这本书
    if (currentProjectId) await db.projects.update(currentProjectId, { universeId: id })
    setName('')
    setNote('')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◎"
        title="宇宙 / 系列"
        desc="多本书共用一套世界观时，把设定写在这里，别在三本书里各抄一遍。挂载关系记在每本书上，删宇宙不会删书。"
        actions={
          <div className="flex items-center gap-2">
            <Badge tone="muted">本机台账 · 暂不同步</Badge>
            {universes.length > 1 && (
              <Select compact value={sort} onChange={(e) => setSort(e.target.value as 'recent' | 'name')} aria-label="宇宙排序">
                <option value="recent">最近更新</option>
                <option value="name">按名称</option>
              </Select>
            )}
          </div>
        }
      />

      {/* 空态优先：先告诉单本作者「你不需要这页」，再给按钮；以前是先摆一张表要他填 */}
      {sortedUniverses.length === 0 ? (
        <Section title="还没有宇宙">
          <EmptyHint>单本作者不需要这一页。开始写第二本、第三本，且它们共享世界观时，再回来建一个。</EmptyHint>
          <Btn variant="primary" onClick={() => setShowForm(true)} className="mt-3 h-9">
            + 新建第一个宇宙
          </Btn>
        </Section>
      ) : null}

      {(sortedUniverses.length > 0 || showForm) && (
        <Section title="新建一个宇宙" desc="名字先起，设定可以后补；建完会自动把当前项目挂进去。">
          <div className="grid gap-3 grid-cols-[1fr_2fr_auto] items-end">
            <Field label="宇宙名">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="长夜三部曲" maxLength={40} />
            </Field>
            <Field label="共享设定（可留空）">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="一句话：这套世界观里最不能改的规则" />
            </Field>
            <Btn variant="primary" onClick={() => void create()} disabled={!name.trim()} className="h-9">
              建宇宙
            </Btn>
          </div>
        </Section>
      )}

      {sortedUniverses.length > 0 && (
        sortedUniverses.map((u) => (
          <UniverseCard
            key={u.id}
            row={u}
            projects={projects}
            wordMap={wordMap}
            currentId={currentProjectId ?? undefined}
            characters={characters}
            terms={terms}
          />
        ))
      )}
    </div>
  )
}
