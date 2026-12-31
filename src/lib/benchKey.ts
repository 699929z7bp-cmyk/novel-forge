/**
 * 对标书的去重键。
 *
 * 以前只按书名去重，跨平台同名（起点《长夜》vs 番茄《长夜》）会被误判成同一本，
 * 于是第二本永远导入不进。现在分两种键：
 *   - `benchKey(书名, 平台)`：知道平台时用「平台 + 书名」；
 *   - `titleKey(书名)`：不知道平台（手动粘贴、旧数据）时退回书名。
 * 页面同时把两种键都放进集合，联网导入查前者、粘贴录入查后者。
 */

/** 书名归一键：去所有空白、转小写；空书名返回空串（调用方据此跳过） */
export function titleKey(title?: string): string {
  return (title ?? '').replace(/\s+/g, '').toLowerCase()
}

/** 平台 + 书名：平台缺省时等同 `titleKey` */
export function benchKey(title?: string, source?: string): string {
  const t = titleKey(title)
  if (!t) return ''
  return source ? `${source}||${t}` : t
}
