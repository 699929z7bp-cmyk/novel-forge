import type { FieldDef } from '../components/EntityList'
import { CHARACTER_ROLES } from './options'

/** 人物档案字段：④ 设定 与 人物谱系 共用一份，避免两处漂移 */
export const charFields: FieldDef[] = [
  { key: 'name', label: '姓名', type: 'text' },
  { key: 'role', label: '功能位', type: 'select', options: CHARACTER_ROLES },
  { key: 'aliases', label: '别名 / 称呼（用于后续一致性校验）', type: 'tags', wide: true },
  { key: 'want', label: '想要什么', type: 'textarea' },
  { key: 'obstacle', label: '阻碍是什么', type: 'textarea' },
  { key: 'relationCurve', label: '与主角的关系变化曲线', type: 'textarea', wide: true },
  { key: 'firstChapter', label: '首次出场章', type: 'chapter' },
]