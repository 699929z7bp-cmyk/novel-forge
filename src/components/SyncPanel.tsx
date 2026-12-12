import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Btn, Field, Section, Select } from '../components/ui'
import { Input } from '../components/ui'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'
import {
  acceptInvite,
  createInvite,

  pullProject,
  pushProject,
  restoreAll,
  syncProject,
  type PullResult,
  type PushResult,
} from '../lib/sync'

/** 表名 → 作者看得懂的叫法。没列到的就用原名，不硬造词 */
const TBL_CN: Record<string, string> = {
  projects: '项目',
  volumes: '卷',
  chapters: '章节',
  characters: '人物',
  foreshadows: '伏笔',
  terms: '名词',
  worldDims: '世界维度',
  relations: '人物关系',
  timeline: '年表',
  snapshots: '正文快照',
  settings: '设定',
}
const cn = (tbl: string) => TBL_CN[tbl] ?? tbl

const SECTION_CN: Record<string, string> = {
  title: '书名',
  topicLine: '一句话题材',
  pitch: '卖点',
  goal: '目标',
  genreGroup: '大类',
  subGenres: '子类',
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
}
const cnSection = (k: string) => SECTION_CN[k] ?? k

type Busy = '' | 'sync' | 'invite' | 'join'

/**
 * 同步面板：只干同步这件事 —— 选书、登记、推拉、邀请码。
 * 账号、登录、AI 配置都不在这里，都归「设置」的其他分区。
 */
export function SyncPanel({ signed }: { signed: boolean }) {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const projects = useLiveQuery(() => projectsByRecent(), [])

  const [busy, setBusy] = useState<Busy>('')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const [result, setResult] = useState<{ push: PushResult; pull: PullResult } | null>(null)
  const [target, setTarget] = useState<number | null>(currentProjectId)
  const [inviteCode, setInviteCode] = useState('')
  const [joinCode, setJoinCode] = useState('')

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
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : '没有返回具体原因'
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
      setMsg({
        tone: 'ok',
        text: p.pushed
          ? `推了 ${p.pushed} 条${p.blocked ? `，其中 ${p.blocked} 条旧稿作废（云端已删）` : ''}`
          : '没有待推的改动',
      })
    })

  const pullMine = () =>
    run('sync', async () => {
      const r = await restoreAll()
      setMsg({
        tone: 'ok',
        text:
          r.total === 0
            ? '这个账号云端还没有书'
            : `账号里共 ${r.total} 本，这次新载入 ${r.created} 本、应用 ${r.applied} 条数据`,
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
      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-[12px] ${
            msg.tone === 'ok' ? 'border-line bg-surface text-ink' : 'border-warn/40 bg-warn/5 text-warn'
          }`}
          role="status"
        >
          {msg.text}
        </div>
      )}

      {waitingTotal > 0 && (
        <div className="rounded-xl border border-warn/40 bg-warn/5 px-4 py-3 text-xs leading-relaxed">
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand/5 px-4 py-3 text-[12px] text-ink">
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
          <Btn variant="ghost" onClick={pullMine} disabled={!signed || busy !== ''}>
            {busy === 'sync' ? '拉取中…' : '载入账号里全部的书'}
          </Btn>
        }
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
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
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-2 text-[12px] font-medium text-ink">我是这本书的所有者</div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="outline" onClick={makeInvite} disabled={!signed || target == null || busy !== ''}>
                {busy === 'invite' ? '生成中…' : '生成邀请码'}
              </Btn>
              {inviteCode && (
                <code className="rounded-md border border-line bg-paper/70 px-2 py-1 text-[13px] tracking-wider">
                  {inviteCode}
                </code>
              )}
            </div>
            <div className="mt-2 text-xs leading-relaxed text-ink-soft">
              7 天有效、只能用一次。给谁就把码发给谁，对方在右边输入即可。
            </div>
          </div>
          <div>
            <div className="mb-2 text-[12px] font-medium text-ink">我要加入别人的书</div>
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
            <div className="mt-2 text-xs leading-relaxed text-ink-soft">
              加入后这本书会出现在项目库里，是单独建的一本，不会覆盖你现有的书。
            </div>
          </div>
        </div>
      </Section>

      {result && (
        <Section title="这次同步的结果" desc="数值来自服务端回执，不是本地估算。">
          <div className="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">推上去</div>
              <div className="mt-1 text-base font-semibold tabular-nums">{result.push.pushed}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">拉下来</div>
              <div className="mt-1 text-base font-semibold tabular-nums">{result.pull.applied}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">按远端删除</div>
              <div className="mt-1 text-base font-semibold tabular-nums">{result.pull.removed}</div>
            </div>
            <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
              <div className="text-ink-soft">被远端顶掉</div>
              <div className="mt-1 text-base font-semibold tabular-nums">{result.push.merged}</div>
            </div>
          </div>

          {result.push.merges.length > 0 && (
            <div className="mt-3 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-[12px] leading-relaxed">
              <div className="font-medium">你这次的改动有 {result.push.merges.length} 处被云端的新版本覆盖了</div>
              <ul className="mt-1 space-y-0.5 text-ink-soft">
                {result.push.merges.slice(0, 8).map((m) => (
                  <li key={m.tbl + m.gid}>
                    {cn(m.tbl)}（{m.gid.slice(0, 8)}）的「{m.sections.map(cnSection).join('、')}」让位给了更晚的版本
                  </li>
                ))}
                {result.push.merges.length > 8 && <li>…还有 {result.push.merges.length - 8} 处</li>}
              </ul>
              <div className="mt-1 text-ink-soft">你这一版没丢，回收站与快照里还能找回。</div>
            </div>
          )}
        </Section>
      )}
    </div>
  )
}

