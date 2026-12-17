import { readFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

export type Row = Record<string, any>

let lite: PGlite | null = null
let pool: any = null

/**
 * 两套 SQL 一起上：schema.sql（旧的 REST 版），cloud.sql（云开发那套 nf_* 函数）。
 * nf_* 是前端真正在调的接口，自托管时原样复用，前端一行同步逻辑都不用改。
 */
export async function initDb(): Promise<void> {
  const schema = await readFile(new URL('../sql/schema.sql', import.meta.url), 'utf8')
  const cloud = await readFile(new URL('../sql/cloud.sql', import.meta.url), 'utf8')
  if (process.env.DATABASE_URL) {
    const pgMod: any = await import('pg')
    const Pool = pgMod.default?.Pool ?? pgMod.Pool
    pool = new Pool({ connectionString: process.env.DATABASE_URL })
    await pool.query(schema)
    await pool.query(cloud)
    return
  }
  /* 数据目录必须落在本地盘：映射盘（SMB/网络盘）上 PGlite 会直接退出，Windows 下默认放进 LOCALAPPDATA */
  const dataDir =
    process.env.PGDATA ??
    (process.env.LOCALAPPDATA
      ? `file://${process.env.LOCALAPPDATA.replace(/\\/g, '/')}/novel-forge-server/pg`
      : 'file://./data/pg')
  /* PGlite 只会建最后一层目录，父目录不存在就 ENOENT；这里先补齐 */
  const fsPath = dataDir.startsWith('file://') ? dataDir.slice('file://'.length) : ''
  if (fsPath) mkdirSync(fsPath, { recursive: true })
  lite = new PGlite(dataDir)
  await lite.waitReady
  await lite.exec(schema)
  await lite.exec(cloud)
}

export function backend(): 'postgres' | 'pglite' {
  return pool ? 'postgres' : 'pglite'
}

export async function q<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (pool) {
    const res = await pool.query(sql, params)
    return res.rows as T[]
  }
  if (!lite) throw new Error('db 还没初始化')
  const res = await lite.query<T>(sql, params as any[])
  return res.rows as T[]
}

/**
 * 串行锁：只给 PGlite 用。PGlite 是单连接，set_config('request.headers', …) 会话级设置，
 * 两个请求的「设头 → 调函数 → 清头」必须整体排他，否则会串号（把甲的身份带进乙的请求）。
 * Postgres 用连接池 + 事务级 set_config(..., true)，每条连接各自事务，天然隔离，
 * 不需要也不应该全局排队（否则多用户同步全被串行，白白浪费 pool）。
 */
let fnChain: Promise<unknown> = Promise.resolve()

/**
 * 调一个 nf_* 函数，并把 HTTP 头塞进 PG 的 request.headers —— 函数原先靠它认登录态，
 * 这里保持同一套语义，所以 nf_* 的 SQL 一个字都不用动。
 */
export async function callFn(
  sqlText: string,
  params: unknown[],
  headers: Record<string, string>,
): Promise<any> {
  const hdr = JSON.stringify(headers ?? {})
  if (pool) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      await client.query("select set_config('request.headers', $1, true)", [hdr])
      const res = await client.query(sqlText, params)
      await client.query('commit')
      return res.rows[0]?.r ?? null
    } catch (e) {
      try { await client.query('rollback') } catch { /* 回滚失败不覆盖原错误 */ }
      throw e
    } finally {
      client.release()
    }
  }
  if (!lite) throw new Error('db 还没初始化')
  // 下面只有 PGlite：单连接会话级设置，必须整段排他
  let release: () => void = () => {}
  const prev = fnChain
  fnChain = new Promise<void>((r) => (release = r))
  await prev.catch(() => {})
  try {
    await lite.query("select set_config('request.headers', $1, false)", [hdr])
    try {
      const res = await lite.query(sqlText, params as any[])
      return (res.rows[0] as any)?.r ?? null
    } finally {
      await lite.query("select set_config('request.headers', '{}', false)")
    }
  } finally {
    release()
  }
}