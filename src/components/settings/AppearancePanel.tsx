import { useState } from 'react'
import { Field, Section, Select } from '../ui'
import {
  applyPalette,
  applyTheme,
  PALETTES,
  readPalette,
  readThemePref,
  savePalette,
  saveTheme,
  type Palette,
  type ThemePref,
} from '../../lib/theme'
import { detectFestival, getFestivalMeta, readFestivalEnabled, saveFestivalEnabled } from '../../lib/festival'

const FONT_SIZES = [
  { value: 14, label: '紧凑 · 14px' },
  { value: 15, label: '标准 · 15px' },
  { value: 16, label: '舒展 · 16px' },
  { value: 18, label: '大字 · 18px' },
]

const LINE_HEIGHTS = [
  { value: 1.75, label: '紧凑' },
  { value: 1.95, label: '标准' },
  { value: 2.15, label: '宽松' },
]

const WIDTHS = [
  { value: 38, label: '窄' },
  { value: 42, label: '标准' },
  { value: 48, label: '宽' },
]

function readNum(key: string, fallback: number): number {
  const v = Number(localStorage.getItem(key))
  return Number.isFinite(v) && v > 0 ? v : fallback
}

/**
 * 外观分区：深浅主题、配色调子即时生效；正文排版偏好写入正文页同一批 localStorage 键，
 * 下次进入正文页按此排版。这里不碰章节数据。
 */
export function AppearancePanel() {
  const [theme, setTheme] = useState<ThemePref>(readThemePref)
  const [palette, setPalette] = useState<Palette>(readPalette)
  const [fs, setFs] = useState(() => readNum('nf:fs', 15))
  const [lh, setLh] = useState(() => readNum('nf:lh', 1.95))
  const [cw, setCw] = useState(() => readNum('nf:cw', 42))
  const [festOn, setFestOn] = useState(readFestivalEnabled)
  const todayMeta = detectFestival() ? getFestivalMeta(detectFestival()!) : null
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  /** 深色下用深色那一套预览，否则白卡片在暗底上很刺眼 */
  const swatch = (p: (typeof PALETTES)[number]) => (isDark ? p.dark : p.light)

  const pickTheme = (t: ThemePref) => {
    setTheme(t)
    saveTheme(t)
    applyTheme(t)
  }

  const pickPalette = (p: Palette) => {
    setPalette(p)
    savePalette(p)
    applyPalette(p)
  }

  const saveLayout = (key: 'fs' | 'lh' | 'cw', value: number) => {
    localStorage.setItem(`nf:${key}`, String(value))
  }

  const toggleFest = () => {
    const next = !festOn
    setFestOn(next)
    saveFestivalEnabled(next)
    // 通知顶层氛围层同标签内即时重算，不必刷新页面
    window.dispatchEvent(new Event('nf:festival'))
  }

  return (
    <div className="space-y-4">
      <Section title="深浅主题" desc="浅色 / 深色 / 跟随系统，切换即时生效；重启后按这里的选择保持。">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'light', label: '浅色' },
              { id: 'dark', label: '深色' },
              { id: 'system', label: '跟随系统' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => pickTheme(t.id)}
              className={`rounded-lg border px-3 py-2 text-xs transition-[color,background-color,border-color] ${
                theme === t.id ? 'border-brand/40 bg-brand/10 text-ink' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="配色调子" desc="四套各有气质：底色、主色连同圆角、阴影、纹理一起换；选中即时换皮。">
        <div className="grid gap-2 sm:grid-cols-2">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => pickPalette(p.id)}
              className={`flex items-center gap-3 rounded-lg border p-3 text-left transition-[color,background-color,border-color] ${
                palette === p.id ? 'border-brand/40 bg-brand/10' : 'border-line hover:bg-paper/60'
              }`}
            >
              {/* 预览要像一页纸：底色 + 主色标 + 两行字色，混成一个渐变等于没预览 */}
              <span
                className="flex h-10 w-14 shrink-0 flex-col justify-center gap-1 rounded-md border border-line px-1.5"
                style={{ background: swatch(p)[0] }}
                aria-hidden
              >
                <span className="h-1 w-5 rounded-full" style={{ background: swatch(p)[1] }} />
                <span className="h-0.5 w-full rounded-full" style={{ background: swatch(p)[2], opacity: 0.85 }} />
                <span className="h-0.5 w-3/4 rounded-full" style={{ background: swatch(p)[2], opacity: 0.55 }} />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium">{p.name}</span>
                <span className="mt-0.5 block text-xs text-ink-soft/85">{p.note}</span>
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="节日氛围" desc="跟随真实日期自动换上节日配色与装饰；不影响你选的明暗与配色调子。">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleFest}
            className={`rounded-lg border px-3 py-2 text-xs transition-[color,background-color,border-color] ${
              festOn ? 'border-brand/40 bg-brand/10 text-ink' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {festOn ? '氛围已开启' : '氛围已关闭'}
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft/85">
          {!festOn
            ? '氛围已关闭；重新开启后按日期自动换装。'
            : todayMeta
              ? `今日 · ${todayMeta.name}：${todayMeta.tagline}`
              : '今日非节日；到跨年、春节、元宵、端午、七夕、中秋、国庆、圣诞等日子会自动换装。'}
        </p>
      </Section>
      <Section title="正文排版" desc="字号、行高、每行字数宽度；改动保存到本机，下次进正文页生效。">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="字号">
            <Select value={fs} onChange={(e) => { const v = Number(e.target.value); setFs(v); saveLayout('fs', v) }}>
              {FONT_SIZES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="行高">
            <Select value={lh} onChange={(e) => { const v = Number(e.target.value); setLh(v); saveLayout('lh', v) }}>
              {LINE_HEIGHTS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="每行字数（约）">
            <Select value={cw} onChange={(e) => { const v = Number(e.target.value); setCw(v); saveLayout('cw', v) }}>
              {WIDTHS.map((o) => (
                <option key={o.value} value={o.value}>{o.label} · {o.value} 字</option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-3 rounded-lg border border-line bg-paper/60 p-3">
          <div className="mb-1 text-xs text-ink-soft/85">按当前设置预览</div>
          <p className="text-ink" style={{ fontSize: `${fs}px`, lineHeight: lh, maxWidth: `${cw}em` }}>
            雨停在屋檐上，像有人把整座城的呼吸放轻了一档。她把笔搁下，听见楼下有人推门进来，风把纸页翻过去一页。
          </p>
        </div>
      </Section>
    </div>
  )
}