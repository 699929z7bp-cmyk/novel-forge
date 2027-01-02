import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { Btn, Field, Section, Select } from '../components/ui'
import { Input } from '../components/ui'
import { db } from '../db/db'
import type { DirectionProfile } from '../db/types'
import { projectsByRecent } from '../db/queries'
import { toast } from '../lib/toast'
import { CloudError } from '../lib/cloud'
import { CloudHealthCard } from './CloudHealthCard'
import { tableCn } from '../lib/tableNames'
import { saveDirection } from '../lib/directionSave'
import { useApp } from '../store/app'
import {
  acceptInvite,
  createInvite,
  relinkProject,

  pullProject,
  pushProject,
  restoreAll,
  syncProject,
  type PullResult,
  type PushResult,
  type MergeNote,
} from '../lib/sync'

/** 表名 → 作者看得懂的叫法，映射见 lib/tableNames.ts（单测保证覆盖全部同步表） */
const cn = tableCn

const SECTION_CN: Record<string, string> = {
  title: '书名',
  topicLine: '一句话题材',
  pitch: '卖点',
  goal: '目标',
  genreGroup: '题材池',
  subGenres: '具体题材',
  tags: '标签',
  channel: '频道',
  targetWords: '目标总字数',
  chapterWords: '单章字数',
  dailyWords: '日更字数',
  outline: '大纲',
  setting: '设定',
  content: '正文',
  name: '名字',
  role: '定位',
  pov: '视角',
  structure: '结构',
  tone: '基调',
  style: '文风',
  mainPleasure: '爽点',
  mainHook: '钩子',
  likeWhat: '像什么',
  different: '哪里不一样',
  oneLine: '一句话定位',
  discipline: '写作纪律',
  note: '备注',
  lockedAt: '锁定状态',
  version: '版本号',
}
const cnSection = (k: string) => SECTION_CN[k] ?? k

const fmtValue = (v: unknown): string => {
  if (Array.isArray(v)) return v.filter((x) => String(x ?? '').trim()).join(' / ') || '空'
  if (v && typeof v === 'object') return JSON.stringify(v)
  const s = String(v ?? '').trim()
  if (!s) return '空'
  return s.length > 36 ? `${s.slice(0, 36)}…` : s
}

type Busy = '' | 'sync' | 'invite' | 'join'

/**
 * 同步面板：只干同步这件事 —— 选书、登记、推拉、邀请码。
 * 账号、登录、AI 配置都不在这里，都归「设置」的其他分区。
 */
export function SyncPanel({ signed }: { signed: boolean }) {
  const navigate = useNavigate()
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const projects = useLiveQuery(() => projectsByRecent(), [])

  const [busy, setBusy] = useState<Busy>('')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const [result, setResult] = useState<{ push: PushResult; pull: PullResult } | null>(null)
  const [target, setTarget] = useState<number | null>(currentProjectId)
  const [denied, setDenied] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [resolved, setResolved] = useState<Set<string>>(new Set())
  const dir = useLiveQuery(async () => (target == null ? undefined : db.direction.get(target)), [target])

  /** 还没推上去的改动按表分组：失败时不能只说「同步出错」，得说清是哪几类数据卡住了 */
  const waiting = useLiveQuery(async () => {
    if (target == null) return [] as { tbl: string; n: number }[]
    const rows = await db.outbox.where('projectId').equals(target).toArray()
    const byTbl = new Map<string, number>()
    for (const r of rows) byTbl.set(r.tbl, (byTbl.get(r.tbl) ?? 0) + 1)
    return [...byTbl.entries()]
      .map(([tbl, n]) => ({ tbl, n }))
      .sort((a, b) => b.n - a.n)
  }, [target])
  const waitingTotal = (waiting ?? []).reduce((sum, x) => sum + x.n, 0)

  useEffect(() => {
    if (target == null && currentProjectId != null) setTarget(currentProjectId)
  }, [currentProjectId, target])

  const run = async (kind: Busy, fn: () => Promise<void>) => {
    setBusy(kind)
    setMsg(null)
    try {
      await fn()
      setDenied(false)
    } catch (e) {
      let why = e instanceof Error && e.message ? e.message : '没有返回具体原因'
      if (e instanceof CloudError && (e.status === 403 || /owner/i.test(e.message))) {
        setDenied(true)
        why = '这本书在云端不属于当前账号，上传被拒。通常是换过登录账号：用原来的账号登录可直接继续；若要在当前账号上传，点下面「重新登记到当前账号」，会在当前账号新建一份再推送，旧账号那份不受影响。'
      } else {
        setDenied(false)
      }
      const step = kind === 'sync' ? '同步没走通' : kind === 'join' ? '加入没成功' : '生成邀请码没成功'
      // 同步失败时改动并没有丢，只是还压在 outbox 里；这句话能省掉一次「我的稿呢」的惊吓
      const text = `${step}：${why}${kind === 'sync' ? '；改动仍在本机队列，没丢' : ''}`
      setMsg({ tone: 'err', text })
      toast(text, 'error')
    } finally {
      setBusy('')
    }
  }


  const sync = () =>
    run('sync', async () => {
      if (target == null) return
      const r = await syncProject(target)
      setResult(r)
      setResolved(new Set())
      setMsg({
        tone: 'ok',
        text: `推了 ${r.push.pushed} 条，拉下 ${r.pull.applied} 条${r.push.blocked ? `，${r.push.blocked} 条旧稿作废（云端已删）` : ''}${r.pull.removed ? `，删除 ${r.pull.removed} 条` : ''}`,
      })
    })

  const pullOnly = () =>
    run('sync', async () => {
      if (target == null) return
      const p = await pullProject(target)
      setMsg({
        tone: 'ok',
        text: `拉下 ${p.applied} 条${p.removed ? `，删除 ${p.removed} 条` : ''}${p.pages > 1 ? `（分了 ${p.pages} 页）` : ''}${
          p.truncated ? '，还剩一些没拉完，再点一次' : ''
        }`,
      })
    })

  const pushNow = () =>
    run('sync', async () => {
      if (target == null) return
      const p = await pushProject(target)
      setResult({ push: p, pull: { applied: 0, skipped: 0, removed: 0, rev: p.rev, pages: 0, truncated: false, archived: 0 } })
      setResolved(new Set())
      setMsg({
        tone: 'ok',
        text: p.pushed
          ? `推了 ${p.pushed} 条${p.blocked ? `，其中 ${p.blocked} 条旧稿作废（云端已删）` : ''}`
          : '没有待推的改动',
      })
    })

  const mergeKey = (m: MergeNote) => `${m.tbl}:${m.gid}:${m.sections.join(',')}`

  /** 冲突里选择「保留本机」：把被云端顶掉的旧值重新写成当前值，再推一次，拿到新的字段时间戳 */
  const keepMine = (m: MergeNote) =>
    run('sync', async () => {
      if (target == null || m.tbl !== 'direction' || !m.local) return
      const patch = m.local as Partial<DirectionProfile>
      await saveDirection(target, patch)
      const p = await pushProject(target)
      setResult((prev) => (prev ? { ...prev, push: p } : prev))
      setResolved((prev) => new Set(prev).add(mergeKey(m)))
      setMsg({ tone: 'ok', text: `已保留本机这版（${m.sections.map(cnSection).join('、')}），并重新推了一次` })
    })

  const useCloud = (m: MergeNote) => {
    setResolved((prev) => new Set(prev).add(mergeKey(m)))
    setMsg({ tone: 'ok', text: `已采用云端这版（${m.sections.map(cnSection).join('、')}）` })
  }

  const pullMine = () =>
    run('sync', async () => {
      const r = await restoreAll()
      const base =
        r.total === 0
          ? '这个账号云端还没有书'
          : `账号里共 ${r.total} 本，这次新载入 ${r.created} 本、应用 ${r.applied} 条数据`
      if (r.failed.length > 0) {
        const names = r.failed.map((f) => `${f.title}（${f.reason}）`).join('、')
        setMsg({ tone: 'err', text: `${base}；${r.failed.length} 本没拉下来：${names}` })
        return
      }
      setMsg({ tone: 'ok', text: base })
    })

  const relink = () =>
    run('sync', async () => {
      if (target == null) return
      const r = await relinkProject(target)
      setMsg({
        tone: 'ok',
        text: r.created
          ? '已在当前账号新建云端条目，点「只上传」把这本书推上去。'
          : '云端条目已在当前账号，点「只上传」即可。',
      })
    })

  const makeInvite = () =>
    run('invite', async () => {
      if (target == null) return
      const p = (projects ?? []).find((x) => x.id === target)
      if (!p?.gid) {
        setMsg({ tone: 'err', text: '这本书还没登记到云端，先点上面的「登记到云端」' })
        return
      }
      const r = await createInvite(p.gid, 'editor')
      setInviteCode(r.code)
      try {
        await navigator.clipboard.writeText(r.code)
        setMsg({ tone: 'ok', text: `邀请码 ${r.code} 已复制，${r.expiresInDays} 天内有效、只能用一次` })
      } catch {
        setMsg({ tone: 'ok', text: `邀请码 ${r.code}，${r.expiresInDays} 天内有效、只能用一次` })
      }
    })

  const join = () =>
    run('join', async () => {
      const r = await acceptInvite(joinCode)
      setJoinCode('')
      setTarget(r.projectId)
      setCurrentProject(r.projectId)
      setMsg({
        tone: 'ok',
        text: r.created
          ? `已把《${r.title}》拉到本地，带回 ${r.applied} 条数据，可以开始一起改`
          : `已经在《${r.title}》里了，这次拉到 ${r.applied} 条`,
      })
    })

  return (
    <div className="space-y-4">
      <CloudHealthCard />

      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-small ${
            msg.tone === 'ok' ? 'border-line bg-surface text-ink' : 'border-warn-line-strong bg-warn-bg text-warn-ink-soft'
          }`}
          role="status"
        >
          {msg.text}
        </div>
      )}

      {denied && target != null && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink-soft">
          <span>这本书不属于当前账号。要在当前账号上传，先重新登记：</span>
          <Btn variant="primary" className="h-8" onClick={() => void relink()} disabled={busy !== ''}>
            {busy === 'sync' ? '登记中…' : '重新登记到当前账号'}
          </Btn>
        </div>
      )}

      {waitingTotal > 0 && (
        <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-3 text-small leading-relaxed">
          <div className="font-medium text-ink">这台电脑还有 {waitingTotal} 条改动没推上去</div>
          <div className="mt-1 text-ink-soft">
            {(waiting ?? []).map((x) => `${cn(x.tbl)} ${x.n} 条`).join(' · ')}
          </div>
          <div className="mt-1 text-ink-soft/85">
            网络恢复后会自动重试，原稿一直留在本机；也可以点下面「只上传」立刻推一次。
          </div>
        </div>
      )}

      {signed && (projects ?? []).length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand/8 px-4 py-3 text-small text-ink">
          <span>项目库里还没有书。这个账号云端的书可以一次载入，载完就能接着写。</span>
          <Btn variant="primary" onClick={pullMine} disabled={busy !== ''}>
            {busy === 'sync' ? '载入中…' : '从云端载入'}
          </Btn>
        </div>
      )}

      <Section
        title="同步这本书"
        desc="平时不用管：建好书会自动上传，改完一两秒就自动存到云端。这里只在你怀疑没对上时手动催一次。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn variant="ghost" onClick={() => navigate('/sync-ledger')}>
              查看同步账本
            </Btn>
            <Btn variant="ghost" onClick={pullMine} disabled={!signed || busy !== ''}>
              {busy === 'sync' ? '拉取中…' : '载入账号里全部的书'}
            </Btn>
          </div>
        }
      >
        <div className="grid gap-3 grid-cols-[1fr_auto_auto]">
          <Field label="项目">
            <Select
              value={target ?? ''}
              onChange={(e) => {
                const id = Number(e.target.value)
                setTarget(id || null)
                if (id) setCurrentProject(id)
              }}
            >
              <option value="">选一本</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <Btn variant="primary" onClick={sync} disabled={!signed || target == null || busy !== ''}>
              {busy === 'sync' ? '同步中…' : '立刻对齐'}
            </Btn>
          </div>
          <div className="flex items-end gap-2">
            <Btn variant="ghost" onClick={pushNow} disabled={!signed || target == null || busy !== ''}>
              只上传
            </Btn>
            <Btn variant="ghost" onClick={pullOnly} disabled={!signed || target == null || busy !== ''}>
              只下载
            </Btn>
          </div>
        </div>
      </Section>

      <Section
        title="一起写（可选）"
        desc="不共享账号：对方用自己的用户名登录，用邀请码进这本书。进来看得见全部内容，改的每一笔都按字段留时间戳。"
      >
        <div className="grid gap-4 grid-cols-2">
          <div>
            <div className="mb-2 text-small font-medium text-ink">我是这本书的所有者</div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="outline" onClick={makeInvite} disabled={!signed || target == null || busy !== ''}>
                {busy === 'invite' ? '生成中…' : '生成邀请码'}
              </Btn>
              {inviteCode && (
                <code className="rounded-md border border-line bg-paper/70 px-2 py-1 text-h3 tracking-wider">
                  {inviteCode}
                </code>
              )}
            </div>
            <div className="mt-2 text-small leading-relaxed text-ink-soft">
              7 天有效、只能用一次。给谁就把码发给谁，对方在右边输入即可。
            </div>
          </div>
          <div>
            <div className="mb-2 text-small font-medium text-ink">我要加入别人的书</div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="邀请码"
                className="max-w-[180px]"
              />
              <Btn variant="primary" onClick={join} disabled={!signed || joinCode.trim().length < 6 || busy !== ''}>
                {busy === 'join' ? '加入中…' : '加入'}
              </Btn>
            </div>
            <div className="mt-2 text-small leading-relaxed text-ink-soft">
              加入后这本书会出现在项目库里，是单独建的一本，不会覆盖你现有的书。
            </div>
          </div>
        </div>
        <div className="mt-3 rounded-lg border border-line bg-paper/60 px-3 py-2 text-small leading-relaxed text-ink-soft">
          删除有墓碑：删掉的章不会因为别人手里还有旧稿就复活，对方同步时那条旧稿会被判作废。
        </div>
      </Section>

      {result && (
        <Section title="这次同步的结果" desc="数值来自服务端回执，不是本地估算。">
          <div className="grid gap-2 text-small grid-cols-4">
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">推上去</div>
              <div className="mt-1 text-stat font-semibold tabular-nums">{result.push.pushed}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">拉下来</div>
              <div className="mt-1 text-stat font-semibold tabular-nums">{result.pull.applied}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">按远端删除</div>
              <div className="mt-1 text-stat font-semibold tabular-nums">{result.pull.removed}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">被远端顶掉</div>
              <div className="mt-1 text-stat font-semibold tabular-nums">{result.push.merged}</div>
            </div>
          </div>

          {result.push.merges.filter((m) => !resolved.has(mergeKey(m))).length > 0 && (
            <div className="mt-3 rounded-lg border border-warn-line-strong bg-warn-bg px-3 py-2 text-small leading-relaxed">
              <div className="font-medium">
                你这次的改动有 {result.push.merges.filter((m) => !resolved.has(mergeKey(m))).length} 处被云端的新版本覆盖了
              </div>
              <div className="mt-1 space-y-2 text-ink-soft">
                {result.push.merges
                  .filter((m) => !resolved.has(mergeKey(m)))
                  .slice(0, 8)
                  .map((m) =>
                    m.tbl === 'direction' && m.local ? (
                      <div key={mergeKey(m)} className="rounded-md border border-line/70 bg-paper/60 px-2 py-1.5">
                        <div className="font-medium text-ink">
                          {cn(m.tbl)} · {m.sections.map(cnSection).join('、')}
                        </div>
                        {m.sections.map((k) => (
                          <div key={k} className="mt-0.5">
                            「{cnSection(k)}」本机：{fmtValue(m.local?.[k])}
                            <span className="mx-1 text-ink-soft">/</span>
                            云端：{fmtValue((dir as Record<string, unknown> | undefined)?.[k])}
                          </div>
                        ))}
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          <Btn variant="ghost" onClick={() => keepMine(m)} disabled={busy !== ''}>
                            保留本机
                          </Btn>
                          <Btn variant="ghost" onClick={() => useCloud(m)} disabled={busy !== ''}>
                            用云端
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div key={mergeKey(m)}>
                        {cn(m.tbl)}（{m.gid.slice(0, 8)}）的「{m.sections.map(cnSection).join('、')}」让位给了更晚的版本
                      </div>
                    ),
                  )}
                {result.push.merges.filter((m) => !resolved.has(mergeKey(m))).length > 8 && (
                  <div>…还有 {result.push.merges.filter((m) => !resolved.has(mergeKey(m))).length - 8} 处</div>
                )}
              </div>
              <div className="mt-1 text-ink-soft">
                逐字段合并只覆盖真正被云端改晚的字段；其余字段仍按本机版本保留。选「保留本机」会重新推一次，不会丢稿。
              </div>
            </div>
          )}
        </Section>
      )}
    </div>
  )
}

