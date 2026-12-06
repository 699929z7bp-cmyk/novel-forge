/**
 * 测试用的最小环境。
 * 必须第一个被 import：fake-indexeddb 要在 src/db/db.ts 求值之前把 indexedDB 挂到全局上。
 */
import 'fake-indexeddb/auto'

// Node 里没有 localStorage，而 app store 的 persist 一加载就会去摸它。给个内存版就够了。
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map<string, string>()
  const shim: Storage = {
    get length() {
      return mem.size
    },
    clear: () => mem.clear(),
    getItem: (k: string) => mem.get(k) ?? null,
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    removeItem: (k: string) => void mem.delete(k),
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: shim, writable: true })
}

import type { ChapterRow, Project, VolumeRow } from '../src/db/types'

const now = () => Date.now()

export function makeProject(over: Partial<Project> = {}): Project {
  return {
    title: '测试书',
    genreGroup: '玄幻',
    subGenres: ['东方玄幻'],
    tags: ['升级', '单女主', '系统'],
    pitch: '落魄少年靠一口破钟翻身',
    channel: '男频',
    targetWords: 1000000,
    chapterWords: 3000,
    dailyWords: 6000,
    stockWords: 0,
    startDate: '2026-12-01',
    createdAt: now(),
    updatedAt: now(),
    ...over,
  }
}

export function makeChapter(projectId: number, over: Partial<ChapterRow> = {}): ChapterRow {
  return {
    projectId,
    index: 1,
    title: '',
    goal: '',
    conflict: '',
    hookType: '',
    pleasureType: '',
    characterIds: [],
    wordTarget: 3000,
    content: '',
    status: 'draft',
    createdAt: now(),
    updatedAt: now(),
    ...over,
  }
}

export function makeVolume(projectId: number, over: Partial<VolumeRow> = {}): VolumeRow {
  return {
    projectId,
    index: 1,
    title: '',
    goal: '',
    conflict: '',
    climax: '',
    hook: '',
    createdAt: now(),
    updatedAt: now(),
    ...over,
  }
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

export interface ZipEntry {
  name: string
  flags: number
  method: number
  data: Uint8Array
}

/** 顺着本地文件头把 zip 拆开（够验证用，不处理数据描述符） */
export function listZipEntries(bytes: Uint8Array): ZipEntry[] {
  const out: ZipEntry[] = []
  let off = 0
  const dec = new TextDecoder()
  while (off + 30 <= bytes.length && u32(bytes, off) === 0x04034b50) {
    const flags = u16(bytes, off + 6)
    const method = u16(bytes, off + 8)
    const csize = u32(bytes, off + 18)
    const nameLen = u16(bytes, off + 26)
    const extraLen = u16(bytes, off + 28)
    const name = dec.decode(bytes.subarray(off + 30, off + 30 + nameLen))
    const dataStart = off + 30 + nameLen + extraLen
    out.push({ name, flags, method, data: bytes.subarray(dataStart, dataStart + csize) })
    off = dataStart + csize
  }
  return out
}

export const hasUtf8Flag = (flags: number) => (flags & 0x0800) !== 0