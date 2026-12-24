/**
 * 「刚才作者碰的是哪一格」——设定页和人物卡共用这一套判定。
 *
 * 两个页面都在同一个坑里栽过：面板自己的搜索框、展开按钮也会触发焦点捕获，
 * 而旧实现「找不到字段就清空目标」，于是作者一点搜索框，刚选好的目标就没了。
 *
 * 所以判定必须分成四种结果，而不是两种：
 *   keep  —— 点的是自己人（素材面板）或空白处：**什么都不做**，别把目标吞掉
 *   set   —— 落在能写长文的那一格：记下它
 *   clear —— 落在已知但插不进去的格（下拉 / 标签 / 章节号）：清掉，免得插错地方
 *   （未知 key 也走 keep：宁可不动，也不要凭一个不认识的属性名乱清）
 */

/** 素材面板自己的输入框 / 按钮打这个标记，焦点经过时不抢目标 */
export const KEEP_SEL = '[data-nf-field-keep]'
/** 字段容器：设定页两种都带，人物卡只带 data-field */
export const FIELD_SEL = '[data-setting-field],[data-field]'

export type FieldKind = 'text' | 'other' | 'unknown'

export type FieldTrack =
  | { act: 'keep' }
  | { act: 'set'; key: string; el: HTMLElement }
  | { act: 'clear' }

export function trackField(target: unknown, kindOf: (key: string) => FieldKind): FieldTrack {
  const el = target as HTMLElement | null
  if (!el || typeof el.closest !== 'function') return { act: 'keep' }
  if (el.closest(KEEP_SEL)) return { act: 'keep' }

  const box = el.closest(FIELD_SEL) as HTMLElement | null
  const key = box?.getAttribute('data-setting-field') ?? box?.getAttribute('data-field') ?? ''
  if (!key) return { act: 'keep' }

  const kind = kindOf(key)
  if (kind === 'unknown') return { act: 'keep' }
  if (kind === 'other') return { act: 'clear' }

  // 字段容器本身可能是 input / textarea（设定页的 content 就是），也可能只包了一层
  const inner = typeof el.matches === 'function' && el.matches('input,textarea')
    ? el
    : (box?.querySelector('input,textarea') as HTMLElement | null)
  if (!inner) return { act: 'keep' }
  return { act: 'set', key, el: inner }
}
