import { useNavigate } from 'react-router-dom'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { useApp } from '../store/app'
import { aiHealth } from '../lib/ai'

/**
 * AI 辅助的说明页。
 * 接口配置（开关 / Base URL / 模型 / Key / 温度）已经统一收到「设置 · AI 辅助」里，
 * 这里只讲边界和在哪些页用得上，避免两份配置互相漂移。
 */
export function AiPage() {
  const navigate = useNavigate()
  const ai = useApp((s) => s.ai)
  const health = aiHealth(ai)

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI 辅助"
        desc="可选功能，默认关闭。开启后可辅助生成草稿与修改建议；不开启时软件完全离线，写作功能不受影响。"
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={ai.enabled && health.ok ? 'brand' : 'muted'}>
              {ai.enabled && health.ok ? '已开启' : ai.enabled ? '已开启但没配全' : '已关闭'}
            </Badge>
            <Btn variant="outline" onClick={() => navigate('/settings?tab=ai')}>
              去设置里配
            </Btn>
          </div>
        }
      />

      <div className="rounded-xl border border-warn-line bg-warn-bg/60 p-4 text-small leading-relaxed text-warn-ink">
        <div className="font-semibold">AI 的边界（始终生效，不用你记）</div>
        <p className="mt-1.5">
          ① AI 只出草稿或候选；② 套用 / 采纳必须你点，不点就丢；③ 正文页只改写你选中的段落，不接「生成正文」。
          方向、卷纲可以起草，但逐项改、套用、撤销都在你手里；卖点、转折仍不代填。
        </p>
      </div>

      <Section title="现在能在哪用" desc="四处。共同点：AI 只出草稿或候选，套用与动笔都是你。">
        <div className="space-y-2 text-small leading-relaxed">
          <div className="flex items-start gap-2">
            <Badge tone="brand">② 方向</Badge>
            <span className="text-ink-soft">
              整页方向草稿：六维从真实选项里选，定位和三条纪律一起给；默认只补空白，套用前逐项可看，套用后可撤销。
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Badge tone="brand">② 方向</Badge>
            <span className="text-ink-soft">定位公式的「哪里不一样」仍可单独出 4 条候选，采纳只覆盖这一格。</span>
          </div>
          <div className="flex items-start gap-2">
            <Badge tone="brand">③ 大纲</Badge>
            <span className="text-ink-soft">
              给已有卷补空白的四件事（目标 / 冲突 / 高潮 / 钩子），也能评审现有卷纲挑问题；只出候选，默认不碰你手写的内容，采纳才写进卷纲，采纳前还会再查一次有没有别处刚改过。
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Badge tone="brand">⑥ 正文</Badge>
            <span className="text-ink-soft">
              选中一段，可以润色 / 降重 / 降 AI 味：只改写法，不改情节，也不续写；结果先给你看，替换要你点，点完还能撤一步。
              这一页没有「生成正文」「按细纲成章」这类入口，以后也不加。
            </span>
          </div>
        </div>
      </Section>

      <div className="rounded-xl border border-line bg-surface p-4 text-small leading-relaxed text-ink-soft">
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

