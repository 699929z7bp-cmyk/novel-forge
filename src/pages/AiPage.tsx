import { useNavigate } from 'react-router-dom'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { useApp } from '../store/app'
import { aiHealth } from '../lib/ai'

/**
 * AI 辅助的入口页。
 * 接口配置（开关 / Base URL / 模型 / Key / 温度）统一收在「设置 · AI 辅助」，
 * 这里只做三件事：把每个能用 AI 的位置做成入口卡（不用回侧栏找页）、
 * 说清「不能做」的边界、显示当前配置状态与配置入口。
 */
export function AiPage() {
  const navigate = useNavigate()
  const ai = useApp((s) => s.ai)
  const health = aiHealth(ai)
  const configured = ai.enabled && health.ok
  const stateLabel = configured ? '已开启 · 可生成草稿' : ai.enabled ? '已开启 · 配置没配全' : '未开启 · 软件完全离线'

  /** 每个入口：去哪一页、在那页能做什么、是否依赖 AI 已配好 */
  const entries = [
    {
      step: '②',
      title: '创作方向',
      route: '/direction',
      desc: '整页方向草稿：六维、定位、三条纪律一起给；默认只补空白，套用前逐项可看。',
      extra: '「哪里不一样」也能单独出 4 条候选，采纳只覆盖这一格。',
    },
    {
      step: '③',
      title: '大纲 / 卷纲',
      route: '/outline',
      desc: '给已有卷补空白四件事（目标 / 冲突 / 高潮 / 钩子），也能评审现有卷纲挑问题。',
      extra: '只出候选，默认不碰手写内容；采纳前会再查一次有没有别处刚改过。',
    },
    {
      step: '⑥',
      title: '正文改写',
      route: '/manuscript',
      desc: '选中一段，可润色 / 降重 / 降 AI 味：只改写法，不改情节，也不续写。',
      extra: '结果先给你看，替换要你点，点完还能撤一步。',
    },
  ]

  const cannot = [
    '不生成整章正文，也不按细纲自动成章——写什么始终是你。',
    '不替你定卖点、转折、结局；这些决定这本书能不能立住，不交给模型。',
    '不改写你没选中的段落；正文里只动你当下选中的那一段。',
    '不自动套用：任何草稿 / 候选都要你点「采纳 / 替换」，不点就丢。',
    '配置只存在本机浏览器，不随书同步、不进备份文件；外发内容以当次选中片段为限。',
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI 辅助"
        desc="可选功能，默认关闭。这里汇总所有能用 AI 的位置，点卡片直接去那一页；不开启时软件完全离线，写作功能不受影响。"
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={configured ? 'brand' : ai.enabled ? 'warn' : 'muted'}>{stateLabel}</Badge>
            <Btn variant="outline" onClick={() => navigate('/settings?tab=ai')}>
              去设置里配
            </Btn>
          </div>
        }
      />

      <div className={`rounded-xl border px-4 py-3 text-small leading-relaxed ${configured ? 'border-success-line bg-success-bg/60 text-success-ink' : 'border-warn-line bg-warn-bg/60 text-warn-ink'}`}>
        <div className="font-semibold">
          {configured ? '接口已配好，下面的入口都能用' : ai.enabled ? '开关开了，但接口还没配全' : 'AI 没开启，下面的入口点进去也看不到 AI 按钮'}
        </div>
        <p className="mt-1.5">
          {configured
            ? '各页只在你主动点「生成 / 采纳」时才调用；不点不会产生任何请求。'
            : '到「设置 · AI 辅助」填接口地址、模型和密钥；不填也能正常写作，只是没有辅助。'}
        </p>
      </div>

      <Section title="现在能在哪用" desc="三个入口。共同点：AI 只出草稿或候选，套用与动笔都是你；没配好 AI 时这些页照样能用。">
        <div className="grid gap-2.5 lg:grid-cols-3">
          {entries.map((e) => (
            <button
              key={e.route}
              type="button"
              onClick={() => navigate(e.route)}
              className="group flex flex-col rounded-xl border border-line bg-surface p-4 text-left transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-brand/45 hover:shadow-[0_10px_28px_-20px_rgba(15,107,98,0.7)]"
            >
              <div className="flex items-center gap-2">
                <span className="grid h-6 min-w-6 place-items-center rounded-md bg-paper-deep px-1 text-small font-semibold text-accent">{e.step}</span>
                <span className="text-h3 font-semibold text-ink">{e.title}</span>
                <span className="ml-auto text-brand opacity-0 transition-opacity group-hover:opacity-100">→</span>
              </div>
              <p className="mt-2.5 text-small leading-relaxed text-ink-soft">{e.desc}</p>
              <p className="mt-1.5 text-small leading-relaxed text-ink-soft/85">{e.extra}</p>
            </button>
          ))}
        </div>
      </Section>

      <div className="panel p-4 text-small leading-relaxed text-ink-soft">
        <div className="mb-1.5 text-small font-semibold text-ink">不能做（始终生效，不用你记）</div>
        <ul className="space-y-1.5">
          {cannot.map((c) => (
            <li key={c} className="flex gap-2">
              <span className="shrink-0 text-danger-ink" aria-hidden>×</span>
              <span>{c}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="panel p-4 text-small leading-relaxed text-ink-soft">
        <div className="mb-1.5 text-small font-semibold text-ink">为什么只做这么点</div>
        <p>
          AI 在这里最容易犯的错不是写不好，而是「替你判断」。方向、卖点、转折是这本书能不能立住的原因，
          一旦整页交给模型、人不再改，产出的就是一本像所有书的东西。所以它只在草稿和候选的位置上打下手：
          你决定要什么，它给一版可改的说法；套用之后仍要逐项审，正文那边也只在你选中的那一段里换字换句，
          情节、人物、顺序一律不碰，写什么始终是你的事。
        </p>
      </div>
    </div>
  )
}
