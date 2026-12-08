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
        desc="可选模块，默认关闭。接的是 OpenAI 兼容接口，任何厂商都行；不开启时软件完全离线、功能不受影响。"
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

      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-[11px] leading-relaxed text-amber-900">
        <div className="font-semibold">它的边界（写死在代码里，不是建议）</div>
        <p className="mt-1.5">
          ① 只出候选，输出落在候选区；② 你点「采纳」才进字段，不采纳就丢；③ 正文页不接 ——
          正文只能你写。方向、卖点、转折这些判断，软件一个都不代填。
        </p>
      </div>

      <Section title="现在能在哪用" desc="只有三处。共同点：AI 只出短句或改写法，判断和动笔都是你。">
        <div className="space-y-2 text-[11px] leading-relaxed">
          <div className="flex items-start gap-2">
            <Badge tone="brand">② 验证</Badge>
            <span className="text-ink-soft">结论页的「3 个差异化备选」，出 5 条，采纳填进空格。</span>
          </div>
          <div className="flex items-start gap-2">
            <Badge tone="brand">③ 方向</Badge>
            <span className="text-ink-soft">定位公式的「哪里不一样」，出 4 条，采纳覆盖这一格。</span>
          </div>
          <div className="flex items-start gap-2">
            <Badge tone="brand">⑦ 正文</Badge>
            <span className="text-ink-soft">
              选中一段，可以润色 / 降重 / 降 AI 味：只改写法，不改情节，也不续写；结果先给你看，替换要你点，点完还能撤一步。
              这一页没有「生成正文」「按细纲成章」这类入口，以后也不加。
            </span>
          </div>
        </div>
      </Section>

      <div className="rounded-xl border border-line bg-surface p-4 text-[11px] leading-relaxed text-ink-soft">
        <div className="mb-1.5 text-xs font-semibold text-ink">为什么只做这么点</div>
        <p>
          AI 在这里最容易犯的错不是写不好，而是「替你判断」。方向、卖点、转折是这本书能不能立住的原因，
          一旦交给模型，产出的就是一本像所有书的东西。所以它只在一句话的位置上打下手：你决定要什么，它给几个说法让你挑。
          正文那边也一样——它只在你选中的那一段里换字换句，情节、人物、顺序一律不碰，写什么始终是你的事。
        </p>
      </div>
    </div>
  )
}
