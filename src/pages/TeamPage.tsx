import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { AnnotationRow, MemberRole, MemberRow } from '../db/types'
import { Badge, Btn, EmptyHint, Field, Input, PageHeader, Section, Select } from '../components/ui'
import { CAP_CN, ROLE_HINT, can, roleCeiling, roleViewNote, saveRole, serverRoleLabel, type Capability } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { authorLabel, reviewQueue } from '../lib/review'
import { loadPlan, planOf, seatRoom } from '../lib/license'
import { useApp } from '../store/app'
import { acceptInvite, createInvite, linkProject, readSettings } from '../lib/sync'
import { toast } from '../lib/toast'

const ROLES: MemberRole[] = ['作者', '编辑', '运营', '只读']
const CAPS: Capability[] = ['edit', 'plan', 'ops', 'export', 'invite', 'deleteBook']

/** 可折叠区块：协作者名单与权限矩阵默认收起，评审路径优先 */
function FoldBlock({ title, summary, defaultOpen = false, children }: {
  title: string
  summary?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-xl border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="min-h-7 flex w-full items-center gap-2 px-4 py-3 text-left"
      >
        <span className={`text-ink-soft/85 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>▸</span>
        <span className="text-h3 font-semibold text-ink">{title}</span>
        {summary && <span className="ml-auto text-small text-ink-soft">{summary}</span>}
      </button>
      {open && <div className="border-t border-line px-4 py-3">{children}</div>}
    </div>
  )
}

export function TeamPage() {
  const { currentProjectId, setCurrentProject } = useApp()
  const members: MemberRow[] =
    useLiveQuery(
      async () =>
        currentProjectId ? await db.members.where('projectId').equals(currentProjectId).sortBy('createdAt') : [],
      [currentProjectId],
    ) ?? []
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [role, setRole] = useState<MemberRole>('编辑')
  const me = useRole()
  const ceiling = roleCeiling()
  /** 评审收件箱：全书未处理的批注，按章号排，直接从这里进正文 */
  const annotations: AnnotationRow[] =
    useLiveQuery(
      async () => (currentProjectId ? await db.annotations.where('projectId').equals(currentProjectId).toArray() : []),
      [currentProjectId],
    ) ?? []
  const queue = reviewQueue(annotations)
  const plan = loadPlan()
  const project = useLiveQuery(async () => (currentProjectId ? await db.projects.get(currentProjectId) : undefined), [currentProjectId])
  const signed = !!readSettings()?.token
  const [invRole, setInvRole] = useState<'editor' | 'reader'>('editor')
  const [invite, setInvite] = useState<{ code: string; role: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  const fail = (e: unknown) => toast(e instanceof Error ? e.message : '操作失败，稍后再试', 'error')

  const makeInvite = async () => {
    if (!project?.gid) return
    setBusy(true)
    try {
      const r = await createInvite(project.gid, invRole)
      setInvite({ code: r.code, role: r.role })
      toast('邀请码已生成，7 天内有效', 'ok')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async () => {
    if (!invite) return
    try {
      await navigator.clipboard.writeText(invite.code)
      toast('邀请码已复制', 'ok')
    } catch {
      toast('复制失败，手动选中这串码', 'error')
    }
  }

  const join = async () => {
    if (!code.trim()) return
    setBusy(true)
    try {
      const r = await acceptInvite(code)
      setCurrentProject(r.projectId)
      setCode('')
      toast(`已加入《${r.title}》· 拉下 ${r.applied} 行`, 'ok')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const linkNow = async () => {
    if (!currentProjectId) return
    setBusy(true)
    try {
      const r = await linkProject(currentProjectId)
      toast(r.created ? '已在云端建好书目，内容会自动推上去' : '云端已有这本书，去设置 · 同步对一次就好', 'ok')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const room = seatRoom(plan, members.length)

  const add = async () => {
    if (!currentProjectId || !name.trim()) return
    await db.members.add({
      projectId: currentProjectId,
      name: name.trim(),
      contact: contact.trim(),
      role,
      createdAt: now(),
      updatedAt: now(),
    })
    setName('')
    setContact('')
  }

  const resolve = async (a: AnnotationRow) => {
    if (!can(me, 'plan')) {
      toast(`当前身份「${me}」不能处理评审意见`, 'error')
      return
    }
    await db.annotations.update(a.id!, { status: 'resolved', resolvedAt: now(), updatedAt: now() })
    toast('已标记处理', 'ok')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◍"
        title="协作与权限"
        desc="先定角色，再谈协作。角色决定「能改什么」，不是一个装饰标签；名单是本机台账，真正的共享仍靠云端项目授权。"
        actions={<Badge tone="muted">{planOf(plan).name} · 席位 {members.length}/{planOf(plan).seats}</Badge>}
      />

      {me === '只读' && (
        <div className="rounded-xl border border-warn-line-strong bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink">
          {ceiling.ceiling === '只读'
            ? '云端把这本书标成了「只读」：你在本机切什么身份都改不了它，只能看和导出。'
            : '当前本机身份是「只读」：选题页的写入会被拦下并提示，正文页请只导出、不要改稿。'}
        </div>
      )}

      {/* 评审路径优先：处理批注是来这一页最要做的事，放最上面 */}
      <Section
        title="评审收件箱"
        desc="批注是评审意见，不是装饰。这里只列未处理的，按章号排；点「去处理」会直接打开那一章的批注面板，处理完可返回这里。"
        actions={<Badge tone={queue.length ? 'warn' : 'muted'}>{queue.length} 条待处理</Badge>}
      >
        {queue.length === 0 ? (
          <EmptyHint>没有待处理的批注。编辑在正文里圈段写的意见会出现在这里。</EmptyHint>
        ) : (
          <ul className="divide-y divide-line/60">
            {queue.slice(0, 20).map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2 text-small">
                    <span className="font-medium text-ink">第 {a.chapterNo} 章</span>
                    <span className="text-ink-soft/85">{authorLabel(a)}</span>
                    <span className="text-ink-soft/85">「{a.anchor.slice(0, 16)}」</span>
                  </div>
                  <p className="mt-1 text-small leading-relaxed text-ink">{a.body}</p>
                  {a.reply && (
                    <p className="mt-1 text-small leading-relaxed text-ink-soft">
                      {a.replyBy || '本机'} 回复：{a.reply}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void resolve(a)}
                    className="min-h-7 rounded-md border border-line/70 px-2 py-1 text-small text-ink-soft hover:border-brand/45 hover:text-brand"
                  >
                    标为已处理
                  </button>
                  <Link
                    to={`/manuscript?index=${a.chapterNo}&ann=${a.id}`}
                    className="rounded-md bg-brand px-2.5 py-1 text-small font-medium text-paper"
                  >
                    去处理
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="我的身份"
        desc="本机切的是「视角」（只决定这台机器显示成谁）；真实权限由云端角色决定，上传按真实权限判。"
      >
        <div className="grid gap-3 grid-cols-[200px_1fr]">
          <Field label="本机视角">
            <Select
              value={me}
              disabled={ceiling.ceiling === '只读'}
              onChange={(e) => saveRole(e.target.value as MemberRole)}
            >
              {ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </Field>
          <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2 text-small leading-relaxed text-ink-soft">
            <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-ink">云端真实角色：{serverRoleLabel(ceiling.remote)}</span>
              <span className="text-ink-soft/85">本机视角：{me}</span>
            </div>
            <div>{ROLE_HINT[me]}</div>
            <div className="mt-1 block text-warn-ink">{roleViewNote()}</div>
            {ceiling.ceiling === '只读' && (
              <span className="mt-1 block text-warn-ink">这本书在云端是只读角色，身份由服务端决定，本机不能切换。</span>
            )}
          </div>
        </div>
      </Section>

      <FoldBlock
        title="协作者"
        summary={room < 0 ? `超出套餐席位 ${-room} 个` : `还能加 ${room} 个席位`}
      >
        {!currentProjectId ? (
          <EmptyHint>
            先去<Link to="/projects" className="mx-1 text-brand hover:underline">项目库</Link>选一本书，再邀请协作者。
          </EmptyHint>
        ) : (
          <>
            <div className="grid gap-3 grid-cols-[1fr_1fr_140px_auto] items-end">
              <Field label="名字">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="老王 / 责编小李" maxLength={20} />
              </Field>
              <Field label="联系方式（选填）">
                <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="微信 / 邮箱，只作备注" />
              </Field>
              <Field label="角色">
                <Select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
                  {ROLES.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </Select>
              </Field>
              <Btn variant="primary" className="h-9" onClick={() => void add()} disabled={!name.trim() || room <= 0}>
                加人
              </Btn>
            </div>

            <div className="mt-3 space-y-1.5">
              {members.length === 0 && (
                <p className="px-1 py-2 text-small leading-relaxed text-ink-soft/85">
                  还没有协作者。单人写不需要这一页；有责编、有运营时再加 —— 名字只是备注，只存本机。
                </p>
              )}
              {members.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge tone={m.role === '作者' ? 'brand' : 'muted'}>{m.role}</Badge>
                    <span className="truncate text-small font-medium text-ink">{m.name}</span>
                    {m.contact && <span className="truncate text-small text-ink-soft/85">{m.contact}</span>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select
                      compact
                      aria-label="成员角色"
                      className="h-7 rounded-md border border-line bg-surface px-1.5 text-small text-ink-soft"
                      value={m.role}
                      onChange={(e) => void db.members.update(m.id!, { role: e.target.value as MemberRole, updatedAt: now() })}
                    >
                      {ROLES.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      onClick={() => void db.members.delete(m.id!)}
                      className="inline-flex h-7 items-center rounded-md px-1.5 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink"
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </FoldBlock>

        <Section
          title="云端协作（邀请码）"
          desc="同一本书两个人写：所有者生成一次性邀请码，对方在自己的工作台凭码加入，之后两边的改动互相拉取。"
        >
          {!signed ? (
            <p className="text-small leading-relaxed text-ink-soft">
              还没登录。邀请码要连云端，先
              <Link to="/settings" className="mx-1 text-brand hover:underline">去设置里登录</Link>
              ，再把这本书推上云。
            </p>
          ) : !project?.gid ? (
            <div className="space-y-2 text-small leading-relaxed text-ink-soft">
              <p>这本书还没上云。先到设置 · 同步点一次「立即对齐」，或在这里把云端条目建好，再来生成邀请码。</p>
              <Btn onClick={() => void linkNow()} disabled={busy || !currentProjectId}>
                {busy ? '处理中…' : '把这本书记到云端'}
              </Btn>
            </div>
          ) : (
            <>
              <div className="grid gap-3 grid-cols-[1fr_auto] items-end">
                <Field label="对方能做什么" hint="编辑：能改正文与设定；只读：只能看和导出">
                  <Select value={invRole} onChange={(e) => setInvRole(e.target.value as 'editor' | 'reader')}>
                    <option value="editor">编辑 · 能改稿</option>
                    <option value="reader">只读 · 只能看</option>
                  </Select>
                </Field>
                <Btn variant="primary" className="h-9" onClick={() => void makeInvite()} disabled={busy}>
                  {busy ? '生成中…' : '生成邀请码'}
                </Btn>
              </div>

              {invite && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2">
                  <span className="text-small text-ink-soft">邀请码</span>
                  <code className="rounded bg-surface px-2 py-1 font-mono text-sm tracking-widest text-ink">{invite.code}</code>
                  <Badge tone="brand">{invite.role === 'editor' ? '编辑' : '只读'}</Badge>
                  <Btn onClick={() => void copyCode()}>复制</Btn>
                  <span className="text-small text-ink-soft/85">7 天内有效，用一次作废</span>
                </div>
              )}

              <div className="mt-4 border-t border-line/60 pt-3">
                <div className="grid gap-3 grid-cols-[1fr_auto] items-end">
                  <Field label="有别人的邀请码？" hint="填 8 位码，把这本云端书连同正文拉到本机">
                    <Input
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="例如 K7QM2XPD"
                      maxLength={12}
                    />
                  </Field>
                  <Btn className="h-9" onClick={() => void join()} disabled={busy || !code.trim()}>
                    {busy ? '加入中…' : '加入这本书'}
                  </Btn>
                </div>
              </div>
            </>
          )}
        </Section>
      <FoldBlock title="权限矩阵" summary="谁改什么，一张表看清">
        <p className="mb-2 text-small leading-relaxed text-ink-soft/85">
          同一张表既是说明，也是拦截依据；改矩阵要连写库一起改，别只改文案。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-small">
            <thead>
              <tr className="text-left text-ink-soft/85">
                <th className="border-b border-line py-1.5 pr-3 font-medium">能力</th>
                {ROLES.map((r) => (
                  <th key={r} className="border-b border-line px-2 py-1.5 text-center font-medium">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAPS.map((cap) => (
                <tr key={cap}>
                  <td className="border-b border-line/60 py-1.5 pr-3 text-ink">{CAP_CN[cap]}</td>
                  {ROLES.map((r) => (
                    <td key={r} className="border-b border-line/60 px-2 py-1.5 text-center">
                      {can(r, cap) ? <span className="text-brand">✓</span> : <span className="text-ink-soft/60">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          「只读」是唯一会真的拦住写入的角色：选题页保存前会按矩阵校验，拦下时给一句人话提示，不会静默丢改动。
        </p>
      </FoldBlock>
    </div>
  )
}