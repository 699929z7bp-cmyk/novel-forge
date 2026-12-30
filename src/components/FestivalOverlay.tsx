import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { activeFestival, readFestivalPreview, type FestivalMeta } from '../lib/festival'

/** 确定性伪随机：同一索引同一盐值结果恒定，避免每次渲染位置/时长跳变 */
function pseudo(i: number, salt: number): number {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return v - Math.floor(v)
}

interface ParticleProps {
  count: number
  palette: string[]
  size: [number, number]
  dur: [number, number]
  sway: number
  radius: string
  salt?: number
  /** 形状类：fest-flake / fest-leaf / fest-confetti / fest-heart / fest-spark4 / fest-bokeh */
  extra?: string
  /** 只铺在画面上半部分（0–1），给「天上才有的东西」用 */
  topBand?: number
}

function Particles({ count, palette, size, dur, sway, radius, salt = 0, extra, topBand }: ParticleProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const j = i + salt * 100
        const style = {
          '--x': `${(pseudo(j, 3) * 100).toFixed(2)}%`,
          '--pc': palette[i % palette.length],
          '--size': `${(size[0] + pseudo(j, 11) * (size[1] - size[0])).toFixed(1)}px`,
          '--dur': `${(dur[0] + pseudo(j, 13) * (dur[1] - dur[0])).toFixed(1)}s`,
          '--delay': `-${(pseudo(j, 7) * dur[1]).toFixed(1)}s`,
          '--sway': `${((pseudo(j, 17) - 0.5) * 2 * sway).toFixed(0)}px`,
          '--radius': radius,
          ...(topBand ? { top: `${(pseudo(j, 23) * topBand * 100).toFixed(1)}%` } : null),
        } as CSSProperties
        return <span key={i} className={extra ? `fest-particle ${extra}` : 'fest-particle'} style={style} />
      })}
    </>
  )
}

/** 星点：只闪不落，给夜空、星火与桥用 */
function Sparks({ count, palette, salt = 0, size = [2.6, 6.2] }: { count: number; palette: string[]; salt?: number; size?: [number, number] }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const j = i + salt * 100
        return (
          <span
            key={i}
            className="fest-star"
            style={
              {
                left: `${(pseudo(j, 3) * 100).toFixed(2)}%`,
                top: `${(pseudo(j, 5) * 78).toFixed(2)}%`,
                '--size': `${(size[0] + pseudo(j, 11) * (size[1] - size[0])).toFixed(1)}px`,
                '--dur': `${(2 + pseudo(j, 13) * 3).toFixed(1)}s`,
                '--delay': `${(pseudo(j, 7) * 3).toFixed(1)}s`,
                '--c': palette[i % palette.length],
              } as CSSProperties
            }
          />
        )
      })}
    </>
  )
}

/**
 * 顶栏下沿的悬挂带：小灯笼（春节 / 元宵）或三角彩旗（国庆 / 跨年）。
 * 挂在 56px 下沿，正好落进页面标题上方那条留白，不盖顶栏按钮。
 * 灯笼分三档大小交替，一串里才有节奏；一样大的九只看着像印刷品。
 */
const LANTERN_SIZES = ['lg', 'md', 'sm', 'md', 'lg', 'md', 'sm', 'md', 'lg'] as const

function HangRow({
  count,
  kind,
  palette,
  sizes = LANTERN_SIZES,
}: {
  count: number
  kind: 'lantern' | 'flag'
  palette: string[]
  sizes?: readonly string[]
}) {
  return (
    <div className="fest-hang" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        // 从 22% 起排：左边 22% 是侧栏，挂饰压到项目卡片上像是画错了
        const t = 0.22 + ((i + 0.5) / count) * 0.75
        const style = {
          left: `${(t * 100).toFixed(2)}%`,
          '--pc': palette[i % palette.length],
          '--c': palette[i % palette.length],
          '--drop': `${(2 + pseudo(i, 19) * 4).toFixed(0)}px`,
          '--d': `${((i % 5) * 0.55).toFixed(2)}s`,
        } as CSSProperties
        return kind === 'lantern' ? (
          <span key={i} className={`fest-hang-lantern ${sizes[i % sizes.length]}`} style={style}>
            <i />
          </span>
        ) : (
          <span key={i} className="fest-flag" style={style} />
        )
      })}
    </div>
  )
}

/** 元宵的主角：宫灯。六角灯身 + 上下两道金箍 + 长穗，和春节的红灯笼分开 */
function PalaceLanterns() {
  const spots = [
    { left: '30%', pc: '#d2691e', d: '0s' },
    { left: '52%', pc: '#c85f18', d: '-1.6s' },
    { left: '74%', pc: '#d2691e', d: '-3.1s' },
  ]
  return (
    <div className="fest-hang" aria-hidden>
      {spots.map((s, i) => (
        <span key={i} className="fest-palace" style={{ left: s.left, '--pc': s.pc, '--d': s.d } as CSSProperties}>
          <i />
        </span>
      ))}
    </div>
  )
}

/* ---------------- 圣诞专用装饰 ---------------- */

/** 灯串与松枝共用的下垂曲线：贴着窗口上沿的一串浅弧，灯必须长在线上 */
const sagY = (t: number) => 8 + Math.sin(t * Math.PI * 3.2) * 4

const LIGHT_COLORS = ['#e5322d', '#f2c14e', '#2f9e6a', '#4a90d9', '#f7f2e7']
const LIGHTS = 20

function Garland() {
  const d = Array.from({ length: 81 }, (_, i) => {
    const t = i / 80
    return `${i ? 'L' : 'M'}${(t * 100).toFixed(2)},${sagY(t).toFixed(2)}`
  }).join(' ')

  return (
    <div className="fest-garland" aria-hidden>
      <svg viewBox="0 0 100 20" preserveAspectRatio="none">
        {/* 松枝：粗一点的深绿当针叶，细金线当电线，灯就挂在这条线上 */}
        <path d={d} fill="none" stroke="var(--fest-pine)" strokeWidth="3.2" strokeLinecap="round" opacity="0.3" vectorEffect="non-scaling-stroke" />
        <path d={d} fill="none" stroke="var(--fest-gold)" strokeWidth="1" opacity="0.6" vectorEffect="non-scaling-stroke" />
      </svg>
      {Array.from({ length: LIGHTS }, (_, i) => {
        const t = (i + 0.5) / LIGHTS
        return (
          <span
            key={i}
            className="fest-light"
            style={
              {
                left: `${(t * 100).toFixed(2)}%`,
                top: `${((sagY(t) / 20) * 100).toFixed(2)}%`,
                '--c': LIGHT_COLORS[i % LIGHT_COLORS.length],
                '--d': `${((i % 6) * 0.42).toFixed(2)}s`,
              } as CSSProperties
            }
          />
        )
      })}
    </div>
  )
}

function Snow() {
  return (
    <>
      {/* 远 / 中 / 近三层：远层小而成群、近层大且带虚化，落下来才有纵深。
          形状是六角雪片，不是白点——白点在浅色纸上看着像噪点。 */}
      <div className="fest-snow-layer far">
        <Particles count={34} palette={['var(--fest-snow)', '#e6f0f8']} size={[4, 6]}  dur={[20, 28]} sway={26} radius="50%" salt={1} extra="fest-flake" />
      </div>
      <div className="fest-snow-layer mid">
        <Particles count={26} palette={['var(--fest-snow)', '#eaf4fb']} size={[6, 9]}  dur={[13, 18]} sway={30} radius="50%" salt={2} extra="fest-flake" />
      </div>
      <div className="fest-snow-layer near">
        <Particles count={16} palette={['var(--fest-snow)']} size={[10, 14]}  dur={[9, 13]} sway={36} radius="50%" salt={3} extra="fest-flake" />
      </div>
    </>
  )
}

/* ---------------- 七夕：星河 + 鹊桥 ---------------- */

/**
 * 星河不是一块紫色渐变的背景布：一条带子（外晕）+ 一道内芯（亮带）+ 六十来颗
 * 大小明暗不一的星 + 牛郎织女两颗带十字光晕的主星 + 一串拱起来的鹊桥点。
 */
function StarRiver() {
  const stars = Array.from({ length: 64 }, (_, i) => {
    const x = pseudo(i, 21) * 100
    // 带子中间密、两边稀：把 y 往中线挤一挤
    const raw = pseudo(i, 23)
    const y = 50 + (raw - 0.5) * (raw < 0.5 ? 34 : 42)
    const s = 1.2 + pseudo(i, 25) * 2.4
    const d = 2.2 + pseudo(i, 27) * 3.6
    const delay = pseudo(i, 29) * 4
    return (
      <span
        key={i}
        className={i % 9 === 0 ? 'fest-river-star is-gold' : 'fest-river-star'}
        style={
          {
            left: `${x.toFixed(2)}%`,
            top: `${y.toFixed(2)}%`,
            '--size': `${s.toFixed(1)}px`,
            '--dur': `${d.toFixed(1)}s`,
            '--delay': `${delay.toFixed(1)}s`,
            '--c': i % 9 === 0 ? '#f0d98a' : i % 4 === 0 ? '#c9b8ff' : '#ffffff',
          } as CSSProperties
        }
      />
    )
  })

  return (
    <div className="fest-river" aria-hidden>
      {/* 三团极淡的星云：紫、粉、蓝，压在星带下面。没有它们，星河就是一条色带 */}
      <span
        className="fest-nebula"
        style={{ left: '36%', top: '6%', width: '200px', height: '130px', background: 'radial-gradient(circle, color-mix(in srgb, #b9a6ff 46%, transparent), transparent 66%)' }}
      />
      <span
        className="fest-nebula"
        style={{ left: '56%', top: '36%', width: '158px', height: '104px', background: 'radial-gradient(circle, color-mix(in srgb, #ffb3d1 34%, transparent), transparent 68%)' }}
      />
      <span
        className="fest-nebula"
        style={{ left: '80%', top: '4%', width: '150px', height: '100px', background: 'radial-gradient(circle, color-mix(in srgb, #9fd6ff 36%, transparent), transparent 68%)' }}
      />
      <div className="fest-river-band" />
      <div className="fest-river-core" />
      {stars}
      {/* 织女在左、牛郎在右，隔河相望 */}
      <span className="fest-hero-star" style={{ left: '34%', top: '54%' }} />
      <span className="fest-hero-star" style={{ left: '80%', top: '32%' }} />
      <div className="fest-bridge">
        {Array.from({ length: 11 }, (_, i) => {
          const t = i / 10
          return (
            <i
              key={i}
              style={
                {
                  left: `${(t * 100).toFixed(2)}%`,
                  top: `${(86 - Math.sin(t * Math.PI) * 38).toFixed(2)}%`,
                  '--delay': `${(i * 0.18).toFixed(2)}s`,
                } as CSSProperties
              }
            />
          )
        })}
      </div>
    </div>
  )
}

/** 烟花（国庆 / 跨年）：一颗亮点带十二道星芒，用 em 让整朵随字号缩放 */
function Fireworks({ spots }: { spots: { left: string; top: string; r: number; c: string; delay: string; dur?: string }[] }) {
  return (
    <>
      {spots.map((s, i) => (
        <span
          key={i}
          className="fest-burst"
          style={{ left: s.left, top: s.top, '--r': `${s.r}px`, '--c': s.c, '--delay': s.delay, '--dur': s.dur ?? '7.5s' } as CSSProperties}
        />
      ))}
    </>
  )
}

/* ---------------- 各节日的专用装饰 ---------------- */

/** 中秋的云：三层柔光椭圆横着慢慢漂，月亮才不是一张贴纸 */
function Clouds() {
  return (
    <>
      <span className="fest-cloud" style={{ top: '84px', right: '210px', '--w': '230px', '--dx': '-48px', '--dur': '58s' } as CSSProperties} />
      <span className="fest-cloud" style={{ top: '118px', right: '-6px', '--w': '150px', '--dx': '34px', '--dur': '41s', '--delay': '-12s' } as CSSProperties} />
      <span className="fest-cloud" style={{ top: '150px', right: '150px', '--w': '110px', '--dx': '-26px', '--dur': '33s', '--delay': '-19s' } as CSSProperties} />
    </>
  )
}

/**
 * 装饰按节日分派。原则一样：都挂在顶栏下沿或四角，不压正文、不挡按钮；
 * 颜色一律走 CSS 变量，换节日只换色不换结构。
 */
function Decor({ meta }: { meta: FestivalMeta }) {
  switch (meta.id) {
    case 'christmas':
      return (
        <>
          <Garland />
          <Snow />
        </>
      )
    case 'spring':
      // 春节：一排红灯笼（三档大小）+ 碎金（四角星，不是圆点）
      return (
        <>
          <HangRow count={9} kind="lantern" palette={['#c0392b', '#b5301f', '#c8402f']} />
          <Particles count={22} palette={['#e8b84b', '#f6d68a', '#d9a441']} size={[4, 7]} dur={[9, 14]} sway={22} radius="50%" salt={4} extra="fest-spark4" />
        </>
      )
    case 'lantern':
      // 元宵：三盏宫灯压在中间，两串小灯笼在两侧，暖光点补气氛
      return (
        <>
          <HangRow count={3} kind="lantern" palette={['#d2691e', '#e07b2b']} sizes={['sm', 'md', 'sm']} />
          <PalaceLanterns />
          <Particles count={18} palette={['#f0c06a', '#ffe6b8', '#e8a75b']} size={[3, 6]} dur={[10, 15]} sway={26} radius="50%" salt={5} extra="fest-spark4" />
        </>
      )
    case 'midautumn':
      return (
        <>
          <div className="fest-moon" />
          <Clouds />
          {/* 桂花：金色四点小星，落在画面上半部 */}
          <Particles count={20} palette={['#e0b34e', '#f0d98a', '#d9a441']} size={[5, 9]} dur={[10, 15]} sway={22} radius="50%" salt={6} extra="fest-spark4" />
        </>
      )
    case 'qixi':
      return (
        <>
          <StarRiver />
          <Particles count={10} palette={['#e8a7b8', '#d65a7a', '#f3c6d1']} size={[7, 10]} dur={[11, 16]} sway={22} radius="50% 40%" salt={7} extra="fest-petal" />
        </>
      )
    case 'national':
      return (
        <>
          <HangRow count={16} kind="flag" palette={['#c8161d', '#e8b84b']} />
          <div className="fest-streamer" />
          <Fireworks
            spots={[
              { left: '24%', top: '110px', r: 34, c: '#e0363c', delay: '0s' },
              { left: '58%', top: '84px', r: 26, c: '#f5cb6b', delay: '-2.4s', dur: '8.2s' },
              { left: '82%', top: '138px', r: 19, c: '#fff3d0', delay: '-4.6s', dur: '9.4s' },
              { left: '41%', top: '176px', r: 14, c: '#e8b84b', delay: '-6.2s', dur: '10.2s' },
            ]}
          />
          <Sparks count={16} palette={['#c8161d', '#e8b84b', '#e08b1f']} salt={2} />
        </>
      )
    case 'newyear':
      return (
        <>
          <HangRow count={16} kind="flag" palette={['#3b5bdb', '#e8b84b', '#8aa4ff']} />
          <Fireworks
            spots={[
              { left: '30%', top: '118px', r: 30, c: '#8aa4ff', delay: '-0.8s' },
              { left: '66%', top: '92px', r: 23, c: '#f5cb6b', delay: '-3.4s', dur: '8.6s' },
              { left: '86%', top: '164px', r: 15, c: '#dfe6ff', delay: '-5.8s', dur: '9.8s' },
            ]}
          />
          <Sparks count={14} palette={['#3b5bdb', '#e8b84b', '#7a86f0']} salt={3} />
          <Particles
            count={22}
            palette={['#e8b84b', '#c0392b', '#4cb8a8', '#3b5bdb', '#d65a7a']}
            size={[6, 11]}
            dur={[7, 11]}
            sway={30}
            radius="2px"
            salt={9}
            extra="fest-confetti"
          />
        </>
      )
    case 'valentine':
      return (
        <>
          <Particles count={16} palette={['#d65a7a', '#e8a7b8', '#c9436a']} size={[12, 20]} dur={[9, 14]} sway={26} radius="50%" extra="fest-heart" salt={10} />
          {/* 散景：几团虚光垫在心后面，画面才不空 */}
          <Particles count={9} palette={['#f3c6d1', '#e8a7b8', '#f7dde3']} size={[18, 34]} dur={[14, 20]} sway={16} radius="50%" salt={11} extra="fest-bokeh" />
        </>
      )
    case 'dragon':
      return (
        <>
          <div className="fest-ribbon" />
          <Particles count={20} palette={['#6b9e3f', '#2f7d5b', '#8fb86a']} size={[12, 19]} dur={[8, 13]} sway={26} radius="50% 10%" salt={12} extra="fest-leaf" />
        </>
      )
    default:
      return null
  }
}

/**
 * 全局节日氛围层：命中节日时在 <html> 挂 data-festival，并铺一层不交互的装饰。
 * 不命中或开关关闭时返回 null，也不留下任何属性。
 * 监听 nf:festival 事件：设置页切换开关 / 换试看节日后，同标签内即时重算，不必刷新。
 */
export function FestivalOverlay() {
  const [meta, setMeta] = useState<FestivalMeta | null>(() => activeFestival())

  useEffect(() => {
    const refresh = () => setMeta(activeFestival())
    window.addEventListener('nf:festival', refresh)
    return () => window.removeEventListener('nf:festival', refresh)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    if (meta) root.setAttribute('data-festival', meta.id)
    else root.removeAttribute('data-festival')
    return () => root.removeAttribute('data-festival')
  }, [meta])

  if (!meta) return null
  return (
    <div className="fest-overlay" aria-hidden="true">
      {/* 每个节日都有的一层顶部色雾：白纸上只靠小装饰，远看什么也没有 */}
      <div className="fest-wash" />
      <Decor meta={meta} />
    </div>
  )
}

/**
 * 页头那枚节日徽标：只写节日名，tagline 挂在 title 上。
 * 节日氛围本来靠颜色与装饰说话，再加一句诗会把顶栏挤乱。
 */
export function FestivalBadge() {
  const [meta, setMeta] = useState<FestivalMeta | null>(() => activeFestival())

  useEffect(() => {
    const refresh = () => setMeta(activeFestival())
    window.addEventListener('nf:festival', refresh)
    return () => window.removeEventListener('nf:festival', refresh)
  }, [])

  if (!meta) return null
  // 试看时要说清「这不是今天」，否则十二月挂个「中秋」像 bug。
  // D-09：不再写「试看」二字 —— 那是给我们自己调试用的状态词，出现在作者顶栏里就是 bug 提示。
  // 改用虚线描边 + title，描边本身就把「临时的、不是今天」说完了。
  const previewing = readFestivalPreview() === meta.id
  return (
    <span
      className={`fest-badge inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-small leading-none${
        previewing ? ' is-preview' : ''
      }`}
      title={`${meta.name} · ${meta.tagline}${previewing ? ' · 试看中（设置 → 节日氛围里可切回今天）' : ''}`}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--fest-c, var(--color-accent))' }} />
      {/* S-13：名字只在宽容器出现。960 下只剩一枚色点 —— 节日是彩蛋，不该占顶栏 7% 宽度 */}
      <span className="fest-badge-name">{meta.name}</span>
    </span>
  )
}
