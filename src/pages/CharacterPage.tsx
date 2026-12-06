import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { EntityList } from '../components/EntityList'
import { RelationEditor } from '../components/RelationEditor'
import { RelationGraph } from '../components/RelationGraph'
import { RequireProject } from '../components/RequireProject'
import { Badge, PageHeader, Section } from '../components/ui'
import { useApp } from '../store/app'
import { charFields } from '../lib/charFields'

function CharacterInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const t = now()

  const characters = useLiveQuery(
    () => db.characters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const relations = useLiveQuery(
    () => db.relations.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const ready = characters && relations

  return (
    <div className="space-y-4">
      <PageHeader
        step="❖"
        title="人物谱系"
        desc="谁和谁是什么关系，一眼看清；一条线都没有的那个人，就是写到后半程会被你忘掉的人。人物档案也在这页，④ 设定里不再重复一份。"
      />

      <Section
        title="关系图"
        desc="圆形布局是固定的：每次打开谁都在原位，才记得住。虚线是对立 / 竞争，实线是其余；连线上标着关系类型和建立章。"
      >
        {ready ? (
          <RelationGraph characters={characters} relations={relations} width={760} height={340} />
        ) : (
          <div className="h-[340px] animate-pulse rounded-xl bg-paper-deep" />
        )}
      </Section>

      <Section
        title="关系"
        desc="同两个人可以先盟友后对立，各记一条；连出来的边会立刻画进上面的图。"
      >
        {ready ? (
          <RelationEditor projectId={projectId} characters={characters} />
        ) : (
          <div className="h-24 animate-pulse rounded-xl bg-paper-deep" />
        )}
      </Section>

      <Section title="人物档案" desc="每人真正的三项：想要什么、阻碍是什么、和主角的关系变化曲线。这三项写不出，这个人物就是废的。">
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
            want: '',
            obstacle: '',
            relationCurve: '',
            firstChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => <Badge>{d.role || '未定功能位'}</Badge>}
          empty="先建功能位，再写小传：主角 1 / 每卷主要对手 1 / 终极对手 1 / 助力者 2–3 / 情感线 1–2 / 对照组 1–2。"
          hint="人物建好再去上面连关系 —— 空着的关系图不会自己长边。"
        />
      </Section>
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