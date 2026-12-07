import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

export type Row = Record<string, any>

let lite: PGlite | null = null
let pool: any = null

/**
 * 两种后端，同一套 SQL：
 * - 设了 DATABASE_URL → 连真实 Postgres（生产）
 * - 没设 → 本地 PGlite（WASM 版 PG，开发/自测，免装服务）
 */
export async function initDb(): Promise<void> {
  const schema = await readFile(new URL('../sql/schema.sql', import.meta.url), 'utf8')
  if (process.env.DATABASE_URL) {
    const pgMod: any = await import('pg')
    const Pool = pgMod.default?.Pool ?? pgMod.Pool
    pool = new Pool({ connectionString: process.env.DATABASE_URL })
    await pool.query(schema)
    return
  }
  const dataDir = process.env.PGDATA ?? 'file://./data/pg'
  lite = new PGlite(dataDir)
  await lite.waitReady
  await lite.exec(schema)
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
