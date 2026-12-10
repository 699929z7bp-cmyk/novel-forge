import { useState } from 'react'
import { Field, Section, Select } from '../ui'
import {
  applyPalette,
  applyTheme,
  PALETTES,
  readPalette,
  readTheme,
  savePalette,
  saveTheme,
  type Palette,
  type Theme,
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
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [palette, setPalette] = useState<Palette>(readPalette)
  const [fs, setFs] = useState(() => readNum('nf:fs', 15))
  const [lh, setLh] = useState(() => readNum('nf:lh', 1.95))
  const [cw, setCw] = useState(() => readNum('nf:cw', 42))
  const [festOn, setFestOn] = useState(readFestivalEnabled)
  const todayMeta = detectFestival() ? getFestivalMeta(detectFestival()!) : null

  const pickTheme = (t: Theme) => {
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
      <Section title="深浅主题" desc="浅色 / 深色，切换即时生效；重启后按这里的选择保持。">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'light', label: '浅色' },
              { id: 'dark', label: '深色' },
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

      <Section title="配色调子" desc="四套同一套排版、只换底色与主色；选中即时换皮。">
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
              <span
                className="h-9 w-9 shrink-0 rounded-md border border-line"
                style={{ background: `linear-gradient(135deg, ${p.light[0]} 0%, ${p.light[2]} 100%)` }}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium">{p.name}</span>
                <span className="mt-0.5 block text-[10px] text-ink-soft/85">{p.note}</span>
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
        <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/85">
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
          <Field label="每行宽度">
            <Select value={cw} onChange={(e) => { const v = Number(e.target.value); setCw(v); saveLayout('cw', v) }}>
              {WIDTHS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Section>
    </div>
  )
}