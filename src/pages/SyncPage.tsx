import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Badge, Btn, Field, Input, PageHeader, Section, Select } from '../components/ui'
import { projectsByRecent } from '../db/queries'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'
import {
  clearSettings,
  linkProject,
  pullProject,
  pushProject,
  readSettings,
  requestCode,
  signIn,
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

const EMAIL_KEY = 'nf:sync-email'

type Busy = '' | 'code' | 'login' | 'link' | 'sync'

export function SyncPage() {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const projects = useLiveQuery(() => projectsByRecent(), [])

  const [baseUrl, setBaseUrl] = useState(() => readSettings()?.baseUrl ?? '')
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('nf:sync-email') ?? ''
    } catch {
      return ''
    }
  })
  const [code, setCode] = useState('')
  const [signed, setSigned] = useState(() => !!readSettings())
  const [devCode, setDevCode] = useState<string | null>(null)
  const [busy, setBusy] = useState<Busy>('')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const [result, setResult] = useState<{ push: PushResult; pull: PullResult } | null>(null)
  const [target, setTarget] = useState<number | null>(currentProjectId)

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

  const sendCode = () =>
    run('code', async () => {
      const c = await requestCode(baseUrl, email)
      setDevCode(c)
      setMsg({ tone: 'ok', text: c ? `验证码已生成：${c}（服务端还没接 SMTP，直接回显）` : '验证码已发出，去邮箱收' })
      if (c) setCode(c)
    })

  const login = () =>
    run('login', async () => {
      const s = await signIn(baseUrl, email, code)
      setSigned(true)
      setDevCode(null)
      try {
        localStorage.setItem(EMAIL_KEY, email.trim())
      } catch {
        /* 存不住也没关系，下次手打 */
      }
      setMsg({ tone: 'ok', text: `已登录 ${email.trim()}（token 只存本次会话，关窗口要重登）` })
      void s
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
        text: `推了 ${r.push.pushed} 条，拉下 ${r.pull.applied} 条${r.pull.removed ? `，删除 ${r.pull.removed} 条` : ''}`,
      })
    })

  // 只有单次拉取，给「只收不发」用
  const pullOnly = () =>
    run('sync', async () => {
      if (target == null) return
      const p = await pullProject(target)
      setMsg({ tone: 'ok', text: `拉下 ${p.applied} 条${p.removed ? `，删除 ${p.removed} 条` : ''}` })
    })

  const pushNow = () =>
    run('sync', async () => {
      if (target == null) return
      const p = await pushProject(target)
      setResult({ push: p, pull: { applied: 0, removed: 0, rev: p.rev } })
      setMsg({ tone: 'ok', text: p.pushed ? `推了 ${p.pushed} 条` : '本机没有待推的改动' })
    })

  const canLogin = !!baseUrl.trim() && /.+@.+/.test(email) && code.trim().length > 0 && busy === ''

  return (
    <div className="space-y-4">
      <PageHeader
        title="同步"
        desc="可选。登录后把这本书推到你自己的服务器，多台机器用同一账号就能对上；不登录时软件仍然只存本机，行为不变。"
        actions={<Badge tone={signed ? 'brand' : 'muted'}>{signed ? '已登录' : '未登录'}</Badge>}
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

      <Section title="账号" desc="邮箱验证码登录，不记密码。token 只放本次会话，关窗口要重登。">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="服务器地址" hint="自建服务端，例如 https://sync.example.com">
            <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…" />
          </Field>
          <Field label="邮箱" hint="只用来收验证码">
            <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </Field>
          <Field label="验证码" hint={devCode ? `开发模式直接给了：${devCode}` : '10 分钟内有效'}>
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 位" inputMode="numeric" />
          </Field>
          <div className="flex items-end gap-2">
            <Btn variant="outline" onClick={sendCode} disabled={!baseUrl.trim() || !/.+@.+/.test(email) || busy !== ''}>
              {busy === 'code' ? '发送中…' : '发送验证码'}
            </Btn>
            <Btn variant="primary" onClick={login} disabled={!canLogin}>
              {busy === 'login' ? '登录中…' : '登录'}
            </Btn>
            {signed && (
              <Btn variant="ghost" onClick={logout}>
                退出登录
              </Btn>
            )}
          </div>
        </div>
      </Section>

      <Section title="同步这本书" desc="先登记（把这本书的 gid 占住），之后每次点同步就是「推自己的改动 + 拉别人的改动」。">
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

