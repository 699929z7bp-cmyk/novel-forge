import { useState } from 'react'
import { db, now } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { Dialog } from './Dialog'
import { Btn, Checkbox, Field, Input, Textarea } from './ui'
import { toast } from '../lib/toast'
import { dsSourceZh, dsStatusZh } from '../lib/daosearch'

/** 超范围不要静默夹取：返回夹过的值 + 一句给作者看的话（空串＝没夹） */
const bound = (s: string, max: number, label: string) => {
  const raw = Math.round(Number(s) || 0)
  const val = Math.min(max, Math.max(0, raw))
  return {
    val,
    msg: val === raw ? '' : raw > max ? `${label}超过上限 ${max}，按上限记` : `${label}不能为负，记 0`,
  }
}

/**
 * 补录一本对标书的人工数据：首订 / 评分 / 日均 / 章均 / 开篇 / 卖点撞车 / 一句话简介。
 *
 * 这七项平台全部不公开，联网榜单也拉不到；但「这一本能不能成」「我像不像它」
 * 恰恰要靠它们。所以让作者自己填，并明确标成人工记录：
 * 填出来的结论是「你的估算 + 榜单热度」，不是平台数据。
 *
 * 版式：头与底固定、中段可滚。960×620 下列表填满也不把「保存」挤出屏幕。
 */
export function BenchEditDialog({ row, onClose }: { row: BenchmarkRow; onClose: () => void }) {
  const [firstOrder, setFirstOrder] = useState(row.firstOrder ? String(row.firstOrder) : '')
  const [rating, setRating] = useState(row.rating ? String(row.rating) : '')
  const [dailyWords, setDailyWords] = useState(row.dailyWords ? String(row.dailyWords) : '')
  const [chapterWords, setChapterWords] = useState(row.chapterWords ? String(row.chapterWords) : '')
  const [opening, setOpening] = useState(row.opening ?? '')
  const [clash, setClash] = useState(!!row.pitchClash)
  const [blurb, setBlurb] = useState(row.blurb ?? '')
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (!row.id) return
    setBusy(true)
    const order = bound(firstOrder, 500000, '首订')
    const daily = bound(dailyWords, 100000, '日均更新')
    const chapter = bound(chapterWords, 50000, '章均')
    const rawScore = Math.round((Number(rating) || 0) * 10) / 10
    const score = Math.min(10, Math.max(0, rawScore))
    const clipped = [
      order.msg,
      daily.msg,
      chapter.msg,
      score === rawScore ? '' : rawScore > 10 ? '评分超过上限 10，按 10 记' : '评分不能为负，记 0',
    ].filter(Boolean)
    try {
      await db.benchmarks.update(row.id, {
        firstOrder: order.val,
        rating: score,
        dailyWords: daily.val,
        chapterWords: chapter.val,
        opening: opening.trim(),
        pitchClash: clash,
        blurb: blurb.trim().slice(0, 240),
        manual: true,
        updatedAt: now(),
      })
      toast(clipped.length ? `已记下；${clipped.join('；')}` : '已记下这本的人工数据', 'ok')
      onClose()
    } catch {
      toast('保存失败，请重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog onClose={onClose} label={`补录《${row.title || '未命名'}》的调研数据`}>
      <div className="flex max-h-[calc(100vh-2rem)] w-[min(94vw,560px)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)]">
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-ink">《{row.title || '未命名'}》</div>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">
              {row.author || '佚名'} · {dsSourceZh(row.source ?? '') || '未记平台'} ·{' '}
              {row.words > 0 ? `${row.words} 万字` : '字数未记'} · {dsStatusZh(row.status).zh || '状态未记'}
            </p>
          </div>
          <Btn size="xs" variant="ghost" onClick={onClose} aria-label="关闭">
            ✕
          </Btn>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-1">
          <p className="mt-2 rounded-md border border-warn-line/70 bg-warn-bg/50 px-2.5 py-1.5 text-small leading-relaxed text-warn-ink">
            下面都是人工记录，不是平台公开数据；首订 / 均订平台不给，只能你自己估或从作者处问。
          </p>

          <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
            <Field label="首订（人工估算）" hint="第一章订阅数，估个量级就够">
              <Input
                inputMode="numeric"
                value={firstOrder}
                placeholder="如 3000"
                onChange={(e) => setFirstOrder(e.target.value)}
                className="h-8 w-full"
              />
            </Field>
            <Field label="评分（0–10）" hint="平台读者分或你自己的判断">
              <Input
                inputMode="decimal"
                value={rating}
                placeholder="如 8.6"
                onChange={(e) => setRating(e.target.value)}
                className="h-8 w-full"
              />
            </Field>
            <Field label="日均更新（字/天）" hint="看它更得快不快">
              <Input
                inputMode="numeric"
                value={dailyWords}
                placeholder="如 6000"
                onChange={(e) => setDailyWords(e.target.value)}
                className="h-8 w-full"
              />
            </Field>
            <Field label="章均（字/章）" hint="看它一章给多少料">
              <Input
                inputMode="numeric"
                value={chapterWords}
                placeholder="如 2000"
                onChange={(e) => setChapterWords(e.target.value)}
                className="h-8 w-full"
              />
            </Field>
          </div>

          <div className="mt-3 space-y-2.5">
            <Field label="开篇桥段" hint="一句话写它第一章干了什么；和你的一样就算撞车">
              <Input
                value={opening}
                placeholder="如 开篇落难"
                maxLength={40}
                onChange={(e) => setOpening(e.target.value)}
                className="h-8 w-full"
              />
            </Field>

            <label className="flex min-h-7 items-center gap-2 text-small text-ink">
              <Checkbox checked={clash} onChange={(e) => setClash(e.target.checked)} />
              这本书的卖点与我的书撞车
            </label>

            <Field label="一句话简介" hint="压到一句，卡片视图里看得到">
              <Textarea
                value={blurb}
                rows={2}
                maxLength={240}
                placeholder="如：夜班保安靠一本值班日志躲过每晚的怪谈。"
                onChange={(e) => setBlurb(e.target.value)}
              />
            </Field>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line/70 px-5 py-3">
          <span className="mr-auto text-micro text-ink-soft/85">留空就是没采到，不会当成 0 算进结论。</span>
          <Btn variant="ghost" onClick={onClose}>
            取消
          </Btn>
          <Btn variant="primary" onClick={() => void save()} disabled={busy}>
            保存
          </Btn>
        </div>
      </div>
    </Dialog>
  )
}
