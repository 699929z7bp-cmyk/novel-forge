import { useMemo, useState } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import { db, now } from '../db/db'
import { toast } from '../lib/toast'
import {
  CHAR_TIERS,
  TIER_DEFS,
  inferTier,
  missingMust,
  missingShould,
  tierNudge,
  tierProgress,
  type CharTier,
} from '../lib/charTiers'
import { charFields } from '../lib/charFields'
import { charLinkSummary, charLinks, clipNote } from '../lib/charLinks'
import { dirLabel } from '../lib/relationSemantics'
import { CHARACTER_ROLES } from '../lib/options'
import { relationTypeOptions } from '../lib/relations'
import { Dialog } from './Dialog'
import { TagInput } from './TagInput'
import { Badge, Btn, Field, Input, ProgressBar, Select, Textarea } from './ui'
import type { FieldDef } from './EntityList'

/** 弹窗里最多顺手挂几条关系：一条都没有才是最该补的，但也不该在这里变成第二个关系区 */
const LINK_MAX = 3

type Link = { toId: number | ''; type: string; note: string }

function blankLink(): Link {
  return { toId: '', type: '盟友', note: '' }
}

/**
 * 人物档案弹窗（0.1.83）。
 *
 * 解决的是「加一个角色」这件事太粗糙：原来的「+ 加一个人物」直接往库里塞一张
 * 14 个空格的卡——小配角看到十个空格会退，主角又只被要求填三项。
 * 现在先选档位（主角 / 配角 / 小配角），弹窗只摆这一档该填的字段，
 * 把「要写多少」在动手之前就说明白；顺手能把和谁的关系一起挂上。
 *
 * 一条设计取舍：**必填项不硬拦保存**。
 * 资深作者的实际顺序是「先占位、后补写」；硬拦只会让人去乱填一个字凑数。
 * 所以缺必填时也存得下，但弹窗底部、卡片头部、体检条三处都会一直显示还差几项。
 */
export function CharacterDialog({
  projectId,
  characters,
  relations,
  factionNames,
  initial,
  readOnly,
  onClose,
  onSaved,
  onGotoRelations,
}: {
  projectId: number
  characters: CharacterRow[]
  relations: RelationRow[]
  factionNames: string[]
  /** 传了就是「编辑档案」，不传是「新建」 */
  initial?: CharacterRow | null
  readOnly?: boolean
  onClose: () => void
  onSaved: (row: CharacterRow) => void
  /** 编辑态的「去关系区改」：把这个人设成关系区焦点再滚过去，弹窗同时关掉 */
  onGotoRelations?: (id: number) => void
}) {
  const editing = initial?.id != null
  const [tier, setTier] = useState<CharTier>(initial ? inferTier(initial) : '配角')
  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({
    ...(initial ?? {}),
    projectId,
    role: initial?.role || '助力者',
    tier: initial ? inferTier(initial) : '配角',
    name: initial?.name ?? '',
    want: initial?.want ?? '',
    obstacle: initial?.obstacle ?? '',
    relationCurve: initial?.relationCurve ?? '',
    arc: initial?.arc ?? '',
    personality: initial?.personality ?? '',
    appearance: initial?.appearance ?? '',
    background: initial?.background ?? '',
    faction: initial?.faction ?? '',
  }))
  const [links, setLinks] = useState<Link[]>([blankLink()])
  const [more, setMore] = useState(false)
  const [saving, setSaving] = useState(false)
  /** 点过一次「创建」之后才标红必填：一进来满屏红边比空格更劝退 */
  const [touched, setTouched] = useState(false)
  /** 只读身份下也让弹窗打开（看），但按钮变「关闭」 */
  const ro = Boolean(readOnly)

  const byKey = useMemo(() => new Map(charFields.map((f) => [f.key, f])), [])
  const def = TIER_DEFS[tier]
  const prog = tierProgress(draft, tier)
  const miss = missingMust(draft, tier)
  const missShould = missingShould(draft, tier)
  const nudge = tierNudge(draft, tier)
  /** 编辑态才有 id：新建时还没有「身上的线」可查 */
  const digest = charLinks(initial?.id, characters, relations)
  const labelOf = (key: string) => byKey.get(key)?.label ?? key

  const patch = (key: string, value: unknown) => setDraft((d) => ({ ...d, [key]: value }))

  const pickTier = (next: CharTier) => {
    setTier(next)
    patch('tier', next)
    // 换档不清空：从「小配角」升成「主角」时，之前填的那句性格还在
  }

  const rows = characters.filter((c) => c.id != null && c.id !== initial?.id)
  const types = relationTypeOptions()

  async function save() {
    if (ro || saving) return
    const name = String(draft.name ?? '').trim()
    if (!name) {
      toast('先给这个人物起个名字 —— 没名字的档案在关系图和正文里都挂不上', 'error')
      document.querySelector<HTMLElement>('[data-field="name"] input')?.focus()
      return
    }
    setTouched(true)
    setSaving(true)
    try {
      const stamp = now()
      const payload = {
        name,
        aliases: Array.isArray(draft.aliases) ? (draft.aliases as string[]) : [],
        role: String(draft.role ?? '助力者'),
        tier,
        want: String(draft.want ?? ''),
        obstacle: String(draft.obstacle ?? ''),
        relationCurve: String(draft.relationCurve ?? ''),
        arc: String(draft.arc ?? ''),
        personality: String(draft.personality ?? ''),
        appearance: String(draft.appearance ?? ''),
        background: String(draft.background ?? ''),
        catchphrase: String(draft.catchphrase ?? ''),
        keepsake: String(draft.keepsake ?? ''),
        faction: String(draft.faction ?? ''),
        firstChapter: draft.firstChapter == null || draft.firstChapter === '' ? null : Number(draft.firstChapter),
        updatedAt: stamp,
      }
      if (editing) {
        await db.characters.update(initial!.id!, payload as never)
        const next = { ...(initial as CharacterRow), ...payload } as CharacterRow
        toast(`已更新「${name}」的档案`, 'ok')
        onSaved(next)
      } else {
        const fresh: CharacterRow = { ...(payload as Omit<CharacterRow, 'id' | 'projectId' | 'createdAt'>), projectId, createdAt: stamp }
        const usable = links.filter((l) => l.toId !== '' && l.toId != null)
        const id = await db.transaction('rw', db.characters, db.relations, async () => {
          const cid = await db.characters.add(fresh as never)
          for (const l of usable.slice(0, LINK_MAX)) {
            await db.relations.add({
              projectId,
              fromId: cid as number,
              toId: Number(l.toId),
              type: l.type || '盟友',
              sinceChapter: null,
              note: l.note,
              createdAt: stamp,
              updatedAt: stamp,
            } as never)
          }
          return cid
        })
        const made = { ...fresh, id: id as number }
        const tail = miss.length ? `· 还差 ${miss.length} 项必填` : ''
        toast(
          usable.length
            ? `已创建「${name}」，挂了 ${usable.length} 条关系${tail}`
            : `已创建「${name}」（${tier}）${tail}`,
          'ok',
        )
        onSaved(made)
      }
      onClose()
    } catch (err) {
      toast(err instanceof Error ? err.message : '存不进去，再试一次', 'error')
    } finally {
      setSaving(false)
    }
  }

  const existingLinkCount = editing
    ? relations.filter((r) => r.fromId === initial!.id || r.toId === initial!.id).length
    : 0

  /** 一个字段一行：宽字段占两格 */
  function control(f: FieldDef) {
    const value = draft[f.key]
    const onChange = (v: unknown) => patch(f.key, v)
    const dis = ro ? { disabled: true } : {}
    switch (f.type) {
      case 'textarea':
        return (
          <Textarea
            grow
            rows={2}
            value={String(value ?? '')}
            placeholder={f.placeholder}
            onChange={(e) => onChange(e.target.value)}
            {...dis}
          />
        )
      case 'tags':
        return (
          <TagInput value={(value as string[]) ?? []} onChange={onChange} disabled={ro} />
        )
      case 'select':
        return (
          <Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} {...dis}>
            <option value="">未选</option>
            {(f.key === 'role' ? CHARACTER_ROLES : f.options)?.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
        )
      case 'faction':
        return (
          <>
            <Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} {...dis}>
              <option value="">未挂靠</option>
              {factionNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
            {factionNames.length === 0 && (
              <span className="mt-1 block text-label leading-relaxed text-ink-soft/85">
                势力表还是空的 —— 先去「设定 › 势力」建一条，这里才有得选。
              </span>
            )}
          </>
        )
      case 'chapter':
        return (
          <Input
            type="number"
            min={1}
            step={1}
            value={value == null || value === '' ? '' : String(value)}
            onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
            {...dis}
          />
        )
      default:
        return (
          <Input
            value={String(value ?? '')}
            placeholder={f.placeholder}
            onChange={(e) => onChange(e.target.value)}
            {...dis}
          />
        )
    }
  }

  /** 必填 + 建议：按定义里的顺序摆，不按字段声明顺序 */
  function block(keys: string[], required: boolean) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {keys.map((key) => {
          const f = byKey.get(key)
          if (!f) return null
          const empty = required && touched && miss.includes(key)
          return (
            <div
              key={key}
              data-field={key}
              className={f.wide || f.type === 'textarea' ? 'col-span-2' : ''}
            >
              <Field
                id={key === 'name' ? 'nf-char-dialog-name' : undefined}
                label={f.label}
                required={required}
                error={empty ? '这一档的必填项，先写一句也行' : undefined}
              >
                {control(f)}
              </Field>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Dialog
      onClose={onClose}
      label={editing ? '编辑人物档案' : '新建人物档案'}
      panelClassName="w-[880px] max-h-[720px] overflow-y-auto rounded-2xl border border-line bg-surface p-0 shadow-[var(--shadow-stat)]"
    >
      <div className="sticky top-0 z-10 rounded-t-2xl border-b border-line bg-surface px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <h2 className="text-title font-semibold tracking-[0.01em] text-ink">
              {editing ? '编辑档案' : '新建人物档案'}
            </h2>
            <p className="mt-0.5 text-small leading-relaxed text-ink-soft">
              先定戏份档位 —— 档位决定这一档要填几项，不必每个路人都写满 14 格。
            </p>
          </div>
          <Btn variant="ghost" size="sm" onClick={onClose} className="ml-auto shrink-0">
            关闭
          </Btn>
        </div>
      </div>

      <div className="px-5 py-4">
        {/* 档位三卡：把「要填多少」写在选之前 */}
        <div data-testid="nf-tier-pick" className="grid grid-cols-3 gap-2">
          {CHAR_TIERS.map((t) => {
            const d = TIER_DEFS[t]
            const on = tier === t
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => pickTier(t)}
                className={`min-h-7 rounded-xl border px-3 py-2.5 text-left transition-[color,background-color,border-color] ${
                  on ? 'border-brand/45 bg-brand/8' : 'border-line bg-paper-deep/30 hover:border-ink-soft/60'
                }`}
              >
                <div className="flex items-baseline gap-2">
                  <span className={`text-body font-semibold ${on ? 'text-brand' : 'text-ink'}`}>{t}</span>
                  <span className="ml-auto text-label tabular-nums text-ink-soft">
                    必填 {d.must.length} 项
                  </span>
                </div>
                <p className="mt-1 text-small leading-snug text-ink-soft">{d.words}</p>
                <p className="mt-1 line-clamp-2 text-label leading-snug text-ink-soft/85">{d.who}</p>
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg bg-paper-deep/40 px-3 py-2 text-small">
          <span className="text-ink-soft">
            这一档必填{' '}
            <b className="tabular-nums text-ink">
              {prog.done}/{prog.total}
            </b>
          </span>
          {miss.length > 0 && (
            <span data-testid="nf-tier-miss" className="text-warn-ink-soft">
              还差：{miss.map(labelOf).join('、')}
            </span>
          )}
          {miss.length === 0 && missShould.length > 0 && (
            <span className="text-ink-soft/85">必填齐了，建议再补 {missShould.length} 项（{missShould.map(labelOf).join('、')}）</span>
          )}
          {miss.length === 0 && missShould.length === 0 && <span className="text-brand">这一档的项都齐了</span>}
          {nudge && (
            <span data-testid="nf-tier-nudge" className="basis-full leading-relaxed text-warn-ink-soft/85">
              {nudge}
            </span>
          )}
        </div>

        <div className="mt-4 space-y-4">
          {block(def.must, true)}
          {block(def.should, false)}
        </div>

        {/* 选填：默认收起，小配角不该被八个空格劝退 */}
        <div className="mt-4">
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
            className="min-h-7 flex w-full items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-left text-small text-ink-soft transition-colors hover:border-ink-soft/60 hover:text-ink"
          >
            <span className="font-medium">{more ? '收起' : '更多字段'}</span>
            <span className="text-ink-soft/85">{def.may.length} 项 · 这一档可以不填</span>
            <span className="ml-auto">{more ? '−' : '+'}</span>
          </button>
          {more && <div className="mt-3">{block(def.may, false)}</div>}
        </div>

        {/* 关系：新建时顺手挂，编辑时只报数 */}
        <div className="mt-5 rounded-xl border border-line bg-paper-deep/25 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-body font-semibold text-ink">和谁有关系</h3>
            <Badge>{editing ? `已有 ${existingLinkCount} 条` : '可跳过'}</Badge>
            {/* 入口放在标题行：这一块在弹窗底部，按钮放正文里会被底部固定条压住 */}
            {editing && onGotoRelations && !ro && (
              <Btn
                size="sm"
                variant="ghost"
                className="ml-auto shrink-0"
                onClick={() => onGotoRelations(initial!.id!)}
              >
                {digest.total === 0 ? '去挂一条' : '去关系区改'}
              </Btn>
            )}
          </div>
          {editing ? (
            digest.total === 0 ? (
              <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
                这个人一条线都没有 —— 谱系图上他会被画成一个灰点（孤岛）。挂一条不费事，图上立刻就连起来。
              </p>
            ) : (
              <>
                <p data-testid="nf-link-summary" className="mt-1.5 text-small text-ink-soft">
                  {charLinkSummary(digest)}
                </p>
                <ul className="mt-2 space-y-1.5">
                  {digest.items.slice(0, 6).map((x) => (
                    <li
                      key={`${x.id}-${x.dir}-${x.otherId}`}
                      data-testid="nf-link-row"
                      className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg bg-surface/70 px-2 py-1 text-small"
                    >
                      <span className="font-medium text-ink">
                        {x.dir === 'out' ? `他 → ${x.otherName}` : `${x.otherName} → 他`}
                      </span>
                      <Badge>{x.type}</Badge>
                      {/* 有向的那半句自动补上：师徒 / 上下级 / 暗恋 才不会读反 */}
                      <span data-testid="nf-link-dir" className="text-ink-soft/85">
                        {dirLabel(x.type, x.dir, x.otherName)}
                      </span>
                      {x.sinceChapter != null && (
                        <span className="tabular-nums text-ink-soft/85">第 {x.sinceChapter} 章起</span>
                      )}
                      {x.note && <span className="text-ink-soft/85">{clipNote(x.note)}</span>}
                    </li>
                  ))}
                  {digest.total > 6 && (
                    <li className="text-small text-ink-soft/85">还有 {digest.total - 6} 条，关系区里看全部</li>
                  )}
                </ul>
              </>
            )
          ) : rows.length === 0 ? (
            <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
              这是第一个人。等他建好以后，第二个人就能在这里直接挂上「盟友 / 对立 / 师徒」。
            </p>
          ) : (
            <>
              <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
                挑一个已有的人 + 关系 + 一句话说明。不挂也能建，之后在关系区补。
              </p>
              <div className="mt-2 space-y-2">
                {links.map((l, i) => (
                  <div key={i} className="grid grid-cols-[1.1fr_0.8fr_1.6fr_auto] gap-2">
                    <Select
                      aria-label={`第 ${i + 1} 条关系的对象`}
                      value={l.toId === '' ? '' : String(l.toId)}
                      onChange={(e) =>
                        setLinks((prev) =>
                          prev.map((x, j) => (j === i ? { ...x, toId: e.target.value === '' ? '' : Number(e.target.value) } : x)),
                        )
                      }
                    >
                      <option value="">选一个人</option>
                      {rows.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name || '未命名'}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label={`第 ${i + 1} 条关系的类型`}
                      value={l.type}
                      onChange={(e) => setLinks((prev) => prev.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}
                    >
                      {types.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </Select>
                    <Input
                      aria-label={`第 ${i + 1} 条关系的一句话`}
                      value={l.note}
                      placeholder="一句话：怎么认识 / 后来怎么变"
                      onChange={(e) => setLinks((prev) => prev.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
                    />
                    <Btn
                      variant="ghost"
                      size="sm"
                      disabled={links.length === 1}
                      onClick={() => setLinks((prev) => prev.filter((_, j) => j !== i))}
                    >
                      删
                    </Btn>
                  </div>
                ))}
              </div>
              {links.length < LINK_MAX && (
                <Btn variant="ghost" size="sm" className="mt-2" onClick={() => setLinks((prev) => [...prev, blankLink()])}>
                  + 再加一条
                </Btn>
              )}
            </>
          )}
        </div>
      </div>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-b-2xl border-t border-line bg-surface px-5 py-3">
        <div className="min-w-40 flex-1">
          <ProgressBar value={prog.total === 0 ? 100 : (prog.done / prog.total) * 100} />
          <p className="mt-1 text-label text-ink-soft">
            {/* 0.5.4（批次 E · D9）：数字在上面「这一档必填 N/N」已经写过一次，
                这里只留「能不能先存」这件事 */}
            {prog.done < prog.total ? `还差 ${prog.total - prog.done} 项也能先存，卡片上会一直提醒` : '这一档必填都齐了'}
          </p>
        </div>
        {ro ? (
          <Btn variant="outline" onClick={onClose}>
            关闭
          </Btn>
        ) : (
          <>
            <Btn variant="ghost" onClick={onClose}>
              取消
            </Btn>
            <Btn variant="primary" onClick={() => void save()} disabled={saving}>
              {saving ? '正在存…' : editing ? '保存档案' : `创建「${String(draft.name ?? '').trim() || '这个人物'}」`}
            </Btn>
          </>
        )}
      </div>
    </Dialog>
  )
}
