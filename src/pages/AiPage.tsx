import { useState } from 'react'
import { Badge, Btn, Field, Input, PageHeader, Section, Switch } from '../components/ui'
import { useApp } from '../store/app'
import { aiHealth, aiPing } from '../lib/ai'

const PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: '月之暗面', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { label: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
]

export function AiPage() {
  const ai = useApp((s) => s.ai)
  const setAi = useApp((s) => s.setAi)
  const health = aiHealth(ai)

  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const test = async () => {
    setTesting(true)
    setResult(null)
    try {
      const t = await aiPing(ai)
      setResult({ ok: true, text: t || '可用' })
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : '连接失败' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI 辅助"
        desc="可选模块，默认关闭。接的是 OpenAI 兼容接口，任何厂商都行；不开启时软件完全离线、功能不受影响。"
        actions={
          <Badge tone={ai.enabled && health.ok ? 'brand' : 'muted'}>
            {ai.enabled && health.ok ? '已开启' : ai.enabled ? '已开启但没配全' : '已关闭'}
          </Badge>
        }
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-[11px] leading-relaxed text-amber-900">
        <div className="font-semibold">它的边界（写死在代码里，不是建议）</div>
        <p className="mt-1.5">
          ① 只出候选，输出落在候选区；② 你点「采纳」才进字段，不采纳就丢；③ 正文页不接 ——
          正文只能你写。方向、卖点、转折这些判断，软件一个都不代填。
        </p>
      </div>

      <Section title="接口配置" desc="存在本机浏览器（localStorage），不上传到任何服务器，导出备份时也不会带走。">
        <div className="space-y-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Switch
                checked={ai.enabled}
                onChange={(next) => setAi({ enabled: next })}
                label="开启 AI 辅助"
              />
              <span className="text-small font-medium">开启 AI 辅助</span>
            </div>
            <span className="mt-1 block text-[10px] text-ink-soft/85">关掉后所有「AI 出候选」按钮变灰</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => setAi({ baseUrl: p.baseUrl, model: p.model })}
                className={`rounded-md border px-2 py-1 text-[10px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                  ai.baseUrl === p.baseUrl ? 'border-brand bg-brand/8 text-brand' : 'border-line bg-surface text-ink-soft hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Base URL" hint="到 /v1 为止，程序自己拼 /chat/completions">
              <Input
                value={ai.baseUrl}
                placeholder="https://api.openai.com/v1"
                onChange={(e) => setAi({ baseUrl: e.target.value })}
              />
            </Field>
            <Field label="模型名" hint="用厂商文档里的确切名字">
              <Input value={ai.model} placeholder="gpt-4o-mini" onChange={(e) => setAi({ model: e.target.value })} />
            </Field>
            <Field label="API Key" hint="只存本次会话（关窗口要重填），不进备份">
              <Input
                type="password"
                value={ai.apiKey}
                placeholder="sk-..."
                autoComplete="off"
                onChange={(e) => setAi({ apiKey: e.target.value })}
              />
            </Field>
            <Field label={`温度（${ai.temperature.toFixed(1)}）`} hint="越高越发散。候选用途建议 0.7–1.0">
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.1}
                value={ai.temperature}
                onChange={(e) => setAi({ temperature: Number(e.target.value) })}
                className="w-full accent-brand"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Btn variant="primary" disabled={!health.ok || testing} onClick={test}>
              {testing ? '测试中…' : '测试连接'}
            </Btn>
            {!health.ok && <span className="text-[10px] text-ink-soft/85">{health.why}</span>}
            {result && (
              <span className={`text-[11px] ${result.ok ? 'text-brand' : 'text-red-600'}`}>
                {result.ok ? `通了：${result.text}` : result.text}
              </span>
            )}
          </div>
        </div>
      </Section>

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

