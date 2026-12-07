import { useEffect, useRef, useState } from 'react'
import { PALETTES, applyPalette, readPalette, readTheme, savePalette, type Palette, type Theme } from '../lib/theme'

/**
 * 调子选择器：五套皮，点了即时换，不用刷新。
 * 明暗不在这里——顶栏那个 ☾ 管明暗，两件事分开，免得一个菜单里塞两个维度。
 */
export function ThemeMenu() {
  const [open, setOpen] = useState(false)
  const [palette, setPalette] = useState<Palette>(() => readPalette())
  const [theme, setTheme] = useState<Theme>(() => readTheme())
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pick = (p: Palette) => {
    setPalette(p)
    applyPalette(p)
    savePalette(p)
  }

  const current = PALETTES.find((p) => p.id === palette) ?? PALETTES[0]
  const dots = theme === 'dark' ? current.dark : current.light

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setTheme(readTheme())
          setOpen((o) => !o)
        }}
        className="tap inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[11px] leading-none text-ink-soft transition-colors hover:text-ink hover-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`主题：${current.name}（点开切换）`}
      >
        <span className="flex items-center gap-0.5" aria-hidden>
          {dots.map((c) => (
            <span key={c} className="h-2 w-2 rounded-full ring-1 ring-black/10" style={{ background: c }} />
          ))}
        </span>
        <span className="hidden sm:inline">{current.name}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-9 z-50 w-[248px] overflow-hidden rounded-xl border border-line bg-surface p-1.5 shadow-[0_18px_44px_-20px_rgba(0,0,0,.45)]"
        >
          <div className="px-2 pb-1 pt-1.5 text-[10px] tracking-[0.12em] text-ink-soft/80">主题</div>
          {PALETTES.map((p) => {
            const c = theme === 'dark' ? p.dark : p.light
            const on = p.id === palette
            return (
              <button
                key={p.id}
                role="menuitemradio"
                aria-checked={on}
                onClick={() => pick(p.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                  on ? 'bg-brand/10' : 'hover:bg-paper-deep/70'
                }`}
              >
                <span className="flex shrink-0 overflow-hidden rounded-md ring-1 ring-line" aria-hidden>
                  {c.map((x, i) => (
                    <span key={i} className="h-5 w-2.5" style={{ background: x }} />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[12px] leading-tight ${on ? 'font-medium' : ''}`}>{p.name}</span>
                  <span className="block text-[10px] leading-tight text-ink-soft/85">{p.note}</span>
                </span>
                {on && <span className="text-[11px] text-brand">✓</span>}
              </button>
            )
          })}
          <div className="mt-1 border-t border-line px-2 py-1.5 text-[10px] leading-relaxed text-ink-soft/75">
            明暗在右边那个 ☾ 切，两件事分开记。
          </div>
        </div>
      )}
    </div>
  )
}
