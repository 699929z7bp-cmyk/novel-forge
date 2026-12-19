import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { Project } from '../db/types'
import { Dialog } from './Dialog'
import { Btn, Field } from './ui'
import { toast } from '../lib/toast'
import { parseDocx, parseEpub, parsePlainText, type ImportedChapter } from '../lib/import/bodyImport'
import { importBodyChapters } from '../lib/import/importBodyChapters'

/**
 * Word / EPUB / TXT 正文反向导入（阶段 D 26）。
 *
 * 只追加到选中的书，不改已有章。先解析预览章数，再让人确认——
 * 导错书、导错文件在这种两步确认下都能拦住。
 */
export function BodyImportDialog({ onClose }: { onClose: () => void }) {
  const projects = useLiveQuery(() => db.projects.toArray(), [], []) ?? []
  const [projectId, setProjectId] = useState<number | ''>('')
  const [preview, setPreview] = useState<ImportedChapter[] | null>(null)
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)

  const pick = async (file: File) => {
    setPreview(null)
    setFileName(file.name)
    setBusy(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const lower = file.name.toLowerCase()
      let chapters: ImportedChapter[]
      if (lower.endsWith('.docx')) chapters = await parseDocx(bytes)
      else if (lower.endsWith('.epub')) chapters = await parseEpub(bytes)
      else chapters = parsePlainText(await file.text())
      if (!chapters.length) throw new Error('没读到正文：文件可能是空的，或没有可识别的标题 / 段落')
      setPreview(chapters)
    } catch (e) {
      toast(e instanceof Error ? e.message : '解析失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const doImport = async () => {
    if (!projectId || !preview?.length) return
    setBusy(true)
    try {
      const { added, fromIndex } = await importBodyChapters(Number(projectId), preview)
      const book = projects.find((p) => p.id === Number(projectId))
      toast(`已把 ${added} 章追加到《${book?.title ?? ''}》，从第 ${fromIndex} 章起`, 'ok')
      onClose()
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog label="导入正文" onClose={onClose} panelClassName="w-full max-w-lg rounded-2xl border border-line bg-surface p-4">
      <h2 className="text-sm font-semibold text-ink">把 Word / EPUB / TXT 导成章节</h2>
      <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
        按标题层级切章、按段落留空行；粗体斜体这类排版不保留（正文是纯文本）。只追加到选中的书，不动已有章节。
      </p>
      <div className="mt-3 space-y-2">
        <Field label="导入到哪本书">
          <select
            aria-label="导入到哪本书"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : '')}
            className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
          >
            <option value="">选一本书…</option>
            {projects.map((p: Project) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
        </Field>
        <label className="block cursor-pointer rounded-lg border border-dashed border-line bg-paper/50 px-3 py-4 text-center text-small text-ink-soft hover:border-brand/50">
          {busy ? '正在解析…' : fileName ? `已选：${fileName}（点这里换一个）` : '点这里选 .docx / .epub / .txt 文件'}
          <input
            type="file"
            accept=".docx,.epub,.txt,text/plain"
            className="sr-only"
            disabled={!projectId}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.currentTarget.value = ''
              if (f) void pick(f)
            }}
          />
        </label>
        {preview && (
          <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
            <div className="text-small text-ink">读到 {preview.length} 章 · 前几章：</div>
            <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto text-small text-ink-soft/85">
              {preview.slice(0, 6).map((c, i) => (
                <li key={i}>{i + 1}. {c.title}（{c.content.replace(/\s/g, '').length} 字）</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Btn variant="ghost" onClick={onClose}>取消</Btn>
          <Btn onClick={() => void doImport()} disabled={!projectId || !preview?.length || busy}>
            {busy ? '处理中…' : `确认追加 ${preview?.length ?? 0} 章`}
          </Btn>
        </div>
      </div>
    </Dialog>
  )
}
