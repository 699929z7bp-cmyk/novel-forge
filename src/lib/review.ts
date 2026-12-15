import type { AnnotationRow, MemberRole } from '../db/types'
import { can } from './permission'

export type ReviewState = 'open' | 'resolved'

/** 旧批注没有 status：按未处理算，不能因为字段新就当成已完成 */
export function annotationState(a: Pick<AnnotationRow, 'status'>): ReviewState {
  return a.status === 'resolved' ? 'resolved' : 'open'
}

export function isOpen(a: Pick<AnnotationRow, 'status'>): boolean {
  return annotationState(a) === 'open'
}

/** 评审台只收未处理；同一章按位置排，方便顺着正文往下看 */
export function reviewQueue(rows: AnnotationRow[]): AnnotationRow[] {
  return rows
    .filter(isOpen)
    .slice()
    .sort((a, b) => a.chapterNo - b.chapterNo || a.start - b.start)
}

/** 批注人显示：旧数据没有 author 就写「本机」；有角色时带上角色 */
export function authorLabel(a: Pick<AnnotationRow, 'author' | 'role'>): string {
  const name = a.author?.trim() || '本机'
  return a.role ? `${name} · ${a.role}` : name
}

/** 编辑 / 作者能写评审意见；运营和只读只能看 */
export function canReview(role: MemberRole): boolean {
  return can(role, 'plan')
}
