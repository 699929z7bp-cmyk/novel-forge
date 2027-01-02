import { Children, cloneElement, isValidElement, useId, useLayoutEffect, useRef, useState } from 'react'
import { PrevStepLink } from './PrevStepLink'
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  RefObject,
  SelectHTMLAttributes,
  TdHTMLAttributes,
  TextareaHTMLAttributes,
  ThHTMLAttributes,
} from 'react'

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/* ---------- 表单控件 ---------- */

const controlBase = 'ctl w-full rounded-lg px-3 py-2 text-body text-ink outline-none placeholder:text-ink-soft/85 '
/** 同 controlBase，但不带 w-full：给需要自己定宽的下拉 / 输入框用，省掉外面再套一层定宽 div */
const controlBaseAuto = 'ctl rounded-lg px-3 py-2 text-body text-ink outline-none placeholder:text-ink-soft/85 '

/* ---------- 数据表格单元格样式（细纲宽表等自研表格共用，单一真源） ---------- */
/** 行内输入框：透明底、聚焦才显边框，避免整表都是输入框框线 */
export const tableCell = 'w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-small outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-line focus:border-brand focus:bg-surface placeholder:text-ink-soft/85'
/** 表头基础样式；表头下沿的线与投影由 .head-sticky（index.css）提供 */
export const tableTh = 'head-sticky whitespace-nowrap px-2 py-2 text-left text-small font-medium text-ink-soft'
/** 黏住顶部的表头单元格：不透明底，否则行内容会从字下穿过 */
export const tableThSticky = `${tableTh} sticky top-0 z-20 bg-paper`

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

export function Select({
  className,
  children,
  compact,
  width = 'full',
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean; width?: 'full' | 'auto' }) {
  // compact：表格行内/工具栏等紧凑下拉，只要焦点态和自绘箭头（ctl + ctl-select），
  // 不带 controlBase 的 w-full/px-3/text-body，避免撑破原尺寸。
  //
  // 定高（h-7 / h-8）的下拉要多挂 ctl-select-fixedh：这类盒子里 py-2 上下各啃 8px，
  // 28px 只剩 12px 给字，看起来就是「只看到半个字」。竖向内边距归零由 CSS 负责，
  // 因为组件类不带 layer，能压过 Tailwind 的 py-*（试过 py-0，被 py-2 盖掉）。
  const fixedH = /\bh-\d/.test(className ?? '')
  return (
    <select
      {...rest}
      className={cls(
        compact ? 'ctl' : width === 'auto' ? controlBaseAuto : controlBase,
        'ctl-select',
        fixedH && 'ctl-select-fixedh',
        className,
      )}
    >
      {children}
    </select>
  )
}

export function Field({
  id,
  label,
  hint,
  required,
  children,
  className,
  error,
  ok,
}: {
  /** 给体检结果一个落点：点「还差哪项」时按 id 滚过去并聚焦 */
  id?: string
  /** 标题行：允许传节点，页面才能把「3 / 5」这类计数挂在同一行右端（占位与 Field 的 ✓ 一致） */
  label: ReactNode
  hint?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
  /** 有错才传：输入框转红边，提示位换成这条错误，hint 暂时让位 */
  error?: ReactNode
  /** 填对了给一个极小对勾，不占位、不喊话 */
  ok?: boolean
}) {
  const uid = useId()
  /*
   * 不用 <label> 把标题、控件、提示整段包住：
   * 一旦 Field 里放了两个可交互控件（复选组、输入 + 按钮），点提示文字会误触第一个控件，
   * 读屏也会把整段说明当成控件的名字念一遍。
   * 改成标题单独一个节点，用 aria-labelledby 指给第一个控件；控件本身仍是原生 input/select。
   */
  const items = Children.toArray(children)
  const first = items[0]
  const errId = error ? `${uid}-err` : undefined
  const control = isValidElement<Record<string, unknown>>(first)
    ? cloneElement(first, {
        'aria-labelledby': uid,
        ...(error ? { 'aria-invalid': true, 'aria-describedby': errId } : {}),
      })
    : first
  return (
    <div id={id} className={cls('block scroll-mt-28', className, error ? 'is-invalid' : undefined)}>
      <span id={uid} className="mb-1.5 flex items-baseline gap-1 text-small font-medium tracking-[0.02em] text-ink-soft">
        {label}
        {required && <span className="text-danger-dot">*</span>}
        {ok && !error && <span className="ml-auto text-label font-normal text-brand">✓</span>}
      </span>
      {items.map((item, i) => (i === 0 ? control : item))}
      {error ? (
        <span id={errId} className="mt-1 block text-label leading-relaxed text-danger-ink">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-label leading-relaxed text-ink-soft/85">{hint}</span>
      ) : null}
    </div>
  )
}

/* ---------- 按钮 ---------- */

type Variant = 'primary' | 'outline' | 'ghost' | 'danger'
type Size = 'xs' | 'toolbar' | 'sm' | 'md'

/**
 * 尺寸用固定高度而不是 py：高度一致，排在一行才不会一高一低。
 * xs 专给表格行内、徽标旁的小操作；md 是默认档。
 * toolbar 与 sm 同高但左右更紧、圆角更小——密集工具栏里一排放五六个按钮时不显得松散。
 *
 * xs 从 24 提到 28（0.9.0 全站终检）：24px 是「鼠标要点两次」的尺寸，而写作软件的用户里
 * 有大量 40 岁以上作者。28 是全站控件的最小可点高度，表格行内也不例外——行高本来就是 28，
 * 不会撑开表格。
 */
const sizes: Record<Size, string> = {
  xs: 'h-7 gap-1 rounded-md px-1.5 text-small',
  toolbar: 'h-7 gap-1 rounded-md px-1.5 text-small',
  sm: 'h-7 gap-1 rounded-md px-2 text-small',
  md: 'h-8 gap-1.5 rounded-lg px-3 text-small',
}

/**
 * outline 与 ghost 的差别要一眼可辨：outline 有常驻纸面 + 描边（是个「块」），
 * ghost 没有常驻边界，只在 hover/按下时浮出一条淡边（是个「动作」）。
 * 密集工具栏里靠这个区分「能点的按钮」和「次要动作」，不再全靠颜色深浅猜。
 */
const variants: Record<Variant, string> = {
  primary: 'btn-solid text-surface',
  outline: 'btn-paper text-ink',
  ghost: 'text-ink-soft hover-solid hover:text-ink active:bg-line/60',
  // 危险操作要一眼看出是红的，但不能比主操作更抢：浅红底 + 红描边
  danger: 'border border-danger-line bg-danger-bg text-danger-ink hover:border-danger-line-strong hover:bg-danger-bg-strong active:bg-danger-bg-strong/70',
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
        // after 是给自己扩的点击热区：视觉不变，鼠标和键盘之外的点选也更容易命中
        'relative inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium',
        'after:absolute after:-inset-1 after:content-[""]',
        'transition-[color,background-color,border-color,box-shadow,transform] duration-150',
        'active:translate-y-px disabled:pointer-events-none disabled:opacity-40',
        sizes[size],
        icon && 'px-0',
        icon && (size === 'md' ? 'w-8' : size === 'sm' || size === 'toolbar' ? 'w-7' : 'w-6'),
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
 * 使用边界（资深作者项目的硬规矩，别再裸写 div.rounded-xl）：
 *   primary   抬起来的主卡（elev-2）+ 半透明纸面。每页最多 1–2 张，放这一页的主对象。
 *             典型：Hero、正文编辑器、章节表、运营主面板。
 *   secondary 贴合的次卡（elev-1 + 半透明纸面），衬托主卡，放并列的信息区块。
 *             典型：统计卡、体检区、辅助说明条。
 *   inline    没有卡片壳，只有一条上分隔线，用于「同一组里继续往下看」的段落。
 *             典型：列表项内嵌、折叠详情、连续的小节。
 *
 * 判断口诀：这页的主角是谁 → primary；和主角并列的块 → secondary；
 * 主角内部的连续段落 → inline。只是「一块浅底说明」够不上卡片语义时，用 .panel 原子类。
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
  id,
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
  /** 锚点 id：长文档（法律页等）用它做目录跳转 */
  id?: string
}) {
  const bar = { brand: 'bg-brand', warn: 'bg-warn-dot', neutral: 'bg-ink-soft/60' }[accent ?? 'brand']
  const shell =
    level === 'primary'
      ? 'card-primary tex bg-surface'
      : level === 'secondary'
        ? 'card-secondary tex'
        : 'card-inline'
  const head = (
    <header
      className={cls(
        'flex flex-wrap items-start justify-between gap-x-4 gap-y-2',
        level === 'inline' ? 'pb-2' : 'px-5 pb-2.5 pt-4',
      )}
    >
      <div className="flex-1 min-w-[10rem]">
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
  )
  const body = (
    <div
      className={cls(
        level === 'inline' ? 'pb-1' : 'px-5 pb-5',
        level !== 'inline' && (title ? 'pt-1' : 'pt-5'),
        bodyClassName,
      )}
    >
      {children}
    </div>
  )
  return (
    <section
      id={id}
      className={cls(
        shell,
        level === 'inline' && 'rounded-none',
        interactive && level !== 'inline' && 'card-lift cursor-pointer',
        className,
      )}
    >
      {(title || actions) && head}
      {body}
    </section>
  )
}

/** 兼容旧调用：原来的 Section 现在就是卡片。属性与 Card 对齐，页面不必绕过它另写裸卡片 */
export function Section({
  title,
  desc,
  actions,
  children,
  className,
  bodyClassName,
  accent,
  interactive,
  level,
  index,
  id,
}: {
  title: ReactNode
  desc?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  accent?: 'brand' | 'warn' | 'neutral'
  interactive?: boolean
  level?: 'primary' | 'secondary' | 'inline'
  index?: string
  id?: string
}) {
  return (
    <Card
      title={title}
      desc={desc}
      actions={actions}
      className={className}
      bodyClassName={bodyClassName}
      accent={accent}
      interactive={interactive}
      level={level}
      index={index}
      id={id}
    >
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
  back,
}: {
  step?: string
  title: string
  desc?: ReactNode
  actions?: ReactNode
  /** 上一站的路由：标题行最左边一个「←」，点回上一站 */
  back?: string
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          {back && <PrevStepLink to={back} />}
          {step && (
            <span className="press grid h-[22px] min-w-[22px] place-items-center rounded-[6px] bg-paper-deep px-1 text-micro font-semibold tracking-[0.06em] text-accent">
              {step}
            </span>
          )}
          <h1 className="font-serif text-h1 font-semibold tracking-tight text-ink">{title}</h1>
        </div>
        {desc && (
          <p data-testid="page-desc" className="mt-1.5 max-w-3xl text-small leading-relaxed text-ink-soft">
            {desc}
          </p>
        )}
      </div>
      {/* ml-auto：窄窗口 flex-wrap 把按钮组挤到第二行时仍贴右边，
          不会落在标题左下方（审查 L-07：960 下按钮掉到描述下面、左对齐）。 */}
      {actions && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>}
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
    warn: 'bg-warn-dot',
    danger: 'bg-danger-dot',
    neutral: 'bg-ink-soft/60',
  }[tone]
  return (
    <div
      className={cls(
        'tex',
        emphasis ? 'card-primary bg-surface px-5 py-4' : 'card-secondary px-4 py-4',
      )}
    >
      <div className="flex items-center gap-1.5 text-label tracking-[0.04em] text-ink-soft">
        <span className={cls('h-1.5 w-1.5 rounded-full', dot)} />
        {label}
      </div>
      <div className={cls('flex items-baseline gap-1', emphasis ? 'mt-2' : 'mt-1.5')}>
        <span
          className={cls(
            'font-serif leading-none tracking-tight text-ink',
            emphasis ? 'text-stat-hero' : 'text-stat-lg',
          )}
        >
          {value}
        </span>
        {unit && <span className="text-micro text-ink-soft">{unit}</span>}
      </div>
      {hint && (
        <div className={cls('text-label leading-relaxed text-ink-soft/85', emphasis ? 'mt-2' : 'mt-1.5')}>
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
  ariaLabel,
}: {
  pct: number
  size?: number
  stroke?: number
  children?: ReactNode
  /** 读屏播报的语义；不传时按通用「进度 %」播报 */
  ariaLabel?: string
}) {
  const safe = Math.max(0, Math.min(100, Math.round(pct * 10) / 10))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        role="img"
        aria-label={ariaLabel ?? `进度 ${safe}%`}
        className="ring-grow -rotate-90"
        style={{ ['--ring-c' as string]: c }}
      >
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
  dot,
  title,
}: {
  children: ReactNode
  tone?: 'neutral' | 'brand' | 'accent' | 'warn' | 'danger' | 'muted'
  /** 左边加一个状态点：只在「这条有动静」时用，纯装饰别开 */
  dot?: boolean
  /** 被折叠的次要信息放这里，鼠标悬停可见，不占视觉位 */
  title?: string
}) {
  const tones = {
    neutral: 'bg-paper-deep text-ink-soft',
    brand: 'bg-brand/8 text-brand',
    accent: 'bg-accent/12 text-accent',
    warn: 'bg-warn-bg-strong text-warn-ink-soft',
    danger: 'bg-danger-bg-strong text-danger-ink',
    muted: 'bg-transparent text-ink-soft/85 ring-1 ring-inset ring-line',
  }
  const dots = {
    neutral: 'bg-ink-soft/60',
    brand: 'bg-brand',
    accent: 'bg-accent',
    warn: 'bg-warn-dot',
    danger: 'bg-danger-dot',
    muted: 'bg-ink-soft/60',
  }
  return (
    <span
      title={title}
      className={cls(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-micro font-medium tracking-[0.06em]',
        tones[tone],
      )}
    >
      {dot && <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', dots[tone])} aria-hidden />}
      {children}
    </span>
  )
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line/90 px-4 py-7 text-center text-small leading-relaxed text-ink-soft">
      {/* 一张空纸、两行还没写的线：说的是「这里空着，等你填」，不是装饰 */}
      <svg
        aria-hidden
        viewBox="0 0 40 44"
        className="mx-auto mb-2 h-9 w-9 text-ink-soft/60"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 5.5h13.5L31 13v25.5H10z" />
        <path d="M23.5 5.5V13H31" />
        <path d="M14.5 20.5h12M14.5 26h9M14.5 31.5h6" />
      </svg>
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
        <div className={cls('grid gap-3', stats >= 4 ? 'grid-cols-4' : 'grid-cols-3')}>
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


/* ---------- 勾选 / 开关 / 分段 ---------- */

/**
 * 勾选框：外观交给 .cb（mask 画的勾，跟着 brand 变），
 * 其余属性和原生 input 一致 —— 标签、键盘、读屏都不受影响。
 */
export function Checkbox({
  className,
  size = 'md',
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: 'sm' | 'md' }) {
  return (
    <input type="checkbox" {...rest} className={cls('cb', size === 'sm' && 'cb-sm', className)} />
  )
}

/** 开关：轨道压进纸面，钮浮起来。语义用 role=switch + aria-checked */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cls('sw', className)}
    >
      <span className="sw-knob" aria-hidden />
    </button>
  )
}

/**
 * 分段：几个互斥的口径，点一下就换。
 * 只做外观与点击，不加方向键 —— 需要完整 tablist 语义的地方（设定页那种）自己用 aria-selected 配 .seg-i。
 */
/**
 * 量出当前选中项的位置与宽度，给 .seg 里那块滑片用。
 * 传进来的是容器 ref：设定页的 tablist 已经有 ref（要负责滚动到可见），这里直接复用。
 */
export function useSegThumb(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  const [t, setT] = useState<{ x: number; w: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const cur = el.querySelector<HTMLElement>('[aria-selected="true"],[aria-pressed="true"]')
      if (!cur) {
        setT(null)
        return
      }
      // offsetLeft 从边框外沿算起，滑片是相对 padding box 定位的：扣掉左侧边框，免得差 1px
      setT({ x: cur.offsetLeft - el.clientLeft, w: cur.offsetWidth })
    }
    measure()
    // 侧栏折叠、窗口变宽、字串换了，都要重新量
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
    // deps 由调用方给：选中值、标签数量这类会影响尺寸的东西
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return t
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: readonly T[]
  onChange: (next: T) => void
  label: string
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const thumb = useSegThumb(box, [value, options.length])
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={cls('seg thin-scroll overflow-x-auto', className)}
    >
      {thumb && (
        <span
          className="seg-thumb"
          aria-hidden
          style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
        />
      )}
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className="min-h-7 seg-i shrink-0 text-small"
        >
          {o}
        </button>
      ))}
    </div>
  )
}

/* ---------- 进度 / 键帽 / 标签片 / 分隔 ---------- */

/** 线性进度：沟压进去、填充受光。tone=accent 只给「今天的量」这类点缀 */
export function ProgressBar({
  value,
  max = 100,
  tone = 'brand',
  height = 4,
  className,
}: {
  value: number
  max?: number
  tone?: 'brand' | 'accent' | 'warn'
  height?: number
  className?: string
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1e-9, max)) * 100))
  /** 写满了给一次「墨落定」：末端墨珠实一档 + 一次极短的饱和脉冲 */
  const done = max > 0 && value >= max
  return (
    <span className={cls('bar', done && 'is-done', className)} style={{ height }}>
      <span
        className={cls(
          'bar-fill',
          tone === 'accent' && 'bar-fill-accent',
          tone === 'warn' && 'bar-fill-warn',
        )}
        style={{ width: `${pct}%` }}
      />
    </span>
  )
}

/** 键帽认得的修饰键：按下去时全站同名的键帽会一起沉 */
const KEY_ALIAS: Record<string, string> = {
  ctrl: 'control',
  control: 'control',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
  cmd: 'meta',
  meta: 'meta',
  '⌘': 'meta',
}

export function Kbd({ children }: { children: ReactNode }) {
  const label = typeof children === 'string' ? children.trim().toLowerCase() : ''
  return (
    <kbd className="kb" data-k={KEY_ALIAS[label]}>
      {children}
    </kbd>
  )
}

export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cls('chip', className)}>{children}</span>
}

/** 压印分隔线：中间实、两头淡，可以把一句小标嵌在中间 */
export function Divider({ children }: { children?: ReactNode }) {
  return <div className="carve my-1 select-none">{children}</div>
}


/* ---------- 表格 ----------
   表格是最容易被各页写出三套的地方：壳的滚动、表头的线、行的悬停、
   空态的位置，每换一页就重画一次。这四件收到这里，页面只管排内容。 */

/** 表格壳：横向滚动与最小宽度都交给它 */
export function TableBox({
  children,
  minWidth,
  className,
}: {
  children: ReactNode
  minWidth?: number
  className?: string
}) {
  return (
    <div className={cls('tbl overflow-x-auto thin-scroll', className)}>
      <table className="w-full border-collapse" style={minWidth ? { minWidth } : undefined}>
        {children}
      </table>
    </div>
  )
}

/** 表头：粘住时不切断行（线画在单元格上），底色比纸面浅一档 */
export function THead({ children, className }: { children: ReactNode; className?: string }) {
  // 底色交给 .tbl thead 定：浅色取纸面，深色压深一档，避免整条表头发亮
  return <thead className={cls('head-sticky border-b border-line', className)}>{children}</thead>
}

/** 表头单元：10.5px 小标 + 一点字距，读起来像栏目名而不是正文 */
export function Th({
  children,
  className,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      {...rest}
      className={cls(
        'whitespace-nowrap px-2 py-2 text-left text-small font-medium tracking-[0.04em] text-ink-soft',
        className,
      )}
    >
      {children}
    </th>
  )
}

/** 表体行：默认一条淡线，悬停整行提一档；active 用于「当前这一条」 */
export function Tr({
  children,
  active,
  className,
}: {
  children: ReactNode
  active?: boolean
  className?: string
}) {
  return (
    <tr
      className={cls(
        'hover-row border-b border-line/50 transition-colors',
        active && 'bg-brand/8',
        className,
      )}
    >
      {children}
    </tr>
  )
}

/** 表体单元：正文档字号，数字走全站等宽 */
export function Td({
  children,
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td {...rest} className={cls('px-2 py-2 text-small text-ink', className)}>
      {children}
    </td>
  )
}
