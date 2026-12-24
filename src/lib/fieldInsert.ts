/**
 * 把一段素材追加进「设定详情里最后碰过的那个字段」。
 *
 * 为什么不能直接改 el.value：设定页的字段是**受控组件**，值住在 React state 里。
 * 直接赋 DOM 值，下一次重渲染就会被 state 覆盖回去 —— 用户看到的现象是「插了，又消失」。
 * 所以要么走 props 通道（得把 onChange 一路透出来，改动面太大），要么走 React 自己的入口：
 * 用原型上的 value setter 赋值，再抛一个原生 input 事件；React 的 onChange 收到就更新 state、
 * 触发字段防抖落库。后者只碰一个文件，且对页面上所有 input / textarea 都成立。
 */

/** 拼接规则：已有内容就以空行隔开，不覆盖、不在中间插（设定字段多是一整段话） */
export function appendBlock(current: string, block: string): string {
  const a = String(current ?? '').replace(/\s+$/, '')
  const b = String(block ?? '').trim()
  if (!b) return a
  if (!a) return b
  return `${a}\n\n${b}`
}

/** 单测跑在 node 里，没有 DOM 构造函数；这个判断让纯逻辑部分一样可测 */
const hasDom = (): boolean =>
  typeof HTMLTextAreaElement !== 'undefined' && typeof HTMLInputElement !== 'undefined'

/**
 * 受控字段的原生赋值。
 *
 * 必须取**原型**上的 setter：实例属性被 React 装了一个带追踪的 value 描述符，
 * 直接 `el.value = x` 会被 React 的追踪器吞掉，input 事件也就不会再造一次 onChange。
 */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  if (hasDom()) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'value')
    desc?.set?.call(el, value)
  } else {
    // 没有 DOM 的环境（单测）退化成直接赋值；事件照发，两种路径的语义保持一致
    el.value = value
  }
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * 往元素里追加一段；返回是否成功。
 * 非文本元素（tags 的 div、下拉框、数字框）返回 false —— 上面那套只对文本 value 成立。
 */
export function insertIntoField(el: Element | null, block: string): boolean {
  if (!el) return false
  const tag = el.tagName
  if (tag !== 'TEXTAREA' && tag !== 'INPUT') return false
  const ta = el as HTMLTextAreaElement | HTMLInputElement
  if (tag === 'INPUT' && (ta as HTMLInputElement).type !== 'text') return false
  setNativeValue(ta, appendBlock(ta.value, block))
  ta.focus()
  const end = ta.value.length
  try {
    ta.setSelectionRange(end, end)
  } catch {
    /* 某些 input type 不支持选区，不影响值 */
  }
  return true
}
