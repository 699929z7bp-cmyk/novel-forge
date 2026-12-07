import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Badge, Btn, Field, Input, PageHeader, Section, Select } from '../components/ui'
import { projectsByRecent } from '../db/queries'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'
import {
  acceptInvite,
  clearSettings,
  createInvite,
  linkProject,
  pullProject,
  pushProject,
  readSettings,
  lastUsername,
  defaultBaseUrl,
  register,
  restoreAll,
  signin,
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

/** 分区名 → 界面上的叫法。没列到的（比如某张表自带的字段）就用原名 */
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


type Busy = '' | 'auth' | 'link' | 'sync' | 'invite' | 'join'

export function SyncPage() {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const projects = useLiveQuery(() => projectsByRecent(), [])

  const [baseUrl, setBaseUrl] = useState(() => readSettings()?.baseUrl ?? defaultBaseUrl())
  const [username, setUsername] = useState(() => lastUsername())
  const [password, setPassword] = useState('')
  const [signed, setSigned] = useState(() => !!readSettings())
  const [who, setWho] = useState(() => lastUsername())
  const [busy, setBusy] = useState<Busy>('')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const [result, setResult] = useState<{ push: PushResult; pull: PullResult } | null>(null)
  const [target, setTarget] = useState<number | null>(currentProjectId)
  const [inviteCode, setInviteCode] = useState('')
  const [joinCode, setJoinCode] = useState('')

  useEffect(() => {
    if (target == null && currentProjectId != null) setTarget(currentProjectId)
  }, [currentProjectId, target])

  const run = async (kind: Busy, fn: () => Promise<void>) => {
    setBusy(kind)
    setMsg(null)
    try {
      await fn()
    } catch (e) {
      const text = e instanceof Error ? e.message : '出错了'
      setMsg({ tone: 'err', text })
      toast(text, 'error')
    } finally {
      setBusy('')
    }
  }

  /** 登录/注册之后紧接着把账号里的书搬回本机 —— 换电脑时这一步就是「数据都回来了」 */
  const bringBack = async (fallbackText: string) => {
    try {
      const r = await restoreAll()
      if (r.total === 0) {
        setMsg({ tone: 'ok', text: `${fallbackText}。这个账号云端还没有书，先在上面「登记到云端」。` })
        return
      }
      setMsg({
        tone: 'ok',
        text: `${fallbackText}。账号里共 ${r.total} 本，这次新落到本机 ${r.created} 本、应用 ${r.applied} 条数据。`,
      })
    } catch (e) {
      const text = e instanceof Error ? e.message : '拉取失败'
      setMsg({ tone: 'err', text: `${fallbackText}，但把书拉回本机时出错：${text}` })
    }
  }

  const doRegister = () =>
    run('auth', async () => {
      const r = await register(baseUrl, username, password)
      setSigned(true)
      setWho(r.username)
      setPassword('')
      await bringBack(`账号「${r.username}」建好了，已直接登录`)
    })

  const doSignin = () =>
    run('auth', async () => {
      const r = await signin(baseUrl, username, password)
      setSigned(true)
      setWho(r.username)
      setPassword('')
      await bringBack(`已登录「${r.username}」`)
    })

  const pullMine = () =>
    run('sync', async () => {
      const r = await restoreAll()
      setMsg({
        tone: 'ok',
        text:
          r.total === 0
            ? '这个账号云端还没有书'
            : `账号里共 ${r.total} 本，这次新落到本机 ${r.created} 本、应用 ${r.applied} 条数据`,
      })
    })

  const logout = () => {
    clearSettings()
    setSigned(false)
    setResult(null)
    setMsg({ tone: 'ok', text: '已退出，本机数据不受影响' })
  }

  const link = () =>
    run('link', async () => {
      if (target == null) return
      const r = await linkProject(target)
      setMsg({ tone: 'ok', text: r.created ? '已登记到云端，这本书的 gid 占住了' : '这本书已经在云上，直接同步即可' })
    })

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

  // 只有单次拉取，给「只收不发」用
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
      setResult({ push: p, pull: { applied: 0, removed: 0, rev: p.rev, pages: 0, truncated: false } })
      setMsg({ tone: 'ok', text: p.pushed ? `推了 ${p.pushed} 条${p.blocked ? `，其中 ${p.blocked} 条旧稿作废（云端已删）` : ''}` : '本机没有待推的改动' })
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

  const canAuth = !!baseUrl.trim() && username.trim().length >= 2 && password.length >= 6 && busy === ''

  return (
    <div className="space-y-4">
      <PageHeader
        title="同步"
        desc="可选。登录后把这本书推到你自己的服务器，多台机器用同一账号就能对上；不登录时软件仍然只存本机，行为不变。"
        actions={<Badge tone={signed ? 'brand' : 'muted'}>{signed ? `已登录 · ${who}` : '未登录'}</Badge>}
      />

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

      {signed && (projects ?? []).length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand/5 px-4 py-3 text-[12px] text-ink">
          <span>这台电脑上还没有书。这个账号云端的书可以一次搬过来，搬完就能接着写。</span>
          <Btn variant="primary" onClick={pullMine} disabled={busy !== ''}>
            {busy === 'sync' ? '搬回来…' : '把账号里的书搬回本机'}
          </Btn>
        </div>
      )}

      <Section title="账号" desc="只用用户名和密码，不填邮箱。注册一个账号，在任何一台电脑上用它登录，看到的是同一份数据。">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="服务器地址" hint="自建服务端，例如 https://sync.example.com">
            <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…" />
          </Field>
          <Field label="用户名" hint="2–20 位，字母、数字、下划线或汉字">
            <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="penname" autoComplete="username" />
          </Field>
          <Field label="密码" hint="至少 6 位。忘了密码现在只能重开账号（找回功能未做）">
            <Input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              placeholder="输入密码"
              autoComplete="current-password"
            />
          </Field>
          <div className="flex items-end gap-2">
            <Btn variant="primary" onClick={doSignin} disabled={!canAuth}>
              {busy === 'auth' ? '请稍等…' : '登录'}
            </Btn>
            <Btn variant="outline" onClick={doRegister} disabled={!canAuth}>
              注册新账号
            </Btn>
            {signed && (
              <Btn variant="ghost" onClick={logout}>
                退出登录
              </Btn>
            )}
          </div>
        </div>
      </Section>

      <Section
        title="同步这本书"
        desc="先登记（把这本书的 gid 占住），之后每次点同步就是「推自己的改动 + 拉别人的改动」。"
        actions={
          <Btn variant="ghost" onClick={pullMine} disabled={!signed || busy !== ''}>
            {busy === 'sync' ? '拉取中…' : '拉回账号里全部的书'}
          </Btn>
        }
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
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
            <Btn variant="outline" onClick={link} disabled={!signed || target == null || busy !== ''}>
              {busy === 'link' ? '登记中…' : '登记到云端'}
            </Btn>
          </div>
          <div className="flex items-end">
            <Btn variant="primary" onClick={sync} disabled={!signed || target == null || busy !== ''}>
              {busy === 'sync' ? '同步中…' : '立即同步'}
            </Btn>
          </div>
          <div className="flex items-end gap-2">
            <Btn variant="ghost" onClick={pushNow} disabled={!signed || target == null || busy !== ''}>
              只推
            </Btn>
            <Btn variant="ghost" onClick={pullOnly} disabled={!signed || target == null || busy !== ''}>
              只拉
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
            <div className="mt-2 text-[11px] leading-relaxed text-ink-soft">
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
            <div className="mt-2 text-[11px] leading-relaxed text-ink-soft">
              加入后这本书会出现在项目库里，本地是新建的一本，不会覆盖你现有任何一本。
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
              <div className="mt-1 text-ink-soft">本机这一版没有丢，回收站与快照里还能找回。</div>
            </div>
          )}
        </Section>
      )}
    </div>
  )
}













