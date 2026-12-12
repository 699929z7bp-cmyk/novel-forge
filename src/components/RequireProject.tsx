import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useApp } from '../store/app'
import { EmptyHint } from './ui'

export function RequireProject({ children }: { children: ReactNode }) {
  const id = useApp((s) => s.currentProjectId)
  const project = useLiveQuery(() => (id ? db.projects.get(id) : undefined), [id])
  /** 刚切书时查询会先给 undefined，别把它当成「书没了」闪一下空态 */
  const [waited, setWaited] = useState(false)

  useEffect(() => {
    setWaited(false)
    if (!id) return
    const t = window.setTimeout(() => setWaited(true), 800)
    return () => window.clearTimeout(t)
  }, [id])

  if (!id) {
    return (
      <EmptyHint>
        还没有选择项目。
        <Link to="/projects" className="ml-1 font-medium text-brand underline">
          去项目库选一本
        </Link>
      </EmptyHint>
    )
  }

  const deleted = project?.deletedAt != null
  const missing = waited && (!project || project.id !== id)

  if (deleted || missing) {
    return (
      <EmptyHint>
        {deleted ? '这本书在回收站里，先恢复才能继续写。' : '这本书不存在，可能已经在别处被删掉了。'}
        <Link to="/projects" className="ml-1 font-medium text-brand underline">
          去项目库看看
        </Link>
      </EmptyHint>
    )
  }

  return <>{children}</>
}