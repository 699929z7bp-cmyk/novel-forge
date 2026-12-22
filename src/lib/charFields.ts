import type { FieldDef } from '../components/EntityList'
import { CHARACTER_ROLES } from './options'

/**
 * 人物档案字段：设定 与 人物谱系 共用一份，避免两处漂移。
 *
 * B9 起每个字段带 `group`：14 项平铺在 868px 的卡里，作者看不出「先填哪三项」。
 * 分组口径（5 小节，按写作时的心智分，不是按数据库列）：
 *   core     三件套 —— 写不出这三项，这个人物就是废的；置顶、标必填
 *   identity 身份与挂靠 —— 名字、称谓、功能位、阵营
 *   look     外形与随身 —— 长什么样、怎么说话、身上带什么
 *   back     来历与弧光 —— 从哪来、最后变成谁
 *   time     时间标记 —— 计划第几章出场（正文实测值另算，见 B1）
 */
export const charFields: FieldDef[] = [
  { key: 'want', label: '想要什么', type: 'textarea', group: '三件套（先填这三项）', required: true },
  { key: 'obstacle', label: '阻碍是什么', type: 'textarea', group: '三件套（先填这三项）', required: true },
  {
    key: 'relationCurve',
    label: '与主角的关系变化曲线',
    type: 'textarea',
    wide: true,
    group: '三件套（先填这三项）',
    required: true,
  },

  { key: 'name', label: '姓名', type: 'text', group: '身份与挂靠' },
  { key: 'role', label: '功能位', type: 'select', options: CHARACTER_ROLES, group: '身份与挂靠' },
  { key: 'aliases', label: '别名 / 称呼（用于后续一致性校验）', type: 'tags', wide: true, group: '身份与挂靠' },
  {
    key: 'faction',
    label: '阵营',
    type: 'faction',
    placeholder: '从势力表选；还没建就先在「势力」栏建一条',
    group: '身份与挂靠',
  },

  { key: 'appearance', label: '外貌形象', type: 'text', placeholder: '身形、五官、标志性穿着', group: '外形与随身' },
  { key: 'personality', label: '性格', type: 'text', placeholder: '一两个词，如：外冷内热、急躁', group: '外形与随身' },
  { key: 'catchphrase', label: '口头禅 / 语言习惯', type: 'text', placeholder: '说话方式、常用语', group: '外形与随身' },
  { key: 'keepsake', label: '信物 / 随身物', type: 'text', group: '外形与随身' },

  { key: 'background', label: '背景小传', type: 'textarea', wide: true, group: '来历与弧光' },
  { key: 'arc', label: '人物弧光：起点 → 终点的变化', type: 'textarea', wide: true, group: '来历与弧光' },

  // 手填的是「计划」，正文实测才是事实：B1 起卡片上双值并列显示
  { key: 'firstChapter', label: '计划首次出场章', type: 'chapter', group: '时间标记' },
]
