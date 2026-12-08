import { useState } from 'react'
import { Btn, Field, Input, Switch } from './ui'
import { useApp } from '../store/app'
import { aiHealth, aiPing } from '../lib/ai'

const PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: '月之暗面', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { label: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
]

/**
 * AI 接口配置：开关、厂商预设、Base URL、模型、Key、温度、测试连接。
 * 只负责「配」，不管「用」—— 真正出候选的地方在验证 / 方向 / 正文三页。
 */
export function AiConfig() {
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
      <div>
        <div className="flex items-center gap-2.5">
          <Switch checked={ai.enabled} onChange={(next) => setAi({ enabled: next })} label="开启 AI 辅助" />
          <span className="text-small font-medium">开启 AI 辅助</span>
        </div>
        <span className="mt-1 block text-[10px] text-ink-soft/85">关掉后所有「AI 出候选」按钮变灰</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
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
          <Input value={ai.baseUrl} placeholder="https://api.openai.com/v1" onChange={(e) => setAi({ baseUrl: e.target.value })} />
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
  )
}
