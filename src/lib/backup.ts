import { db } from '../db/db'
import { countWords } from './rules'
import { useApp } from '../store/app'

const TABLES = [
  'projects',
  'worldDims',
  'goldenFingers',
  'characters',
  'factions',
  'powerSystems',
  'terms',
  'volumes',
  'chapters',
  'foreshadows',
  'constraints',
  'numericFacts',
  'dismissed',
  'benchmarks',
  'signals',
  'readers',
  'retention',
  'opsDaily',
  'direction',
  'trash',
  'settingTrash',
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
  'universes',
  'members',
  'contracts',
  /* v28：选题四环 / 扫榜 / 避雷。是作者自己的判断记录，必须跟着书走 */
  'topicBoards',
] as const

type TableName = (typeof TABLES)[number]

/**
 * 只存本机、不进备份的六张表（P1-B 护栏依然有效：加表必须落在 TABLES 或这里）。
 * outbox 是这台机器还没发出去的动作，syncMeta 是这台机器拉到哪了——
 * 把水位搬到另一台机器会让它少拉一段，宁可从 0 重拉。
 * chapterMeta 是从正文派生的投影，换台机器会按那边的章重建，不进备份。
 * settingRefs 也是派生表（正文 × 设定算出来的引用索引），到哪台机器都会重算。
 * settingHistory 存的是本机行 id 的快照，换个库 id 就对不上，带过去只会误导。
 */
export const LOCAL_ONLY = [
  'outbox',
  'syncMeta',
  'localBackups',
  'chapterMeta',
  'settingRefs',
  'settingHistory',
  /* 分享快照与批注（v23）：token 是这台机器发出去的，批注是读者写在快照上的。
     带进备份 / 换台机器恢复，链接立刻是死的；要跨设备，走服务端分享，不走备份。 */
  'shares',
  'shareNotes',
  /* 同步账本（v27）：本机派生的回看记录，冲突明细带的是本机行 id，
     搬到另一台机器就对不上；换库就该从那一侧的同步重新开始记。 */
  'syncLedger',
  /* 名次快照（v29）：本机派生的趋势，只留 30 天。带进备份换台机器也接不上
     那边的榜单位置；换机器从当下重新累积。 */
  'benchmarkSnapshots',
] as const

export const BACKUP_APP = 'novel-forge'

export interface BackupPayload {
  app: string
  version: number
  exportedAt: string
  data: Record<TableName, unknown[]>
}

export interface BackupStats {
  projects: number
  chapters: number
  words: number
}

/**
 * 加密备份（version 2）。
 *
 * 为什么是「密码加密」而不是「本机密钥」：这份文件是要拿去换电脑、进网盘、
 * 发给编辑的。那种场景下唯一还留在用户手里的秘密就是密码，所以只能这么办。
 * 代价必须说清楚：密码忘了就打不开，服务端也没有任何副本能帮你恢复。
 *
 * 结构：PBKDF2-SHA256 派生 256 位密钥 → AES-GCM（带认证，改一个字节都解不开）。
 */
export interface BackupEnvelope {
  app: string
  version: 2
  enc: 'AES-GCM'
  kdf: 'PBKDF2-SHA256'
  iter: number
  salt: string
  iv: string
  data: string
  exportedAt: string
  /** 未解密也能看见的概览（本数/章数/字数），不含任何正文 */
  stats?: BackupStats
}

const KDF_ITER = 310_000

const subtle = (): SubtleCrypto => {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('这个浏览器不支持加密导出（需要 WebCrypto）')
  }
  return crypto.subtle
}

const b64 = (b: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return btoa(s)
}

const unb64 = (s: string): Uint8Array => {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function deriveKey(password: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const s = subtle()
  const base = await s.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ])
  return s.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** 加密成 version 2 信封；信封里不出现任何明文 */
export async function encryptPayload(payload: BackupPayload, password: string): Promise<BackupEnvelope> {
  if (!password || password.length < 6) throw new Error('加密密码至少 6 位（短了拦不住人猜）')
  const s = subtle()
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, KDF_ITER)
  const buf = await s.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, new TextEncoder().encode(JSON.stringify(payload)))
  return {
    app: BACKUP_APP,
    version: 2,
    enc: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iter: KDF_ITER,
    salt: b64(salt),
    iv: b64(iv),
    data: b64(new Uint8Array(buf)),
    exportedAt: payload.exportedAt,
    stats: statsOf(payload),
  }
}

/** 解密信封；密码不对时 AES-GCM 认证失败，这里翻成人话 */
export async function decryptEnvelope(env: BackupEnvelope, password: string): Promise<BackupPayload> {
  const s = subtle()
  const key = await deriveKey(password, unb64(env.salt), env.iter || KDF_ITER)
  let plain: ArrayBuffer
  try {
    plain = await s.decrypt(
      { name: 'AES-GCM', iv: unb64(env.iv) as unknown as BufferSource },
      key,
      unb64(env.data) as unknown as BufferSource,
    )
  } catch {
    throw new Error('密码不对，打不开这份加密备份')
  }
  let obj: unknown
  try {
    obj = JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new Error('解密成功但内容不是 JSON，文件可能损坏')
  }
  return validatePayload(obj)
}

export async function buildBackup(): Promise<BackupPayload> {
  const data = {} as Record<TableName, unknown[]>
  for (const name of TABLES) {
    data[name] = await (db.table(name) as { toArray: () => Promise<unknown[]> }).toArray()
  }
  return {
    app: BACKUP_APP,
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  }
}

/** 文件名里的时间：本地时区、人能一眼读（墨稿备份-2026-12-15-1355.json） */
const stampOf = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

/**
 * 全库导出成 JSON。prefix 用来区分「手动备份」和「导入前自动备份」，
 * 后者文件名带 before-import，出事了能一眼认出该用哪一份。
 *
 * 给了 password 就导出加密包（version 2）：文件里没有任何明文，
 * 代价是密码丢了谁也打不开 —— 界面上必须把这句话原样告诉用户。
 */
export async function exportBackup(prefix = '墨稿备份', password?: string): Promise<string> {
  const payload = await buildBackup()
  const body = password ? JSON.stringify(await encryptPayload(payload, password), null, 2) : JSON.stringify(payload, null, 2)
  const name = `${prefix}-${stampOf()}.json`
  const blob = new Blob([body], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  // 记一笔导出时间：总览和顶栏都读 store 里的这一个值，数据只在本机，这是唯一的后悔药
  useApp.getState().setLastExport(Date.now())
  return name
}

/** 导入体积上限：再大的 JSON 在主线程 parse 会把页面冻住几十秒，宁可先在门口拒掉 */
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024

/**
 * 只读文件、不动库。加密包因为要先验密码，返回里只有信封和概览，
 * 由界面问到密码后再调 decryptEnvelope —— 不把密码存进任何 state 之外的地方。
 */
export interface ReadBackupResult {
  payload: BackupPayload | null
  encrypted: BackupEnvelope | null
  stats: BackupStats | null
}

export async function readBackupFile(file: File): Promise<ReadBackupResult> {
  if (file.size > MAX_IMPORT_BYTES) {
    const mb = Math.round(file.size / 1024 / 1024)
    throw new Error(
      `这份备份 ${mb}MB，超过 ${MAX_IMPORT_BYTES / 1024 / 1024}MB 上限，没敢读（读起来会卡死页面）。先确认选对了文件。`,
    )
  }
  const text = await file.text()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('文件不是合法 JSON')
  }
  const env = raw as BackupEnvelope
  if (env && env.version === 2 && env.enc === 'AES-GCM' && typeof env.data === 'string') {
    return { payload: null, encrypted: env, stats: env.stats ?? null }
  }
  const payload = validatePayload(raw)
  return { payload, encrypted: null, stats: statsOf(payload) }
}

/** 校验一份解密后的（或明文的）备份：只到「这一层是不是数组」就够拦住半截文件 */
export function validatePayload(input: unknown): BackupPayload {
  const payload = input as BackupPayload
  if (!payload || payload.app !== BACKUP_APP || !payload.data) {
    throw new Error('不是本软件导出的备份文件')
  }
  // 缺表的旧备份照常放行，但把对象或字符串当表灌进库，会在库已经清空之后才在页面上炸开
  for (const name of TABLES) {
    const rows = (payload.data as Record<string, unknown>)[name]
    if (rows !== undefined && rows !== null && !Array.isArray(rows)) {
      throw new Error(`备份里的 ${name} 不是列表，文件可能损坏`)
    }
  }
  if (payload.version != null && typeof payload.version !== 'number') {
    throw new Error('备份的版本号不合法')
  }
  return payload
}

/** 备份包里有什么：项目数 / 章数 / 正文字数 */
export function statsOf(payload: BackupPayload): BackupStats {
  const projects = Array.isArray(payload.data.projects) ? payload.data.projects.length : 0
  const rows = Array.isArray(payload.data.chapters) ? (payload.data.chapters as Array<{ content?: string }>) : []
  const words = rows.reduce((s, r) => s + countWords(String(r.content ?? '')), 0)
  return { projects, chapters: rows.length, words }
}

/**
 * 覆盖式写入：清空全部表再灌。调用方必须先做好「当前库已备份」这一步。
 * 每写完一张表回报一次进度——整库事务不能中途让出（Dexie 会把事务提前提交），
 * 所以进度只能按表走；2000 章的 22 张表足够让用户看见「在动」。
 */
export async function applyBackup(
  payload: BackupPayload,
  onProgress?: (done: number, total: number, table: string) => void,
): Promise<{ projects: number }> {
  const total = TABLES.length
  let done = 0
  await db.transaction('rw', db.tables, async () => {
    for (const name of TABLES) {
      const table = db.table(name)
      await table.clear()
      const rows = payload.data[name]
      if (Array.isArray(rows) && rows.length) await table.bulkAdd(rows)
      done += 1
      onProgress?.(done, total, name)
    }
  })
  return { projects: await db.projects.count() }
}

