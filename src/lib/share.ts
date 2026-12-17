import { db } from '../db/db'
import type { ShareNoteRow, ShareRow } from '../db/types'
import { buildBibleDoc, buildBibleFile, loadBibleInput, type BibleDoc, type BibleFormat } from './export/bible'
import { downloadFile } from './export'

/**
 * 只读分享（D2）与批注（D3）的本机实现。
 *
 * 边界先说清楚，免得把「本机链接」当成「公网链接」卖：
 *   这里生成的是**这台机器上的快照 + 一个 token**。同一台机器、同一份浏览器数据里，
 *   用 `#/s/<token>` 能打开只看不改的设定集；换设备要能看到，必须把快照放到服务端
 *   （server/ 里有现成的 Hono + Postgres，但本机 e2e 覆盖不到那条链路）。
 *   所以界面上文案写「只读链接」，不写「任何人都能打开」。
 *
 * 为什么快照存 JSON 串而不是直接塞对象：
 *   IndexedDB 的结构化克隆会把 BibleDoc 的类型信息全丢掉，几年后读回来是一坨 any；
 *   存字符串 + docVersion，解析失败时能明确报「这条链接来自更新的版本」，而不是白屏。
 */

export const SHARE_DOC_VERSION = 1

/** 去掉容易看错的字符（0/O、1/l/I），链接经常被手抄、被微信折行 */
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'

export function newShareToken(len = 16): string {
  const buf = new Uint8Array(len)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < len; i++) out += ALPHABET[buf[i] % ALPHABET.length]
  return out
}

export interface CreatedShare {
  row: ShareRow
  doc: BibleDoc
}

/**
 * 生成一条分享：读库 → 建树 → 冻结。
 * 一条设定都没有时抛人话错误：空链接发出去只会让人以为「工具坏了」。
 */
export async function createShare(projectId: number, by: string): Promise<CreatedShare> {
  const input = await loadBibleInput(projectId)
  if (!input) throw new Error('找不到这本书：先回项目库打开一本')
  const doc = buildBibleDoc(input)
  if (!doc.sections.length) throw new Error('还没有设定可分享：先去设定页写一条世界观或名词')
  const row: ShareRow = {
    token: newShareToken(),
    projectId,
    projectTitle: doc.project,
    by: (by || '').trim() || '作者',
    doc: JSON.stringify(doc),
    docVersion: SHARE_DOC_VERSION,
    createdAt: Date.now(),
    revokedAt: null,
    views: 0,
  }
  await db.shares.add(row)
  return { row, doc }
}

export type ShareLoad =
  | { ok: true; row: ShareRow; doc: BibleDoc }
  | { ok: false; reason: 'missing' | 'revoked' | 'bad-version' | 'broken' }

/** 打开一条分享：作废 / 不存在 / 版本不对，三种都要说人话，不能白屏 */
export async function loadShare(token: string): Promise<ShareLoad> {
  const row = await db.shares.get(token)
  if (!row) return { ok: false, reason: 'missing' }
  if (row.revokedAt) return { ok: false, reason: 'revoked' }
  if (row.docVersion !== SHARE_DOC_VERSION) return { ok: false, reason: 'bad-version' }
  try {
    const doc = JSON.parse(row.doc) as BibleDoc
    if (!doc || !Array.isArray(doc.sections)) return { ok: false, reason: 'broken' }
    return { ok: true, row, doc }
  } catch {
    return { ok: false, reason: 'broken' }
  }
}

/** 记一次打开：失败不影响阅读，所以吞掉异常 */
export async function noteShareView(token: string): Promise<void> {
  try {
    const row = await db.shares.get(token)
    if (!row) return
    await db.shares.update(token, { views: (row.views ?? 0) + 1 })
  } catch {
    /* 统计而已 */
  }
}

export async function revokeShare(token: string): Promise<void> {
  await db.shares.update(token, { revokedAt: Date.now() })
}

export async function listShares(projectId: number): Promise<ShareRow[]> {
  const rows = await db.shares.where('projectId').equals(projectId).toArray()
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

/** 链接要能贴到聊天窗里：hash 路由，origin + path + #/s/token */
export function shareLink(token: string): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}#/s/${token}`
}

export async function copyShareLink(token: string): Promise<string> {
  const url = shareLink(token)
  try {
    await navigator.clipboard.writeText(url)
  } catch {
    /* 没权限就交给上层提示「手动复制」 */
  }
  return url
}

/** 读者下载这份快照（md / html）：有些人就是要把文件存进自己的资料夹 */
export function downloadShareDoc(doc: BibleDoc, format: BibleFormat): string {
  const file = buildBibleFile(doc, format)
  downloadFile(file)
  return file.name
}

/* ---------------- 批注 ---------------- */

export interface NoteAnchor {
  sectionId: string
  itemTitle: string
}

export async function addShareNote(
  token: string,
  anchor: NoteAnchor,
  text: string,
  author: string,
): Promise<ShareNoteRow | null> {
  const body = text.trim()
  if (!body) return null
  const row: ShareNoteRow = {
    token,
    sectionId: anchor.sectionId,
    itemTitle: anchor.itemTitle,
    author: (author || '').trim().slice(0, 20) || '读者',
    text: body.slice(0, 2000),
    at: Date.now(),
    resolved: false,
  }
  const id = await db.shareNotes.add(row)
  return { ...row, id }
}

export async function listShareNotes(token: string): Promise<ShareNoteRow[]> {
  const rows = await db.shareNotes.where('token').equals(token).toArray()
  return rows.sort((a, b) => a.at - b.at)
}

export async function resolveShareNote(id: number, resolved = true): Promise<void> {
  await db.shareNotes.update(id, { resolved })
}

export async function deleteShareNote(id: number): Promise<void> {
  await db.shareNotes.delete(id)
}

/** 作者端：「这条分享上有几条没处理」 */
export async function openNoteCount(projectId: number): Promise<number> {
  const shares = await listShares(projectId)
  if (!shares.length) return 0
  const tokens = shares.filter((s) => !s.revokedAt).map((s) => s.token)
  if (!tokens.length) return 0
  const rows = await db.shareNotes.where('token').anyOf(tokens).toArray()
  return rows.filter((r) => !r.resolved).length
}
