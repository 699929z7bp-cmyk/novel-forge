import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { activeFestival, type DecorKind, type FestivalMeta } from '../lib/festival'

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
}

function Particles({ count, palette, size, dur, sway, radius }: ParticleProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const style = {
          '--x': `${pseudo(i, 3) * 100}%`,
          '--pc': palette[i % palette.length],
          '--size': `${size[0] + pseudo(i, 11) * (size[1] - size[0])}px`,
          '--dur': `${dur[0] + pseudo(i, 13) * (dur[1] - dur[0])}s`,
          '--delay': `${pseudo(i, 7) * dur[1]}s`,
          '--sway': `${(pseudo(i, 17) - 0.5) * 2 * sway}px`,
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

function Decor({ decor }: { decor: DecorKind }) {
  switch (decor) {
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
      return (
        <Particles
          count={16}
          palette={['#ffffff', '#dceaf5', '#c9dcee']}
          size={[4, 8]}
          dur={[9, 14]}
          sway={22}
          radius="50%"
        />
      )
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
      <Decor decor={meta.decor} />
    </div>
  )
}