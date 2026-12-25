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
  /** 额外的类：心形这类靠 CSS 改形状的粒子从这里进来 */
  extra?: string
}

function Particles({ count, palette, size, dur, sway, radius, salt = 0, extra }: ParticleProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const j = i + salt * 100
        const style = {
          '--x': `${pseudo(j, 3) * 100}%`,
          '--pc': palette[i % palette.length],
          '--size': `${(size[0] + pseudo(j, 11) * (size[1] - size[0])).toFixed(1)}px`,
          '--dur': `${(dur[0] + pseudo(j, 13) * (dur[1] - dur[0])).toFixed(1)}s`,
          '--delay': `${(pseudo(j, 7) * dur[1]).toFixed(1)}s`,
          '--sway': `${((pseudo(j, 17) - 0.5) * 2 * sway).toFixed(0)}px`,
          '--radius': radius,
        } as CSSProperties
        return <span key={i} className={extra ? `fest-particle ${extra}` : 'fest-particle'} style={style} />
      })}
    </>
  )
}

/** 星点：只闪不落，给夜空与焰火用 */
function Sparks({ count, palette, salt = 0 }: { count: number; palette: string[]; salt?: number }) {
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
                '--size': `${(2.6 + pseudo(j, 11) * 3.6).toFixed(1)}px`,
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
 * 挂在 56px 下沿，正好落进页面标题上方那条留白，不会盖住顶栏按钮。
 */
function HangRow({ count, kind, palette }: { count: number; kind: 'lantern' | 'flag'; palette: string[] }) {
  return (
    <div className="fest-hang" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        // 从 22% 起排：左边 22% 是侧栏，挂饰压到项目卡片上像是画错了
        const t = 0.22 + ((i + 0.5) / count) * 0.75
        const style = {
          left: `${(t * 100).toFixed(2)}%`,
          '--pc': palette[i % palette.length],
          '--c': palette[i % palette.length],
          '--drop': `${(4 + pseudo(i, 19) * 8).toFixed(0)}px`,
          '--d': `${((i % 5) * 0.55).toFixed(2)}s`,
        } as CSSProperties
        return kind === 'lantern' ? (
          <span key={i} className="fest-hang-lantern" style={style}>
            <i />
          </span>
        ) : (
          <span key={i} className="fest-flag" style={style} />
        )
      })}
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
      {/* 远 / 中 / 近三层：远层细密发灰、近层偏大带虚化，才有落雪的纵深 */}
      <div className="fest-snow-layer far">
        <Particles count={26} palette={['var(--fest-snow)', '#e6f0f8']} size={[2, 3.6]} dur={[20, 28]} sway={26} radius="50%" salt={1} />
      </div>
      <div className="fest-snow-layer mid">
        <Particles count={24} palette={['var(--fest-snow)', '#eaf4fb']} size={[4, 6]} dur={[13, 18]} sway={30} radius="50%" salt={2} />
      </div>
      <div className="fest-snow-layer near">
        <Particles count={18} palette={['var(--fest-snow)']} size={[8, 13]} dur={[9, 13]} sway={36} radius="50%" salt={3} />
      </div>
    </>
  )
}

/* ---------------- 各节日的专用装饰 ---------------- */

/** 中秋的云：两层柔光椭圆横着慢慢漂，月亮才不是一张贴纸 */
function Clouds() {
  return (
    <>
      <span className="fest-cloud" style={{ top: '92px', right: 'calc(0px + 120px)', '--w': '210px', '--dx': '-42px', '--dur': '52s' } as CSSProperties} />
      <span className="fest-cloud" style={{ top: '132px', right: '-10px', '--w': '140px', '--dx': '30px', '--dur': '38s', '--delay': '-12s' } as CSSProperties} />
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
      // 春节：一排红灯笼 + 碎金，灯笼要正红
      return (
        <>
          <HangRow count={9} kind="lantern" palette={['#c0392b', '#b5301f', '#c8402f']} />
          <Particles count={20} palette={['#e8b84b', '#f6d68a', '#d9a441']} size={[3, 6]} dur={[9, 14]} sway={22} radius="50%" salt={4} />
        </>
      )
    case 'lantern':
      // 元宵：同款灯笼但偏橙，暖光点点
      return (
        <>
          <HangRow count={9} kind="lantern" palette={['#d2691e', '#e07b2b', '#c85f18']} />
          <Particles count={16} palette={['#f0c06a', '#ffe6b8', '#e8a75b']} size={[4, 7]} dur={[10, 15]} sway={26} radius="50%" salt={5} />
        </>
      )
    case 'midautumn':
      return (
        <>
          <div className="fest-moon" />
          <Clouds />
          <Particles count={16} palette={['#e0b34e', '#f0d98a', '#d9a441']} size={[4, 7]} dur={[10, 15]} sway={22} radius="50% 40%" salt={6} />
        </>
      )
    case 'qixi':
      return (
        <>
          <div className="fest-milkyway" />
          <Sparks count={26} palette={['#8b7ae8', '#c9a227', '#b9a6ff']} />
          <Particles count={10} palette={['#e8a7b8', '#d65a7a', '#f3c6d1']} size={[6, 9]} dur={[11, 16]} sway={22} radius="50% 40%" salt={7} />
        </>
      )
    case 'national':
      return (
        <>
          <HangRow count={16} kind="flag" palette={['#c8161d', '#e8b84b']} />
          <div className="fest-streamer" />
          <Sparks count={18} palette={['#c8161d', '#e8b84b', '#e08b1f']} salt={2} />
        </>
      )
    case 'newyear':
      return (
        <>
          <HangRow count={16} kind="flag" palette={['#3b5bdb', '#e8b84b', '#8aa4ff']} />
          <Sparks count={16} palette={['#3b5bdb', '#e8b84b', '#7a86f0']} salt={3} />
          <Particles
            count={20}
            palette={['#e8b84b', '#c0392b', '#4cb8a8', '#3b5bdb', '#d65a7a']}
            size={[5, 10]}
            dur={[7, 11]}
            sway={30}
            radius="2px"
            salt={9}
          />
        </>
      )
    case 'valentine':
      return (
        <>
          <Particles count={18} palette={['#d65a7a', '#e8a7b8', '#c9436a']} size={[12, 18]} dur={[9, 14]} sway={26} radius="50%" extra="fest-heart" salt={10} />
          <Particles count={10} palette={['#e8a7b8', '#f3c6d1']} size={[6, 9]} dur={[10, 14]} sway={22} radius="50% 40%" salt={11} />
        </>
      )
    case 'dragon':
      return (
        <>
          <div className="fest-ribbon" />
          <Particles count={18} palette={['#6b9e3f', '#2f7d5b', '#8fb86a']} size={[8, 13]} dur={[8, 13]} sway={26} radius="50% 10%" salt={12} />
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
  // 试看时要说明「这不是今天」，否则十二月挂个「中秋」像 bug
  const previewing = readFestivalPreview() === meta.id
  return (
    <span
      className="fest-badge hidden h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-small leading-none min-[1180px]:inline-flex"
      title={`${meta.name} · ${meta.tagline}${previewing ? '（试看中）' : ''}`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--fest-c, var(--color-accent))' }} />
      {meta.name}
      {previewing && <span className="text-ink-soft/70">试看</span>}
    </span>
  )
}
