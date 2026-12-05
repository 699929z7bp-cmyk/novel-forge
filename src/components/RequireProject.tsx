import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../store/app'
import { EmptyHint } from './ui'

export function RequireProject({ children }: { children: ReactNode }) {
  const id = useApp((s) => s.currentProjectId)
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
  return <>{children}</>
}
