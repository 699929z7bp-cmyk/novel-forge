import { useLayoutEffect, useRef } from 'react'
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/* ---------- 表单控件 ---------- */

const controlBase =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-body text-ink outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] placeholder:text-ink-soft/85 focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:bg-paper-deep'

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cls(controlBase, className)} />
}

/**
 * 多行输入。默认固定高度 + 可拖动；传 grow 就随内容长高（最少一行，最多 24rem 后内部滚动）。
 *
 * 为什么要 grow：设定、大纲这些列表里绝大多数条目只有一句话，固定 3 行会让
 * 一屏只剩两条，其余全是空白。正文编辑器不用这个组件（那边有自己的 min-h）。
 */
export function Textarea({
  className,
  grow,
  value,
  onChange,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { grow?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const full = el.scrollHeight
    el.style.height = `${Math.min(full, 384)}px`
    // scrollHeight 会向上取整，正好等于上限时也会判成溢出，白多一条滚动条；
    // 只有真的超过上限才交出滚动权，否则直接裁掉。
    el.style.overflowY = full > 384 ? 'auto' : 'hidden'
  }
  // 无依赖：每次渲染都对一遍，值可能是外部改的（撤销、切条、载入草稿）
  useLayoutEffect(() => {
    if (grow) fit()
  })
  return (
    <textarea
      {...rest}
      ref={ref}
      value={value}
      onChange={(e) => {
        onChange?.(e)
        if (grow) fit()
      }}
      className={cls(
        controlBase,
        'leading-relaxed',
        grow ? 'resize-none' : 'resize-y',
        className,
      )}
    />
  )
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cls(controlBase, 'cursor-pointer', className)}>
      {children}
    </select>
  )
}

export function Field({
  label,
  hint,
  required,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cls('block', className)}>
      <span className="mb-1.5 flex items-baseline gap-1 text-xs font-medium text-ink-soft">
        {label}
        {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-relaxed text-ink-soft/85">{hint}</span>}
    </label>
  )
}

/* ---------- 按钮 ---------- */

type Variant = 'primary' | 'outline' | 'ghost' | 'danger'
type Size = 'xs' | 'sm' | 'md'

/**
 * 尺寸用固定高度而不是 py：高度一致，排在一行才不会一高一低。
 * xs 专给表格行内、徽标旁的小操作；md 是默认档。
 */
const sizes: Record<Size, string> = {
  xs: 'h-6 gap-1 rounded-md px-1.5 text-[11px]',
  sm: 'h-7 gap-1 rounded-md px-2 text-[11px]',
  md: 'h-8 gap-1.5 rounded-lg px-3 text-xs',
}

const variants: Record<Variant, string> = {
  primary: 'bg-brand text-surface shadow-sm hover:bg-brand-deep active:bg-brand-deep',
  outline: 'border border-line bg-surface text-ink hover:border-ink-soft/50 hover-row active:bg-paper-deep',
  ghost: 'text-ink-soft hover-solid hover:text-ink active:bg-line/60',
  // 危险操作要一眼看出是红的，但不能比主操作更抢：浅红底 + 红描边
  danger: 'border border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100 active:bg-red-200/70',
}

export function Btn({
  variant = 'outline',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: Size
  /** 仅图标：左右内边距拉平，变成一个方块 */
  icon?: boolean
}) {
  return (
    <button
      {...rest}
      className={cls(
        // after 是给自己扩的点击热区：视觉不变，手指按得中
        'relative inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium',
        'after:absolute after:-inset-1 after:content-[""]',
        'transition-[color,background-color,border-color,box-shadow,transform] duration-150',
        'active:translate-y-px disabled:pointer-events-none disabled:opacity-40',
        sizes[size],
        icon && 'px-0',
        icon && (size === 'md' ? 'w-8' : size === 'sm' ? 'w-7' : 'w-6'),
        variants[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}

/* ---------- 容器 ---------- */

/**
 * 卡片：全站统一的承载单元。三级高度，纸面一层纹理。
 *
 * primary   抬起来的主卡（elev-2），一屏里只该有一两张
 * secondary 贴合的次卡（elev-1 + 半透明纸面），用来衬托主卡
 * inline    没有卡片壳，只有一条上分隔线，用于「同一组里继续往下看」的段落
 */
export function Card({
  title,
  desc,
  actions,
  children,
  className,
  bodyClassName,
  accent,
  interactive,
  level = 'primary',
  index,
}: {
  title?: ReactNode
  desc?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  /** 标题左侧的小色条，用来区分模块类别 */
  accent?: 'brand' | 'warn' | 'neutral'
  /** 整卡可点时才传：hover 抬 1px，给「这张卡能进去」的暗示 */
  interactive?: boolean
  level?: 'primary' | 'secondary' | 'inline'
  /** 有信息含义的编号（步骤号、卷号）；纯装饰别传 */
  index?: string
}) {
  const bar = { brand: 'bg-brand', warn: 'bg-amber-500', neutral: 'bg-ink-soft/30' }[accent ?? 'brand']
  const shell =
    level === 'primary'
      ? 'card-primary tex bg-surface'
      : level === 'secondary'
        ? 'card-secondary tex'
        : 'card-inline'
  return (
    <section
      className={cls(
        shell,
        level === 'inline' && 'rounded-none',
        interactive && level !== 'inline' && 'card-lift cursor-pointer',
        className,
      )}
    >
      {(title || actions) && (
        <header
          className={cls(
            'flex flex-wrap items-start justify-between gap-x-4 gap-y-2',
            level === 'inline' ? 'pb-2' : 'px-5 pb-2.5 pt-4',
          )}
        >
          <div className="min-w-[10rem] flex-1">
            <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
              {index && (
                <span className="font-serif text-small tabular-nums text-accent" aria-hidden>
                  {index}
                </span>
              )}
              {title && <span className={cls('h-3 w-[3px] shrink-0 rounded-full', bar)} />}
              {title}
            </h2>
            {desc && <p className="mt-1 max-w-3xl text-small leading-relaxed text-ink-soft">{desc}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
        </header>
      )}
      <div
        className={cls(
          level === 'inline' ? 'pb-1' : 'px-5 pb-5',
          level !== 'inline' && (title ? 'pt-1' : 'pt-5'),
          bodyClassName,
        )}
      >
        {children}
      </div>
    </section>
  )
}

/** 兼容旧调用：原来的 Section 现在就是卡片 */
export function Section({
  title,
  desc,
  actions,
  children,
  className,
  level,
}: {
  title: ReactNode
  desc?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  level?: 'primary' | 'secondary' | 'inline'
}) {
  return (
    <Card title={title} desc={desc} actions={actions} className={className} level={level}>
      {children}
    </Card>
  )
}

/** 页面标题：阶段号 + 一句话说清这一页干什么，右侧放该页的主操作 */
export function PageHeader({
  step,
  title,
  desc,
  actions,
}: {
  step?: string
  title: string
  desc?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          {step && (
            <span className="press grid h-[22px] min-w-[22px] place-items-center rounded-[6px] bg-paper-deep px-1 text-micro font-semibold tracking-[0.06em] text-accent">
              {step}
            </span>
          )}
          <h1 className="font-serif text-h1 font-semibold tracking-tight text-ink">{title}</h1>
        </div>
        {desc && <p className="mt-1.5 max-w-3xl text-small leading-relaxed text-ink-soft">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>
  )
}

/**
 * 统计卡：一个数 + 一句口径说明。
 * 一屏只给一个 emphasis —— 主数字 40px 衬线，其余 22px，靠大小分主次而不是靠颜色。
 */
export function StatCard({
  label,
  value,
  unit,
  hint,
  tone = 'brand',
  emphasis,
}: {
  label: string
  value: ReactNode
  unit?: string
  hint?: ReactNode
  tone?: 'brand' | 'warn' | 'danger' | 'neutral'
  emphasis?: boolean
}) {
  const dot = {
    brand: 'bg-brand',
    warn: 'bg-amber-500',
    danger: 'bg-red-500',
    neutral: 'bg-ink-soft/40',
  }[tone]
  return (
    <div
      className={cls(
        'tex',
        emphasis ? 'card-primary bg-surface px-5 py-4' : 'card-secondary px-4 py-3.5',
      )}
    >
      <div className="flex items-center gap-1.5 text-micro tracking-[0.04em] text-ink-soft">
        <span className={cls('h-1.5 w-1.5 rounded-full', dot)} />
        {label}
      </div>
      <div className={cls('flex items-baseline gap-1', emphasis ? 'mt-2' : 'mt-1.5')}>
        <span
          className={cls(
            'font-serif leading-none tracking-tight text-ink',
            emphasis ? 'text-[40px]' : 'text-[22px]',
          )}
        >
          {value}
        </span>
        {unit && <span className="text-micro text-ink-soft">{unit}</span>}
      </div>
      {hint && (
        <div className={cls('text-micro leading-relaxed text-ink-soft/85', emphasis ? 'mt-2' : 'mt-1.5')}>
          {hint}
        </div>
      )}
    </div>
  )
}

/** 环形进度：总览页那个 52.9% */
export function ProgressRing({
  pct,
  size = 96,
  stroke = 9,
  children,
}: {
  pct: number
  size?: number
  stroke?: number
  children?: ReactNode
}) {
  const safe = Math.max(0, Math.min(100, Math.round(pct * 10) / 10))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="ring-grow -rotate-90" style={{ ['--ring-c' as string]: c }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - safe / 100)}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        {children ?? <span className="font-serif text-base text-ink">{safe}%</span>}
      </div>
    </div>
  )
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'brand' | 'warn' | 'danger' | 'muted'
}) {
  const tones = {
    neutral: 'bg-paper-deep text-ink-soft',
    brand: 'bg-brand/10 text-brand',
    warn: 'bg-amber-100 text-amber-800',
    danger: 'bg-red-100 text-red-700',
    muted: 'bg-transparent text-ink-soft/85 ring-1 ring-inset ring-line',
  }
  return (
    <span
      className={cls(
        'inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-micro font-medium tracking-[0.06em]',
        tones[tone],
      )}
    >
      {children}
    </span>
  )
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line/90 px-4 py-8 text-center text-small leading-relaxed text-ink-soft">
      {children}
    </div>
  )
}

/* ---------- 加载态 ---------- */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cls('animate-pulse rounded-lg bg-paper-deep', className)} />
}

/**
 * 页面骨架：形状照着真页面搭（页头 → 统计卡 → 主卡 → 行），
 * 数据到位时只是「填进去」，不会先塌成一块灰再弹开。
 */
export function PageSkeleton({
  stats = 0,
  rows = 0,
  main = 'h-56',
}: {
  stats?: number
  rows?: number
  main?: string
}) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-5 w-52" />
        <Skeleton className="h-3 w-full max-w-xl" />
      </div>
      {stats > 0 && (
        <div className={cls('grid gap-3', stats >= 4 ? 'sm:grid-cols-2 md:grid-cols-4' : 'sm:grid-cols-2 md:grid-cols-3')}>
          {Array.from({ length: stats }).map((_, i) => (
            <Skeleton key={i} className="h-[86px] rounded-2xl" />
          ))}
        </div>
      )}
      <Skeleton className={cls('rounded-2xl', main)} />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 rounded-xl" />
      ))}
    </div>
  )
}
