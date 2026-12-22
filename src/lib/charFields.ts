import type { FieldDef } from '../components/EntityList'
import { CHARACTER_ROLES } from './options'

/** 人物档案字段：  设定 与 人物谱系 共用一份，避免两处漂移 */
export const charFields: FieldDef[] = [
  { key: 'name', label: '姓名', type: 'text' },
  { key: 'role', label: '功能位', type: 'select', options: CHARACTER_ROLES },
  { key: 'aliases', label: '别名 / 称呼（用于后续一致性校验）', type: 'tags', wide: true },
  { key: 'appearance', label: '外貌形象', type: 'text', placeholder: '身形、五官、标志性穿着' },
  { key: 'personality', label: '性格', type: 'text', placeholder: '一两个词，如：外冷内热、急躁' },
  { key: 'want', label: '想要什么', type: 'textarea' },
  { key: 'obstacle', label: '阻碍是什么', type: 'textarea' },
  { key: 'background', label: '背景小传', type: 'textarea', wide: true },
  { key: 'relationCurve', label: '与主角的关系变化曲线', type: 'textarea', wide: true },
  { key: 'catchphrase', label: '口头禅 / 语言习惯', type: 'text', placeholder: '说话方式、常用语' },
  { key: 'keepsake', label: '信物 / 随身物', type: 'text' },
  { key: 'faction', label: '阵营', type: 'faction', placeholder: '从势力表选；还没建就先在「势力」栏建一条' },
  { key: 'arc', label: '人物弧光：起点 → 终点的变化', type: 'textarea', wide: true },
  // 手填的是「计划」，正文实测才是事实：B1 起卡片上双值并列显示
  { key: 'firstChapter', label: '计划首次出场章', type: 'chapter' },
]
