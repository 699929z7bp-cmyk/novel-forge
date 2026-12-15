import { todayStatus } from './ops'

/**
 * 跨书今日红灯待办聚合（纯函数，只读派生）
 *
 * 口径与单书总览的待办一致：断更搁置 / 今日差字数 / 伏笔过回收章 / 方向未定完。
 * 这里只把每本书的红灯汇总成一张清单，不写库；点击直达对应书对应页，处理仍在原页完成。
 * now 可注入，方便测试固定时间。
 */

export type CrossTone = 'danger' | 'warn'
export type CrossTodoKind = 'stalled' | 'today-gap' | 'foreshadow' | 'direction'

export interface CrossBook {
  projectId: number
  title: string
  dailyWords: number
  todayWords: number
  lastWrite: number
  dirDone: number
  dirTotal: number
  /** 方向红线数：填满但自相矛盾，照样要报红灯 */
  dirBlocked?: number
  overdueForeshadows: number
  /** 是否已写过正文；方向没填完只对写过正文的书报红灯 */
  hasText: boolean
  /** 人工标记完结：完结书不进今日红灯 */
  finished?: boolean
}

export interface CrossTodo {
  projectId: number
  title: string
  kind: CrossTodoKind
  tone: CrossTone
  route: string
  text: string
}

const SEV: Record<CrossTone, number> = { danger: 0, warn: 1 }

export function crossTodos(books: CrossBook[], now?: number): CrossTodo[] {
  const out: CrossTodo[] = []

  for (const b of books) {
    if (b.finished) continue // 完结书已经写完，不再进今日红灯催更
    const st = todayStatus({
      dailyWords: b.dailyWords,
      todayWords: b.todayWords,
      lastWrite: b.lastWrite,
      now,
    })

    if (st.tone === 'danger') {
      out.push({
        projectId: b.projectId,
        title: b.title,
        kind: 'stalled',
        tone: 'danger',
        route: '/manuscript',
        text: st.label,
      })
    } else if (st.tone === 'warn' && st.gap > 0) {
      out.push({
        projectId: b.projectId,
        title: b.title,
        kind: 'today-gap',
        tone: 'warn',
        route: '/manuscript',
        text: st.label,
      })
    }

    if (b.overdueForeshadows > 0) {
      out.push({
        projectId: b.projectId,
        title: b.title,
        kind: 'foreshadow',
        tone: 'warn',
        route: '/foreshadows',
        text: `${b.overdueForeshadows} 条伏笔过了回收章`,
      })
    }

    // 方向没填完对还在立项的筹备/新书是正常状态，不进红灯；只对写过正文的书报
    // 口径与方向页一致：填满但有红线也算「没定好」
    const dirBlocked = b.dirBlocked ?? 0
    if (b.hasText && (b.dirDone < b.dirTotal || dirBlocked > 0)) {
      out.push({
        projectId: b.projectId,
        title: b.title,
        kind: 'direction',
        tone: 'warn',
        route: '/direction',
        text: dirBlocked > 0 ? `方向有 ${dirBlocked} 处红线要改` : `方向 ${b.dirDone}/${b.dirTotal} 还没定完`,
      })
    }
  }

  // 红灯优先：搁置(danger) 排在缺口/伏笔/方向(warn) 之前；同档保持录入顺序
  out.sort((a, b) => SEV[a.tone] - SEV[b.tone])
  return out
}
