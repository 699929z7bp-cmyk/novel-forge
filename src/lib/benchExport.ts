import type { BenchmarkRow } from '../db/types'
import { dsSourceZh, dsStatusZh } from './daosearch'

/**
 * 台账导出：CSV（给编辑 / 合作者，Excel 直接开）与 TSV（贴进聊天 / 邮件）。
 *
 * 两条原则：
 * ① 只导台账里真有的字段，不补 0。「没填首订」在表里是空格，不是 0 —— 导出件同样诚实。
 * ② 人工补录的三项（首订 / 评分 / 日均）列名带「（人工）」，拿到表的人知道这不是平台数据。
 */
export const BENCH_COLUMNS = [
  '书名',
  '作者',
  '平台',
  '字数（万）',
  '状态',
  '题材',
  '名次',
  '热度',
  '首订（人工）',
  '评分（人工）',
  '日均（人工）',
  '章均（人工）',
  '一句话简介',
] as const

/** 一行一本：顺序由调用方给（页面传的是当前排序后的结果） */
export function benchMatrix(rows: BenchmarkRow[]): string[][] {
  return (rows ?? []).map((b) => [
    b.title ?? '',
    b.author ?? '',
    dsSourceZh(b.source ?? '') || '',
    b.words > 0 ? String(b.words) : '',
    dsStatusZh(b.status ?? '').zh || '',
    (b.tags ?? []).join(' '),
    b.rank ? String(b.rank) : '',
    b.hot ?? '',
    b.firstOrder > 0 ? String(b.firstOrder) : '',
    b.rating > 0 ? String(b.rating) : '',
    b.dailyWords > 0 ? String(b.dailyWords) : '',
    b.chapterWords > 0 ? String(b.chapterWords) : '',
    b.blurb ?? '',
  ])
}

/** 转义一格：换行压成空格；含分隔符或引号就整体加引号，引号双写（RFC 4180） */
const cell = (v: string, sep: string): string => {
  const s = v.replace(/\r?\n/g, ' ').trim()
  return s.includes(sep) || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s
}

export function benchCsv(rows: BenchmarkRow[]): string {
  const lines = [BENCH_COLUMNS.map((c) => cell(c, ',')).join(',')]
  for (const r of benchMatrix(rows)) lines.push(r.map((c) => cell(c, ',')).join(','))
  return lines.join('\r\n') + '\r\n'
}

export function benchTsv(rows: BenchmarkRow[]): string {
  const lines = [BENCH_COLUMNS.map((c) => cell(c, '\t')).join('\t')]
  for (const r of benchMatrix(rows)) lines.push(r.map((c) => cell(c, '\t')).join('\t'))
  return lines.join('\r\n')
}

/** BOM 让 Excel 认 UTF-8，不开出乱码；与伏笔簿导出一致 */
export function benchCsvBytes(rows: BenchmarkRow[]): Uint8Array {
  return new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(benchCsv(rows))])
}

/** 文件名里不能出现的字符换掉：书名常带「:」「/」「?」 */
export const safeName = (s: string): string => (s || '未命名').replace(/[\\/:*?"<>|]/g, '').trim() || '未命名'

export function benchFileName(projectTitle: string, stamp: string): string {
  return `${safeName(projectTitle)}-对标台账-${stamp}.csv`
}

/**
 * 页面调用：生成 + 落盘。返回文件名，页面拿去 toast。
 * 只在浏览器里跑（jsdom 没有 URL.createObjectURL），所以放在函数里而不是模块顶层。
 */
export function exportBenchCsv(rows: BenchmarkRow[], projectTitle: string, stamp: string): string {
  const name = benchFileName(projectTitle, stamp)
  const bytes = benchCsvBytes(rows)
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}
