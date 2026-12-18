import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { MemberRole } from '../db/types'
import { EntityList } from '../components/EntityList'
import { RelationEditor } from '../components/RelationEditor'
import { RelationGraph } from '../components/RelationGraph'
import { RequireProject } from '../components/RequireProject'
import { NextStepBar } from '../components/NextStepBar'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { useApp } from '../store/app'
import { charFields } from '../lib/charFields'
import { CHARACTER_ROLES } from '../lib/options'
import { can, loadRole, ROLE_HINT } from '../lib/permission'
import { roleColor } from '../lib/relations'
import { pedigreeStats, pedigreeVerdict, arcOrder } from '../lib/pedigree'
import { sanitizeVolumeRow } from '../lib/volumes'

function CharacterInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const t = now()
  const [role, setRole] = useState<MemberRole>(() => loadRole())
  /** 身份是本机 localStorage：别处切了，这页跟着变，不用刷新 */
  useEffect(() => {
    const sync = () => setRole(loadRole())
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  const canEdit = can(role, 'plan')
  const readOnly = !canEdit

  /** 点一个人只看他那一圈；图上的高亮和下面的关系列表共用这一个状态 */
  const [focusId, setFocusId] = useState<number | null>(null)
  /** 设定页「人物功能位」跳过来时带 ?focus=roles：把功能位那一块顶到眼前，而不是让人自己找 */
  const [params] = useSearchParams()
  const rolesSpot = useRef<HTMLDivElement>(null)
  const wantRoles = params.get('focus') === 'roles'
  useEffect(() => {
    if (!wantRoles) return
    rolesSpot.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [wantRoles])

  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const volumesRaw = useLiveQuery(
    () => db.volumes.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const volumes = (volumesRaw ?? []).map(sanitizeVolumeRow)
  /** 人物 → 所属卷反查：卷卡挂了哪些人物，人物卡就回显哪些卷 */
  const charVolumes = useMemo(() => {
    const m = new Map<number, string[]>()
    for (const v of volumes) {
      for (const cid of Array.isArray(v.characterIds) ? v.characterIds : []) {
        const arr = m.get(Number(cid)) ?? []
        arr.push(`第 ${v.index} 卷`)
        m.set(Number(cid), arr)
      }
    }
    return m
  }, [volumes])
  const ready = characters && relations

  const stats = useMemo(
    () => pedigreeStats(characters ?? [], relations ?? [], volumes.length),
    [characters, relations, volumes.length],
  )
  const verdict = useMemo(() => pedigreeVerdict(stats), [stats])
  const linkedIds = useMemo(() => {
    const set = new Set<number>()
    ;(relations ?? []).forEach((r) => {
      set.add(r.fromId)
      set.add(r.toId)
    })
    return set
  }, [relations])

  const focusName = characters?.find((c) => c.id === focusId)?.name || '这个人'
  const arcs = useMemo(() => arcOrder(characters ?? []), [characters])
  const mainRole = stats.roles.find((r) => r.role === '主角')
  const foeRoles = stats.roles.filter((r) => r.role === '主要对手' || r.role === '终极对手')

  return (
    <div className="space-y-4">
      <PageHeader
        step="❖"
        title="人物谱系"
        desc="谁和谁是什么关系，一眼看清；一条线都没有的那个人，就是写到后半程会被你忘掉的人。人物档案也在这页，设定里不再重复一份。"
      />

      {readOnly && (
        <div role="status" className="rounded-xl border border-warn-line bg-warn-bg px-4 py-2.5 text-xs leading-relaxed text-warn-ink">
          当前身份「{role}」只能查看：能看、能导出，不能改人物和关系。输入框已锁定，新增 / 删除 / 保存都在写库前再拦一次。
          {ROLE_HINT[role]} 要改内容，去设置里把本机身份切回「作者」。
        </div>
      )}

      {/* 体检条：四个数 + 一句结论 + 功能位配额，一屏之内说完这一页的问题 */}
      <div
        ref={rolesSpot}
        className={`rounded-2xl border bg-surface px-4 py-3 shadow-[var(--shadow-stat)] ${
          wantRoles ? 'border-brand/45 ring-1 ring-brand/15' : 'border-line/80'
        }`}
      >
        {wantRoles && (
          <p className="mb-1.5 text-xs leading-relaxed text-brand">
            从设定页「人物功能位」跳过来的：缺的那个功能位在下面配额里标黄，补人就在本页加。
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
          <span>
            人物 <b className="font-semibold tabular-nums text-ink">{stats.total}</b>
          </span>
          <span>
            有连线的{' '}
            <b className={`font-semibold tabular-nums ${stats.linked < stats.total ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.linked}
            </b>
            /{stats.total}
          </span>
          <span>
            三件套齐全{' '}
            <b className={`font-semibold tabular-nums ${stats.threeDone < stats.total ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.threeDone}
            </b>
            /{stats.total}
          </span>
          <span>
            功能位{' '}
            <b className={`font-semibold tabular-nums ${stats.rolesOk < stats.roles.length ? 'text-warn-ink-soft' : 'text-ink'}`}>
              {stats.rolesOk}
            </b>
            /{stats.roles.length}
          </span>
          {stats.hub && stats.hub.count > 0 && (
            <span className="text-ink-soft/85">
              枢纽 {stats.hub.name} · {stats.hub.count} 条
            </span>
          )}
          {stats.issues.length > 0 && <span className="text-danger-ink/85">关系硬伤 {stats.issues.length} 处</span>}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{verdict}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {stats.roles.map((r) => {
            const over = r.count > r.max
            return (
              <span
                key={r.role}
                title={`配额 ${r.label}${over ? ` · 现有 ${r.count} 个，超了` : ''}`}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs tabular-nums ${
                  r.ok ? 'border-line text-ink-soft' : 'border-warn-line-strong bg-warn-bg text-warn-ink-soft'
                }`}
              >
                <i className="h-1.5 w-1.5 rounded-full" style={{ background: roleColor(r.role) }} />
                {r.role}
                {r.count}
                {!r.ok && <span>{over ? `超了 · 要 ${r.label}` : `要 ${r.label}`}</span>}
              </span>
            )
          })}
        </div>
      </div>

      <Section
        title="关系图"
        desc="圆形布局是固定的：每次打开谁都在原位，才记得住。灰虚线的圆点是一条关系都没有的人。悬停或点人，只留他那一圈；虚线是对立 / 竞争，实线是其余。"
      >
        {ready ? (
          <RelationGraph
            characters={characters}
            relations={relations}
            width={760}
            height={340}
            focus={focusId}
            onFocus={(id) => setFocusId((cur) => (cur === id ? null : id))}
          />
        ) : (
          <div className="h-[340px] animate-pulse rounded-xl bg-paper-deep" />
        )}

        {ready && characters.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs text-ink-soft/85">点一个人</span>
            {characters.map((c) => {
              const on = focusId === c.id
              const solo = c.id != null && !linkedIds.has(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setFocusId(on ? null : (c.id ?? null))}
                  aria-pressed={on}
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs transition-[color,background-color,border-color] ${
                    on
                      ? 'border-brand/40 bg-brand/10 font-medium text-brand'
                      : solo
                        ? 'border-dashed border-warn-line-strong text-warn-ink-soft hover:bg-warn-bg'
                        : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: roleColor(c.role) }} />
                  {c.name || '未命名'}
                  {solo && <span className="opacity-70">· 无线</span>}
                </button>
              )
            })}
            {focusId != null && (
              <Btn size="xs" variant="ghost" onClick={() => setFocusId(null)}>
                看全部
              </Btn>
            )}
          </div>
        )}
      </Section>

      <Section
        title="关系"
        desc={
          <>
            同两个人可以先盟友后对立，各记一条；连出来的边会立刻画进上面的图。
            {stats.noChapter > 0 && (
              <span className="text-ink-soft/85"> 还有 {stats.noChapter} 条没记建立章，图上只标类型。</span>
            )}
          </>
        }
        actions={
          focusId != null ? (
            <span className="text-xs text-ink-soft">
              只看 <b className="font-medium text-ink">{focusName}</b> 的关系
            </span>
          ) : undefined
        }
      >
        {ready ? (
          <RelationEditor
            projectId={projectId}
            characters={characters}
            focusId={focusId}
            readOnly={readOnly}
            issues={stats.issues}
            onFixed={() => setFocusId((cur) => cur)}
          />
        ) : (
          <div className="h-24 animate-pulse rounded-xl bg-paper-deep" />
        )}
      </Section>

      <Section
        title="弧线速览"
        desc="按出场章排：谁先上、想要什么、被什么挡住、关系怎么变；没记出场章的排在最后。"
      >
        {arcs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-xs text-ink-soft">
            还没有人物。先在下面建档，这里会按出场章排成一条弧线。
          </div>
        ) : (
          <div className="space-y-2">
            {arcs.map(({ char, firstChapter, onStage, three }) => (
              <div key={char.id} className="rounded-xl border border-line bg-paper/40 p-3">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone={onStage ? 'brand' : 'warn'}>
                    {onStage ? `第 ${firstChapter} 章出场` : '未出场'}
                  </Badge>
                  <span className="font-medium text-ink">{char.name || '未命名'}</span>
                  <Badge>{char.role || '未定功能位'}</Badge>
                  {three.filled < 3 && <span className="text-xs text-warn-ink-soft">三件套缺 {3 - three.filled}</span>}
                </div>
                <div className="grid gap-2 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-xs text-ink-soft">目标</div>
                    <div className="text-ink-soft">{char.want || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-soft">障碍</div>
                    <div className="text-ink-soft">{char.obstacle || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-soft">弧线走向</div>
                    <div className="text-ink-soft">{char.relationCurve || '—'}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section
        title="人物档案"
        desc={
          <>
            每人真正的三项：想要什么、阻碍是什么、和主角的关系变化曲线。这三项写不出，这个人物就是废的。
            {stats.threeMissing.length > 0 && (
              <span className="text-warn-ink-soft">
                {' '}
                还差 {stats.threeMissing.length} 人：
                {stats.threeMissing
                  .slice(0, 4)
                  .map((c) => c.name || '未命名')
                  .join('、')}
                {stats.threeMissing.length > 4 ? ' 等' : ''}
              </span>
            )}
          </>
        }
      >
        <EntityList
          table={db.characters}
          projectId={projectId}
          fields={charFields}
          titleKey="name"
          addLabel="加一个人物"
          makeDefault={() => ({
            projectId,
            name: '',
            aliases: [],
            role: '助力者',
            appearance: '',
            personality: '',
            want: '',
            obstacle: '',
            background: '',
            relationCurve: '',
            catchphrase: '',
            keepsake: '',
            faction: '',
            arc: '',
            firstChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          searchable
          filter={{ key: 'role', label: '功能位', options: CHARACTER_ROLES }}
          collapsible
          readOnly={readOnly}
          badge={(d) => (
            <span className="inline-flex items-center gap-1.5">
              <Badge>{d.role || '未定功能位'}</Badge>
              {(charVolumes.get(Number(d.id)) ?? []).map((label) => (
                <Badge key={label} tone="brand">{label}</Badge>
              ))}
              {!(d.want ?? '').trim() || !(d.obstacle ?? '').trim() || !(d.relationCurve ?? '').trim() ? (
                <span className="text-xs text-warn-ink-soft">三件套没齐</span>
              ) : null}
            </span>
          )}
          empty="先建功能位，再写小传：主角 1 / 每卷主要对手 1 / 终极对手 1 / 助力者 2–3 / 情感线 1–2 / 对照组 1–2。"
          hint="人物建好再去上面连关系 —— 空着的关系图不会自己长边。"
        />
      </Section>

      <NextStepBar
        step="❖ 人物谱系"
        to="/foreshadows"
        nextLabel="✦ 伏笔簿"
        items={[
          { label: '主角 1 个', ok: mainRole?.ok === true },
          { label: '对手两档都有', ok: foeRoles.every((r) => r.ok) },
          { label: '三件套写全', ok: stats.total > 0 && stats.threeMissing.length === 0 },
          { label: '没有孤岛人物', ok: stats.total > 0 && stats.isolated.length === 0 },
        ]}
      />
    </div>
  )
}

export function CharacterPage() {
  return (
    <RequireProject>
      <CharacterInner />
    </RequireProject>
  )
}
