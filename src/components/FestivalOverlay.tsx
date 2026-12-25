import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { activeFestival, type FestivalMeta } from '../lib/festival'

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
}

function Particles({ count, palette, size, dur, sway, radius, salt = 0 }: ParticleProps) {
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
        return <span key={i} className="fest-particle" style={style} />
      })}
    </>
  )
}

function Lantern({ side }: { side: 'left' | 'right' }) {
  return (
    <span className="fest-lantern" style={side === 'left' ? { left: 28 } : { right: 28 }}>
      <span className="fest-lantern-cap top" />
      <span className="fest-lantern-body" />
      <span className="fest-lantern-cap bottom" />
      <span className="fest-lantern-tail" />
    </span>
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

function Decor({ meta }: { meta: FestivalMeta }) {
  if (meta.id === 'christmas') {
    return (
      <>
        <Garland />
        <Snow />
      </>
    )
  }
  switch (meta.decor) {
    case 'lantern':
      return (
        <>
          <Lantern side="left" />
          <Lantern side="right" />
        </>
      )
    case 'moon':
      return (
        <>
          <div className="fest-moon" />
          <Particles
            count={10}
            palette={['#e0b34e', '#f0d98a', '#d9a441']}
            size={[5, 8]}
            dur={[8, 12]}
            sway={24}
            radius="50% 40%"
          />
        </>
      )
    case 'stars':
      return (
        <>
          {Array.from({ length: 16 }, (_, i) => (
            <span
              key={i}
              className="fest-star"
              style={
                {
                  left: `${pseudo(i, 3) * 100}%`,
                  top: `${pseudo(i, 5) * 70}%`,
                  '--size': `${2 + pseudo(i, 11) * 3}px`,
                  '--dur': `${2 + pseudo(i, 13) * 3}s`,
                  '--delay': `${pseudo(i, 7) * 3}s`,
                } as CSSProperties
              }
            />
          ))}
        </>
      )
    case 'flags':
      return <div className="fest-streamer" />
    case 'confetti':
      return (
        <Particles
          count={14}
          palette={['#e8b84b', '#c0392b', '#4cb8a8', '#3b5bdb', '#d65a7a']}
          size={[6, 10]}
          dur={[7, 11]}
          sway={30}
          radius="2px"
        />
      )
    case 'petals':
      return (
        <Particles
          count={12}
          palette={['#e8a7b8', '#d65a7a', '#f3c6d1']}
          size={[7, 11]}
          dur={[8, 12]}
          sway={26}
          radius="50% 40%"
        />
      )
    case 'snow':
      return <Snow />
    case 'leaves':
      return (
        <Particles
          count={12}
          palette={['#6b9e3f', '#2f7d5b', '#8fb86a']}
          size={[7, 11]}
          dur={[8, 12]}
          sway={26}
          radius="50% 10%"
        />
      )
    default:
      return null
  }
}

/**
 * 全局节日氛围层：命中节日时在 <html> 挂 data-festival，并铺一层不交互的装饰。
 * 不命中或开关关闭时返回 null，也不留下任何属性。
 * 监听 nf:festival 事件：设置页切换开关后，同标签内即时重算，不必刷新。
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
  return (
    <span
      className="fest-badge hidden h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-small leading-none min-[1180px]:inline-flex"
      title={`${meta.name} · ${meta.tagline}`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--fest-gold, var(--color-accent))' }} />
      {meta.name}
    </span>
  )
}
