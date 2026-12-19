import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { Project, UniverseRow } from '../db/types'
import { Badge, Btn, EmptyHint, Field, Input, PageHeader, Section, Textarea } from '../components/ui'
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

function UniverseCard({
  row,
  projects,
  wordMap,
  currentId,
}: {
  row: UniverseRow
  projects: Project[]
  wordMap: Map<number, number>
  currentId?: number
}) {
  const [name, setName] = useState(row.name)
  const [note, setNote] = useState(row.note)
  const books = booksOf(projects, row.id!, (p) => wordMap.get(p.id as number) ?? 0)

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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="宇宙名" hint="系列总名，例如「长夜三部曲」">
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} maxLength={40} />
        </Field>
        <Field label="挂一本书" hint={currentId ? '当前项目排在最上面' : '选一本书挂到这个宇宙下'}>
          <select
            className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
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
          </select>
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

      <div className="mt-3 space-y-1.5">
        {books.length === 0 && <EmptyHint>还没有书挂进来。挂两本以上，共享设定才有意义。</EmptyHint>}
        {books.map(({ project, words }) => (
          <div key={project.id} className="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <Badge tone={project.id === currentId ? 'brand' : 'muted'}>{project.channel || '未设频道'}</Badge>
              <Link to="/setup" className="truncate text-small text-ink hover:text-brand">
                {project.title || '未命名作品'}
              </Link>
              <span className="shrink-0 text-small text-ink-soft/85">{words ? `${(words / 10000).toFixed(1)} 万字` : '还没写'}</span>
            </div>
            <button
              type="button"
              onClick={() => void detach(project.id!)}
              className="inline-flex h-7 shrink-0 items-center rounded-md px-1.5 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink"
            >
              移出
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={async () => {
          if (!confirm(`删除宇宙「${row.name}」？挂在上面的书会变回独立单本，书本身不动。`)) return
          await db.projects.where('universeId').equals(row.id!).modify({ universeId: null })
          await db.universes.delete(row.id!)
        }}
        className="mt-3 text-small text-ink-soft/85 hover:text-danger-ink"
      >
        删除这个宇宙
      </button>
    </Section>
  )
}

export function UniversePage() {
  const { currentProjectId } = useApp()
  const universes = useLiveQuery(() => db.universes.toArray(), []) ?? []
  const projects = useLiveQuery(() => db.projects.toArray(), []) ?? []
  const wordMap = useWordMap()
  const [name, setName] = useState('')
  const [note, setNote] = useState('')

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
        step="◈"
        title="宇宙 / 系列"
        desc="多本书共用一套世界观时，把设定写在这里，别在三本书里各抄一遍。挂载关系记在每本书上，删宇宙不会删书。"
        actions={<Badge tone="muted">本机台账 · 暂不同步</Badge>}
      />

      <Section title="新建一个宇宙" desc="名字先起，设定可以后补；建完会自动把当前项目挂进去。">
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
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

      {universes.length === 0 ? (
        <Section title="还没有宇宙">
          <EmptyHint>单本作者不需要这一页。开始写第二本、第三本，且它们共享世界观时，再回来建一个。</EmptyHint>
        </Section>
      ) : (
        universes.map((u) => (
          <UniverseCard key={u.id} row={u} projects={projects} wordMap={wordMap} currentId={currentProjectId ?? undefined} />
        ))
      )}
    </div>
  )
}