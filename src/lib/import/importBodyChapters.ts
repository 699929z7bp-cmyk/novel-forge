import { db, now } from '../../db/db'
import { newGid } from '../../db/gid'
import type { ChapterRow, ID } from '../../db/types'
import { chapterWordsFallback } from '../volumes'
import { seedOutbox } from '../sync'
import type { ImportedChapter } from './bodyImport'

/**
 * 把解析出的章节追加进已有项目（阶段 D 26）。
 * 只追加、不覆盖：已有章号往后排，绝不改一本已经写好的书。
 */
export async function importBodyChapters(
  projectId: ID,
  chapters: ImportedChapter[],
): Promise<{ added: number; fromIndex: number }> {
  const project = await db.projects.get(projectId)
  if (!project) throw new Error('找不到这本书')
  if (!chapters.length) return { added: 0, fromIndex: 0 }

  const at = now()
  const rows: ChapterRow[] = await db.transaction('rw', db.chapters, async () => {
    const existing = await db.chapters.where('projectId').equals(projectId).toArray()
    let index = existing.reduce((m, c) => (c.index > m ? c.index : m), 0)
    const wordTarget = chapterWordsFallback(project.chapterWords ?? 0)
    const out: ChapterRow[] = chapters.map((ch) => ({
      gid: newGid(),
      projectId,
      index: ++index,
      title: ch.title.slice(0, 80),
      goal: '',
      conflict: '',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget,
      content: ch.content,
      status: 'draft',
      storyDay: null,
      createdAt: at,
      updatedAt: at,
    }))
    await db.chapters.bulkAdd(out)
    return out
  })
  // 新章要跟上云端：补 outbox（seedOutbox 幂等，只补缺的）
  await seedOutbox(projectId)
  return { added: rows.length, fromIndex: rows[0].index }
}
