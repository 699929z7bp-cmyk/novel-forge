/**
 * 导入模板（第 7 批 #5）。
 *
 * 导入早就有了：CSV 表头写中文字段名、JSON 写字段 key，认不出的列直接忽略。
 * 但「表头到底写什么」只写在按钮的 title 里 —— 作者拿着 Excel 坐在那儿猜。
 * 这层按当前栏的字段表生成一份能直接填的模板：表头 + 一行示例。
 */

export interface TemplateField {
  key: string
  label: string
  type: 'text' | 'textarea' | 'tags' | 'select' | 'number' | 'chapter' | 'checkbox' | string
  placeholder?: string
  options?: readonly string[]
}

const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`

/** 表头 = 字段的中文标签（导入按标签认列，所以模板必须给标签，不是 key） */
export function templateHeader(fields: readonly TemplateField[]): string[] {
  return fields.map((f) => f.label)
}

/**
 * 一行示例值，按字段类型给：
 * - 文本：优先用 placeholder 里那句（作者本来就看到的提示），否则「示例」
 * - 下拉：第一个选项（保证能导入，不会造出库里没有的类型）
 * - 标签：`A|B`（导入按 | 拆）
 * - 数字 / 章号：1；勾选：是
 */
export function templateSample(fields: readonly TemplateField[]): string[] {
  return fields.map((f) => {
    switch (f.type) {
      case 'select':
        return f.options?.[0] ?? ''
      case 'tags':
        return '示例一|示例二'
      case 'number':
      case 'chapter':
        return '1'
      case 'checkbox':
        return '是'
      case 'textarea':
        return f.placeholder ?? '一两句话写清这一条，别写成设定集'
      default:
        return f.placeholder ?? '示例'
    }
  })
}

/** 完整 CSV：BOM（Excel 中文不乱码）+ 表头 + 一行示例 */
export function templateCsv(fields: readonly TemplateField[]): string {
  const head = templateHeader(fields).map(csvCell).join(',')
  const sample = templateSample(fields).map(csvCell).join(',')
  return `\uFEFF${head}\n${sample}\n`
}

/** 文件名：带上栏目名，作者下三份也分得清 */
export function templateFileName(tabOrTable: string): string {
  return `导入模板-${tabOrTable}.csv`
}
