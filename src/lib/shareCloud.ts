import { rpc, isMissingFunction } from './cloud'
import { readSettings } from './sync'

/**
 * 只读分享上云（阶段 D 23）。
 *
 * 本机版分享（share.ts）写的快照只在发起那台机器，换设备打不开。这一层把它搬上云端：
 * 建链接后 publishShare 把冻结的 doc 推上去，编辑在别的设备打开链接时 loadShareCloud
 * 按 token 读回来。token 是 16 位能力凭证，读接口刻意不查登录——编辑没有墨稿账号也能看。
 *
 * 边界说清楚：
 *  - 上云 / 作废要登录（服务端 nf_share_put / nf_share_revoke 里判 owner）；
 *  - 没登录时 build 分享仍可用（只本机），publishShare 返回 false，界面提示「仅本机」。
 *  - 批注仍留本机：清单只要求快照跨设备可读，批注收件人是谁、要不要同步是另一件事。
 */
import type { BibleDoc } from './export/bible'

export interface CloudShareMeta {
  projectTitle: string
  by: string
  docVersion: number
  createdAt: number
  views: number
}

export type CloudShareLoad =
  | { ok: true; doc: BibleDoc; meta: CloudShareMeta }
  | { ok: false; reason: 'missing' | 'revoked' | 'bad-version' | 'broken' | 'offline' | 'unavailable' }

/** 当前登录了才上云；没登录返回 false，调用方据此提示「仅本机可见」 */
export async function publishShare(
  token: string,
  projectTitle: string,
  by: string,
  doc: BibleDoc,
  docVersion: number,
): Promise<boolean> {
  const settings = readSettings()
  if (!settings) return false
  try {
    await rpc('nf_share_put', {
      p_token: token,
      p_project_title: projectTitle,
      p_by: by,
      p_doc: doc,
      p_doc_version: docVersion,
    }, settings.token)
    return true
  } catch {
    // 上云失败不该毁掉本机已经建好的链接：退回仅本机，界面会如实说明
    return false
  }
}

/** 按 token 从云端读一份分享；任何网络/解析问题都归一成离线，不当成「链接不存在」 */
export async function loadShareCloud(token: string): Promise<CloudShareLoad> {
  try {
    const r = await rpc<any>('nf_share_get', { p_token: token })
    if (!r || r.ok === false) {
      const reason = r?.reason
      if (reason === 'revoked' || reason === 'bad-version' || reason === 'broken') return { ok: false, reason }
      return { ok: false, reason: 'missing' }
    }
    const doc = r.doc as BibleDoc
    if (!doc || !Array.isArray(doc.sections)) return { ok: false, reason: 'broken' }
    return {
      ok: true,
      doc,
      meta: {
        projectTitle: String(r.projectTitle ?? ''),
        by: String(r.by ?? '作者'),
        docVersion: Number(r.docVersion ?? 1),
        createdAt: Number(r.createdAt ?? 0),
        views: Number(r.views ?? 0),
      },
    }
  } catch (e) {
    // 网关通、函数没部署 ≠ 断网。前者说「云端还没开通」，后者才说「连不上」。
    if (isMissingFunction(e)) return { ok: false, reason: 'unavailable' }
    return { ok: false, reason: 'offline' }
  }
}

/** 记一次云端打开：失败不影响阅读，吞掉异常 */
export async function noteShareViewCloud(token: string): Promise<void> {
  try {
    await rpc('nf_share_view', { p_token: token })
  } catch {
    /* 统计而已 */
  }
}

/** 作废云端链接：没登录返回 false（本机那张作废照常生效） */
export async function revokeShareCloud(token: string): Promise<boolean> {
  const settings = readSettings()
  if (!settings) return false
  try {
    await rpc('nf_share_revoke', { p_token: token }, settings.token)
    return true
  } catch {
    return false
  }
}
