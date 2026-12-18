import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { ID, MaterialKind, MaterialRow, MemberRole } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, PageHeader, Section } from '../components/ui'
import { EntityList, type FieldDef } from '../components/EntityList'
import { can, loadRole } from '../lib/permission'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'

const KINDS: MaterialKind[] = ['桥段', '灵感', '资料']

const materialFields: FieldDef[] = [
  { key: 'title', label: '标题', type: 'text', placeholder: '一句话说清这条是什么' },
  { key: 'kind', label: '类型', type: 'select', options: KINDS },
  { key: 'content', label: '内容 / 用法', type: 'textarea', wide: true, placeholder: '细节、怎么用、用在哪段冲突里' },
  { key: 'chapterRef', label: '引用章（可空）', type: 'chapter', placeholder: '第 12 章' },
  { key: 'tags', label: '标签', type: 'tags', wide: true },
]

/**
 * 素材库：攒下来就能用的东西。编辑即存，不另设保存按钮。
 * 底层复用 EntityList —— 权限门控 / 回收站 / 保存状态 / 失败重试 / 卸载 flush /
 * 撤销删除 / 批量 / 章节号清洗全部继承，不再自己维护一套更弱的防抖。
 */
function MaterialsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [role, setRole] = useState<MemberRole>(() => loadRole())

  useEffect(() => {
    const sync = () => setRole(loadRole())
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  /** 素材是世界观/创作资料：作者 / 编辑可写，运营 / 只读只看（与设定页「改设定」口径一致） */
  const readOnly = !can(role, 'edit')

  const move = async (id: ID, dir: -1 | 1) => {
    if (readOnly) return
    const rows = await db.materials.where('projectId').equals(projectId).toArray()
    const cur = [...rows].sort((a, b) => a.order - b.order)
    const i = cur.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= cur.length) return
    const a = cur[i]
    const b = cur[j]
    try {
      await db.transaction('rw', db.materials, async () => {
        await db.materials.update(a.id!, { order: b.order, updatedAt: now() })
        await db.materials.update(b.id!, { order: a.order, updatedAt: now() })
      })
    } catch (err) {
      noteError(err, 'materials-move')
      toast('顺序没写进本机；再试一次', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="🏷"
        title="素材库"
        desc="攒下来的桥段、灵感、参考资料。先记下来再说，写卡壳时翻得到就够了；标签和引用章方便以后回查。"
        actions={readOnly ? <Badge tone="warn">只读 · {role}</Badge> : undefined}
      />

      <Section title="素材列表" desc="条目即改即存；引用章可以直接跳过去看正文。删除进回收站，7 天内可恢复。">
        <EntityList<MaterialRow>
          table={db.materials}
          projectId={projectId}
          fields={materialFields}
          titleKey="title"
          badge={(r) => <Badge tone="brand">{r.kind}</Badge>}
          addLabel="记一条素材"
          empty="还没有素材。读到好桥段、想到一个点子，先往这里丢一条，标签之后再补。"
          makeDefault={(rows) => ({
            projectId,
            kind: '灵感',
            title: '',
            content: '',
            tags: [],
            chapterRef: null,
            order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1,
            createdAt: now(),
            updatedAt: now(),
          })}
          readOnly={readOnly}
          searchable
          collapsible
          bulk
          onReorder={move}
          cardId={(r) => `material-${r.id}`}
          rowExtra={(r) =>
            r.chapterRef != null ? (
              <Link
                to={`/manuscript?index=${r.chapterRef}`}
                className="mt-2 inline-block text-xs font-medium text-brand underline"
              >
                跳到第 {r.chapterRef} 章 →
              </Link>
            ) : null
          }
        />
      </Section>
    </div>
  )
}

export function MaterialsPage() {
  return (
    <RequireProject>
      <MaterialsInner />
    </RequireProject>
  )
}
