import { Link } from 'react-router-dom'
import { STAGES } from '../lib/stages'

/**
 * 回上一站。
 *
 * 以前每一站的出口都只在左侧栏：想回方向页改一句，得先在侧栏里找到「② 方向」。
 * 六个阶段是一条流水线，流水线就该能往回走一步。
 *
 * 只用一个箭头，不写字：标题行右边那排是统计徽标，塞一句「← ③ 设定」进去
 * 会被读成「设定 1 卷」那种统计。阶段号与名字都从 stages.ts 取，改名只改一处。
 */
export function PrevStepLink({ to }: { to: string }) {
  const s = STAGES.find((x) => x.to === to)
  if (!s) return null
  const label = `回 ${s.n} ${s.label}`
  return (
    <Link
      to={to}
      title={label}
      aria-label={label}
      data-testid={`nf-prev-${to.replace('/', '')}`}
      // 触区 28×28，看得见的方块仍是 22×22（它要和右边的阶段号徽标同高）：
      // 外圈只负责接鼠标，-m-[3px] 抵掉多出来的 6px，标题行的位置一点不动。
      className="group -m-[3px] grid h-7 w-7 shrink-0 place-items-center rounded-md"
    >
      <span
        aria-hidden
        className="grid h-[22px] w-[22px] place-items-center rounded-[6px] border border-line/70 text-small leading-none text-ink-soft/85 transition-colors group-hover:border-ink-soft/50 group-hover:text-ink"
      >
        ←
      </span>
    </Link>
  )
}
