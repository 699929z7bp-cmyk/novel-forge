import { useState, type ChangeEvent } from 'react'
import { Btn, Field, Input, Section, Select } from '../ui'
import {
  applyDensity,
  applyPalette,
  applyTheme,
  applyViewMode,
  PALETTES,
  readDensity,
  readPalette,
  readThemePref,
  readViewMode,
  saveDensity,
  savePalette,
  saveTheme,
  saveViewMode,
  type Density,
  type Palette,
  type ThemePref,
  type ViewMode,
} from '../../lib/theme'
import {
  detectFestival,
  FESTIVALS,
  getFestivalMeta,
  readFestivalEnabled,
  readFestivalPreview,
  saveFestivalEnabled,
  saveFestivalPreview,
  type FestivalId,
} from '../../lib/festival'
import { readWritingPref, resetWritingPref, saveWritingPref, type WritingPref } from '../../lib/writingPref'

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
  { value: 34, label: '窄' },
  { value: 40, label: '标准' },
  { value: 46, label: '宽' },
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
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode)
  const [density, setDensity] = useState<Density>(readDensity)
  const [fs, setFs] = useState(() => readNum('nf:fs', 15))
  const [lh, setLh] = useState(() => readNum('nf:lh', 1.95))
  // 栏宽单位是「字」。旧版存的是 rem（42/48/50）或旧窄档 38，这里一次性归一到新三档
  const [cw, setCw] = useState(() => {
    const v = Math.round(readNum('nf:cw', 40))
    if (v <= 36) return 34
    if (v >= 45) return 46
    return 40
  })
  const [festOn, setFestOn] = useState(readFestivalEnabled)
  const [preview, setPreview] = useState<FestivalId | null>(readFestivalPreview)
  const [wp, setWp] = useState<WritingPref>(readWritingPref)
  const todayId = detectFestival()
  const todayMeta = todayId ? getFestivalMeta(todayId) : null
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

  const pickViewMode = (m: ViewMode) => {
    setViewMode(m)
    saveViewMode(m)
    applyViewMode(m)
  }

  const pickDensity = (d: Density) => {
    setDensity(d)
    saveDensity(d)
    applyDensity(d)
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

  /** 试看：不等节日也能把九套氛围逐一看过；传 null 回到按真实日期 */
  const pickPreview = (id: FestivalId | null) => {
    setPreview(id)
    saveFestivalPreview(id)
    window.dispatchEvent(new Event('nf:festival'))
  }

  const chipCls = (on: boolean) =>
    `flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-small transition-[color,background-color,border-color] ${
      on ? 'border-brand/45 bg-brand/8 text-ink' : 'border-line text-ink-soft hover:text-ink'
    }`

  // 字数兜底：万字字段入库时 ×10000；空 / 非法不落库，保留旧值
  const onPrefNum = (field: keyof WritingPref, unit: 'word' | 'wan') => (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    const n = Number(raw)
    if (raw === '' || !(Number.isFinite(n) && n > 0)) return
    const words = unit === 'wan' ? Math.round(n * 10000) : Math.round(n)
    setWp((p) => ({ ...p, [field]: words }))
    saveWritingPref({ [field]: words })
  }

  const restorePref = () => {
    resetWritingPref()
    setWp(readWritingPref())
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
              className={`min-h-7 rounded-lg border px-3 py-2 text-small transition-[color,background-color,border-color] ${
                theme === t.id ? 'border-brand/45 bg-brand/8 text-ink' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="配色调子" desc="四套各有气质：底色、主色连同圆角、阴影、纹理一起换；选中即时换皮。">
        <div className="grid gap-2 grid-cols-2">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => pickPalette(p.id)}
              className={`min-h-7 flex items-center gap-3 rounded-lg border p-3 text-left transition-[color,background-color,border-color] ${
                palette === p.id ? 'border-brand/45 bg-brand/8' : 'border-line hover:bg-paper/60'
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
                <span className="block text-small font-medium">{p.name}</span>
                <span className="mt-0.5 block text-small text-ink-soft/85">{p.note}</span>
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="校对 / 专注主题" desc="和明暗、配色正交的两套专用皮肤：校对加重对比，专注弱化界面噪音。切换即时生效，刷新后保持。">
        {/* 卡片按内容定宽：960 窗下两列，宽屏三列封顶；既不再把「高对比校对」压成三行，也不需要断点 */}
        <div className="grid max-w-[672px] grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-2">
          {(
            [
              { id: 'normal', label: '常规', note: '默认外观，纸感与阴影都在' },
              { id: 'contrast', label: '高对比校对', note: '加深正文与描边，逐字校对不费眼' },
              { id: 'focus', label: '写作专注', note: '弱化边框与装饰，只留字' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => pickViewMode(m.id)}
              className={`min-h-7 rounded-lg border p-3 text-left transition-[color,background-color,border-color] ${
                viewMode === m.id ? 'border-brand/45 bg-brand/8' : 'border-line hover:bg-paper/60'
              }`}
            >
              <span className="block text-small font-medium">{m.label}</span>
              <span className="mt-0.5 block text-small text-ink-soft/85">{m.note}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="布局密度" desc="舒适 / 标准 / 紧凑，统一影响所有页面的卡片内边距和表格行高；不改字号，960px 桌面布局不受影响。">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'comfortable', label: '舒适' },
              { id: 'standard', label: '标准' },
              { id: 'compact', label: '紧凑' },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => pickDensity(d.id)}
              className={`min-h-7 rounded-lg border px-3 py-2 text-small transition-[color,background-color,border-color] ${
                density === d.id ? 'border-brand/45 bg-brand/8 text-ink' : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          追求一屏看更多用紧凑，长时间阅读用舒适。切换后所有页面立刻同步，不用逐页设置。
        </p>
      </Section>

      <Section title="节日氛围" desc="跟随真实日期自动换上节日配色与装饰；不影响你选的明暗与配色调子。">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleFest}
            data-testid="nf-fest-toggle"
            className={`min-h-7 rounded-lg border px-3 py-2 text-small transition-[color,background-color,border-color] ${
              festOn ? 'border-brand/45 bg-brand/8 text-ink' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {festOn ? '氛围已开启' : '氛围已关闭'}
          </button>
          <span className="text-small text-ink-soft/85">{festOn ? '今天按日期走' : '整层装饰与配色都不铺'}</span>
        </div>

        {/* 试看：九个节日不必等到那天才看得到，也方便挑自己喜欢的浓度 */}
        <div className="mt-3">
          <div className="mb-1.5 text-small text-ink-soft/85">试看</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => pickPreview(null)} data-testid="nf-fest-preview-auto" className={chipCls(preview === null)}>
              按日期
            </button>
            {FESTIVALS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => pickPreview(f.id)}
                data-testid={`nf-fest-preview-${f.id}`}
                title={f.tagline}
                className={chipCls(preview === f.id)}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: f.tone[0], boxShadow: `0 0 0 1.5px ${f.tone[1]}` }}
                  aria-hidden
                />
                {f.name}
                {f.id === todayId && <span className="text-ink-soft/70">今天</span>}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-2 text-small leading-relaxed text-ink-soft/85">
          {!festOn
            ? '氛围已关闭；重新开启后按日期自动换装。'
            : preview
              ? `正在试看 · ${getFestivalMeta(preview).name}：${getFestivalMeta(preview).tagline}。看完点「按日期」回到今天。`
              : todayMeta
                ? `今日 · ${todayMeta.name}：${todayMeta.tagline}`
                : '今日非节日；到跨年、春节、元宵、端午、七夕、中秋、国庆、圣诞等日子会自动换装。'}
        </p>
        <p className="mt-1.5 text-small leading-relaxed text-ink-soft/70">
          配色与装饰会立刻换；写作专注模式下装饰整层收掉，只留配色。系统开了「减弱动效」时同样不铺装饰。
        </p>
      </Section>
      <Section title="正文排版" desc="字号、行高、每行字数宽度；改动保存到本机，下次进正文页生效。">
        <div className="grid gap-3 grid-cols-3">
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
          <div className="mb-1 text-small text-ink-soft/85">按当前设置预览</div>
          <p className="text-ink" style={{ fontSize: `${fs}px`, lineHeight: lh, maxWidth: `${cw}em` }}>
            雨停在屋檐上，像有人把整座城的呼吸放轻了一档。她把笔搁下，听见楼下有人推门进来，风把纸页翻过去一页。
          </p>
        </div>
      </Section>

      <Section
        title="字数估算兜底"
        desc="项目把目标字数 / 单章字数留空时，按这里的默认值估算卷数与卷内规划；单卷字数区间同时用于大纲体检的薄 / 厚判定。只改兜底口径，不动已存项目。"
      >
        <div className="grid gap-3 grid-cols-2">
          <Field label="单章字数兜底（字 / 章）">
            <Input
              type="number"
              min={1}
              value={wp.chapterWords}
              onChange={onPrefNum('chapterWords', 'word')}
            />
          </Field>
          <Field label="全书目标兜底（万字）">
            <Input
              type="number"
              min={1}
              value={wp.targetWords / 10000}
              onChange={onPrefNum('targetWords', 'wan')}
            />
          </Field>
          <Field label="单卷薄底（万字）" hint="低于即判「过薄」">
            <Input
              type="number"
              min={1}
              value={wp.volMin / 10000}
              onChange={onPrefNum('volMin', 'wan')}
            />
          </Field>
          <Field label="单卷厚顶（万字）" hint="高于即判「过厚」；须大于薄底">
            <Input
              type="number"
              min={1}
              value={wp.volMax / 10000}
              onChange={onPrefNum('volMax', 'wan')}
            />
          </Field>
        </div>
        <div className="mt-3">
          <Btn variant="ghost" className="px-2.5 py-1 text-small" onClick={restorePref}>
            恢复默认兜底值
          </Btn>
        </div>
      </Section>
    </div>
  )
}