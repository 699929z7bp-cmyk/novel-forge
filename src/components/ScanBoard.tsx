import type { TopicBoard, TopicScan } from '../lib/topicBoard'
import { TOPIC_RULE, clusterScans, emptyScan, filledScans, scanFilled } from '../lib/topicBoard'
import { Btn } from './ui'

/**
 * 扫榜观察：榜上看到什么就记一句，书名必填、其余可后补。
 *
 * 为什么放在市场调研页：看榜、记竞品本来就是「调研」这个动作，不是「定选题」的决策。
 * 选题页只留四条证据的读数和跳转入口；数据仍写 topicBoards.scans（一条项目一行），
 * 两边看到的是同一份，选题页的「扫榜 ≥ 3 条」跟着这里立刻变。
 */
export function ScanBoard({
  board,
  onChange,
  readOnly,
}: {
  board: TopicBoard
  onChange: (next: TopicBoard) => void
  readOnly?: boolean
}) {
  const scans = filledScans(board.scans)
  const clusters = clusterScans(board.scans).slice(0, 4)

  const setScan = (idx: number, key: keyof TopicScan, v: string) => {
    onChange({ ...board, scans: board.scans.map((s, i) => (i === idx ? { ...s, [key]: v } : s)) })
  }
  const addScan = () => onChange({ ...board, scans: [...board.scans, emptyScan()].slice(0, 60) })
  const removeScan = (idx: number) => onChange({ ...board, scans: board.scans.filter((_, i) => i !== idx) })

  return (
    <div id="scan" className="scroll-mt-24">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-small font-medium text-ink">
          榜上看到什么，就记一句
          <span className="ml-1 text-small font-normal text-ink-soft/85">（书名必填，≥ {TOPIC_RULE.scans} 条）</span>
        </span>
        <span className="flex items-center gap-2 text-micro text-ink-soft/85">
          <span data-testid="scan-count">
            已记 {scans} / {board.scans.length}
          </span>
          {!readOnly && (
            <Btn size="xs" variant="outline" onClick={addScan} disabled={board.scans.length >= 60}>
              加一条
            </Btn>
          )}
        </span>
      </div>
      {board.scans.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-small text-ink-soft/85">
          去目标平台的榜上找 3 本同赛道的书，记下它们凭什么在榜上。
        </p>
      ) : (
        <div className="space-y-2">
          {board.scans.map((s, i) => (
            <div
              key={i}
              className={'rounded-lg border px-2.5 py-2 ' + (scanFilled(s) ? 'border-line/70 bg-surface' : 'border-dashed border-line bg-transparent')}
            >
              <div className="grid grid-cols-4 gap-1.5 cq-2col">
                <div className="col-span-full flex items-center gap-1.5">
                  <input
                    value={s.book}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 书名'}
                    placeholder="书名 *"
                    onChange={(e) => setScan(i, 'book', e.target.value)}
                    className="h-7 min-w-0 flex-1 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  {!readOnly && (
                    <Btn size="xs" variant="ghost" onClick={() => removeScan(i)} aria-label={'删除第 ' + (i + 1) + ' 条扫榜记录'}>
                      删
                    </Btn>
                  )}
                </div>
                <label className="block min-w-0">
                  <span className="block text-micro leading-tight text-ink-soft/85">平台</span>
                  <input
                    value={s.platform}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 平台'}
                    onChange={(e) => setScan(i, 'platform', e.target.value)}
                    className="mt-0.5 h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="block text-micro leading-tight text-ink-soft/85">题材</span>
                  <input
                    value={s.genre}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 题材'}
                    onChange={(e) => setScan(i, 'genre', e.target.value)}
                    className="mt-0.5 h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="block text-micro leading-tight text-ink-soft/85">爆款元素</span>
                  <input
                    value={s.point}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 爆款元素'}
                    onChange={(e) => setScan(i, 'point', e.target.value)}
                    className="mt-0.5 h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="block text-micro leading-tight text-ink-soft/85">节奏</span>
                  <input
                    value={s.pace}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 节奏'}
                    onChange={(e) => setScan(i, 'pace', e.target.value)}
                    className="mt-0.5 h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </label>
                <label className="col-span-full block min-w-0">
                  <span className="block text-micro leading-tight text-ink-soft/85">开篇钩子</span>
                  <input
                    value={s.hook}
                    readOnly={readOnly}
                    aria-label={'扫榜第 ' + (i + 1) + ' 条 开篇钩子'}
                    onChange={(e) => setScan(i, 'hook', e.target.value)}
                    className="mt-0.5 h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
      {clusters.length > 0 && (
        <p className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
          你记的题材分布：{clusters.map((c) => c.genre + ' ×' + c.count).join('、')}
          {clusters[0].count >= 3 ? ' —— 同一题材记到 3 本以上，说明这是你真正在看的赛道。' : ''}
        </p>
      )}
    </div>
  )
}
