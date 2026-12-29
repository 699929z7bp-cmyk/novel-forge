import { useState } from 'react'
import {
  PALETTES,
  applyPalette,
  applyTheme,
  readPalette,
  readTheme,
  readThemePref,
  savePalette,
  saveTheme,
  type Palette,
  type Theme,
  type ThemePref,
} from '../lib/theme'
import { Popover } from './Popover'

/**
 * 外观：明暗 + 调子放在同一个面板里。
 *
 * 以前是顶栏两枚按钮（调色板 + ☾），讲清楚还得加一句「明暗在右边那个切」。
 * 一句提示才能说明白的设计就是没设计好，所以合成一个入口：上面三段明暗，
 * 下面四套调子。选完不自动关——换皮要比着看。
 */
export function AppearanceMenu({ theme, onTheme }: { theme: Theme; onTheme: (next: Theme) => void }) {
  const [palette, setPalette] = useState<Palette>(() => readPalette())
  const [pref, setPref] = useState<ThemePref>(() => readThemePref())

  const pickPalette = (p: Palette) => {
    setPalette(p)
    applyPalette(p)
    savePalette(p)
  }

  const pickPref = (p: ThemePref) => {
    setPref(p)
    saveTheme(p)
    applyTheme(p)
    onTheme(readTheme())
  }

  const current = PALETTES.find((p) => p.id === palette) ?? PALETTES[0]
  const dots = theme === 'dark' ? current.dark : current.light
  const prefLabel = pref === 'system' ? '跟随系统' : pref === 'dark' ? '深色' : '浅色'

  return (
    <Popover
      align="right"
      panelRole="menu"
      offset="mt-1.5"
      label="外观"
      panelClassName="w-[268px] overflow-hidden p-1.5"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={() => {
            // 别的地方（Shift+D、设置页）改过之后，打开时重读一次
            setPref(readThemePref())
            setPalette(readPalette())
            toggle()
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-small leading-none text-ink-soft transition-colors hover:text-ink hover-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`外观：${current.name}，${prefLabel}`}
          title={`外观：${current.name} · ${prefLabel}（点开切换）`}
        >
          <span className="flex items-center gap-0.5" aria-hidden>
            {dots.map((c) => (
              <span key={c} className="h-2 w-2 rounded-full ring-1 ring-black/10" style={{ background: c }} />
            ))}
          </span>
          <span className="hdr-palette-name inline">{current.name}</span>
        </button>
      )}
    >
      {() => (
        <>
          <div className="px-2 pb-1 pt-1.5 text-small tracking-[0.12em] text-ink-soft/85">明暗</div>
          <div role="group" aria-label="明暗" className="grid grid-cols-3 gap-1 px-1">
            {(
              [
                ['system', '跟随系统'],
                ['light', '浅色'],
                ['dark', '深色'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="menuitemradio"
                aria-checked={pref === key}
                onClick={() => pickPref(key)}
                className={`rounded-md px-1 py-1.5 text-small transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45 ${
                  pref === key ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover-solid hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-1.5 border-t border-line px-2 pb-1 pt-1.5 text-small tracking-[0.12em] text-ink-soft/85">调子</div>
          {PALETTES.map((p) => {
            const c = theme === 'dark' ? p.dark : p.light
            const on = p.id === palette
            return (
              <button
                key={p.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => pickPalette(p.id)}
                className="menu-item flex w-full items-center gap-2.5 px-2 py-1.5 text-left"
              >
                <span className="flex shrink-0 overflow-hidden rounded-md ring-1 ring-line" aria-hidden>
                  {c.map((x, i) => (
                    <span key={i} className="h-5 w-2.5" style={{ background: x }} />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-h3 leading-tight ${on ? 'font-medium' : ''}`}>{p.name}</span>
                  <span className="block text-small leading-tight text-ink-soft/85">{p.note}</span>
                </span>
                {on && <span className="text-small text-brand">✓</span>}
              </button>
            )
          })}
        </>
      )}
    </Popover>
  )
}
