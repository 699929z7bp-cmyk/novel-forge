import { useEffect, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { DirectionProfile } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { PageSkeleton, Badge, EmptyHint, Field, Input, PageHeader, Section, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { AiCandidates } from '../components/AiCandidates'
import { useDraft } from '../hooks/useDraft'
import { useApp } from '../store/app'
import { HOOK_TYPES, PLEASURE_TYPES, POVS, STRUCTURES, STYLES, TONES, type ChoiceDef } from '../lib/options'
import { composeOneLine, directionIssues, directionProgress } from '../lib/direction'

function ChoiceRow({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string
  hint?: string
  options: readonly (ChoiceDef | string)[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-xs font-medium">{label}</span>
        {hint && <span className="text-[10px] text-ink-soft/70">{hint}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const v = typeof o === 'string' ? o : o.value
          const desc = typeof o === 'string' ? '' : o.desc
          const on = value === v
          return (
            <button
              key={v}
              onClick={() => onChange(on ? '' : v)}
              title={desc}
              className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                on
                  ? 'border-brand bg-brand/8 text-brand ring-1 ring-brand/20'
                  : 'border-line bg-surface text-ink-soft hover:border-ink-soft/40 hover:text-ink'
              }`}
            >
              <span className={on ? 'font-medium' : ''}>{v}</span>
              {desc && <span className="mt-0.5 block text-[10px] leading-snug text-ink-soft/70">{desc}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function DirectionInner() {
  const projectId = useApp((s) => s.currentProjectId)!

  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  const chapters = useLiveQuery(() => db.chapters.where('projectId').equals(projectId).toArray(), [projectId])
  const characters = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const direction = useLiveQuery(() => db.direction.get(projectId), [projectId])

  const { draft: dir, patch } = useDraft<DirectionProfile>(direction, (p) =>
    db.direction.update(projectId, { ...p, updatedAt: now() }),
  )

  useEffect(() => {
    db.direction.get(projectId).then((d) => {
      if (!d) {
        db.direction.put({
          projectId,
          pov: '',
          structure: '',
          tone: '',
          style: '',
          mainPleasure: '',
          mainHook: '',
          likeWhat: '',
          different: '',
          oneLine: '',
          discipline: ['', '', ''],
          note: '',
          updatedAt: now(),
        })
      }
    })
  }, [projectId])

  const issues = useMemo(
    () => (dir && project && chapters && characters ? directionIssues(dir, project, chapters, characters) : []),
    [dir, project, chapters, characters],
  )
  const progress = useMemo(() => directionProgress(dir), [dir])

  if (!project || !chapters || !characters || !dir) {
    return <PageSkeleton main="h-64" rows={2} />
  }

  const oneLine = composeOneLine(dir)
  const reds = issues.filter((i) => i.level === 'red')
  const yellows = issues.filter((i) => i.level === 'yellow')

  return (
    <div className="space-y-4">
      <PageHeader
        step="③"
        title="创作方向"
        desc="这一页只做一件事：把「怎么写」定死。视角、结构、基调、爽点、钩子一旦定了，后面的设定和大纲都要按它来——方向不定，写到 30 章一定会漂。"
        actions={
          <Badge tone={progress.done === progress.total ? 'brand' : 'neutral'}>
            完成度 {progress.done}/{progress.total}
          </Badge>
        }
      />

      <Section
        title="一致性检查"
        desc="机器能查的部分：方向和已经写下的东西对不上，或者方向自相矛盾。"
        actions={
          <span className="text-[10px] text-ink-soft">
            {reds.length} 红 · {yellows.length} 黄
          </span>
        }
      >
        {issues.length === 0 ? (
          <EmptyHint>
            {progress.done === 0
              ? '还没填。先把下面六个维度和定位公式填完，这里才会开始查。'
              : '没有发现矛盾：方向和你写下的细纲、人物、频道约束是一致的。'}
          </EmptyHint>
        ) : (
          <div className="space-y-2">
            {issues.map((i) => (
              <div
                key={i.key}
                className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                  i.level === 'red' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={i.level === 'red' ? 'danger' : 'warn'}>{i.level === 'red' ? '矛盾' : '注意'}</Badge>
                  <span className="font-medium">{i.title}</span>
                  {i.to && (
                    <a href={`#${i.to}`} className="ml-auto underline decoration-current/30 underline-offset-2">
                      去处理 →
                    </a>
                  )}
                </div>
                <p className="mt-1 opacity-80">{i.detail}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="六个维度" desc="点一下选中，再点一下取消。空着比选错好——空着这里会提示你还没定。">
        <div className="grid gap-5 lg:grid-cols-2">
          <ChoiceRow label="叙事视角" options={POVS} value={dir.pov} onChange={(pov) => patch({ pov })} />
          <ChoiceRow label="结构" options={STRUCTURES} value={dir.structure} onChange={(structure) => patch({ structure })} />
          <ChoiceRow label="情绪基调" options={TONES} value={dir.tone} onChange={(tone) => patch({ tone })} />
          <ChoiceRow label="文风" options={STYLES} value={dir.style} onChange={(style) => patch({ style })} />
          <ChoiceRow
            label="主线爽点"
            hint="读者为什么追更"
            options={PLEASURE_TYPES}
            value={dir.mainPleasure}
            onChange={(mainPleasure) => patch({ mainPleasure })}
          />
          <ChoiceRow
            label="钩子偏好"
            hint="你最擅长用哪种收尾"
            options={HOOK_TYPES}
            value={dir.mainHook}
            onChange={(mainHook) => patch({ mainHook })}
          />
        </div>
      </Section>

      <Section title="定位公式" desc="填两格，第三格自动拼。这一句是你以后跟编辑、跟读者解释这本书时唯一要说的话。">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="像什么" hint="可对标的具体作品或类型">
            <Input
              value={dir.likeWhat}
              placeholder="像《我在规则怪谈里当物业》这种规则流日常"
              onChange={(e) => patch({ likeWhat: e.target.value })}
            />
          </Field>
          <Field label="哪里不一样" hint="必须是读者在乎的差别">
            <Input
              value={dir.different}
              placeholder="但主角靠业主满意度 KPI 存活，不是靠打怪"
              onChange={(e) => patch({ different: e.target.value })}
            />
          </Field>
        </div>

        <AiCandidates
          label="出几个「哪里不一样」"
          task="这本书要跟同类拉开差别。给出「哪里不一样」的候选，每一条都是一个具体变量（换个视角、换个代价、换个爽点来源等），不要形容词。"
          count={4}
          context={() =>
            [
              `书名：${project.title}`,
              `题材：${project.genreGroup} / ${project.subGenres.join('、')}`,
              `标签：${project.tags.join('、')}`,
              `频道：${project.channel}`,
              `卖点：${project.pitch || '（未填）'}`,
              `像什么：${dir.likeWhat || '（未填）'}`,
              dir.different ? `现在的答案：${dir.different}（可以更好）` : '',
            ]
              .filter(Boolean)
              .join('\n')
          }
          onAdopt={(text) => patch({ different: text })}
        />

        <div className="mt-4 rounded-lg border border-line bg-paper/60 p-4">
          <div className="text-[10px] text-ink-soft">一句话定位{dir.oneLine.trim() ? '（手写）' : '（自动拼接）'}</div>
          <div className="mt-1 font-serif text-sm leading-relaxed">
            {oneLine || <span className="text-ink-soft/60">还没填够两格。</span>}
          </div>
        </div>

        <div className="mt-3">
          <Field label="手动覆盖（可选）" hint="自动拼的那句不够好用就自己写一句，留空则用公式。">
            <Input
              value={dir.oneLine}
              placeholder="一句话说完这本书：谁、在什么处境、靠什么、图什么"
              onChange={(e) => patch({ oneLine: e.target.value })}
            />
          </Field>
        </div>
      </Section>

      <Section title="写作纪律" desc="写「我不写什么」。方向是油门，纪律是刹车，只有油门的小说写到中期必崩。">
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-center text-[11px] text-ink-soft/60">{i + 1}</span>
              <Input
                value={dir.discipline[i] ?? ''}
                placeholder={
                  i === 0
                    ? '不写超过 300 字的设定说明文'
                    : i === 1
                      ? '不让主角连续两章被动挨打'
                      : '不为了让读者爽而让反派降智'
                }
                onChange={(e) => {
                  const next = [...dir.discipline]
                  next[i] = e.target.value
                  patch({ discipline: next })
                }}
              />
            </div>
          ))}
        </div>
        <div className="mt-4">
          <Field label="备注">
            <Textarea rows={2} value={dir.note} onChange={(e) => patch({ note: e.target.value })} />
          </Field>
        </div>
      </Section>

      <div className="rounded-xl border border-line bg-surface p-4 text-[11px] leading-relaxed text-ink-soft">
        <div className="mb-1.5 text-xs font-semibold text-ink">为什么方向要单独一页</div>
        <p>· 它约束后面的三件事：④ 设定该细到什么程度、⑤ 大纲分几卷、⑥ 细纲每章配什么爽点。</p>
        <p>· 它是唯一能被「事后验证」的东西：细纲里爽点分布和这里对不上，就是漂了。</p>
        <p>· 它不进正文，也不生成任何文字——这一页只记录你的判断。</p>
      </div>

      <NextStepBar
        step="③ 方向"
        done={progress.done}
        total={progress.total}
        to="/setting"
        nextLabel="④ 设定"
        note={
          reds.length > 0
            ? `方向定了，但和已有内容还有 ${reds.length} 处红线 —— 先看上面的检查再去写设定。`
            : '视角、结构、基调、爽点、钩子、定位都定了。④ 的设定要按这个尺子来，别另起一套。'
        }
      />
    </div>
  )
}

export function DirectionPage() {
  return (
    <RequireProject>
      <DirectionInner />
    </RequireProject>
  )
}
