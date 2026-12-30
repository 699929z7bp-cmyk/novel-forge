import { useEffect, useState } from 'react'
import { Btn, Field, Input, Switch } from './ui'
import { useApp } from '../store/app'
import { aiHealth, aiPing } from '../lib/ai'
import { clearKey, deviceStoreIsPlain, readKeyPref, writeKey, type KeyPref } from '../lib/keyvault'

const PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: '月之暗面', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { label: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
]

const ACK_KEY = 'nf:ai-egress-ack'

const KEY_PREFS: { id: KeyPref; label: string; note: string }[] = [
  { id: 'session', label: '仅本次会话', note: '关窗即失效，下次打开要重填' },
  { id: 'device', label: '记住在这台设备（加密）', note: '密文存在本浏览器，钥匙在浏览器密钥库；换设备、清浏览器数据都会丢' },
  { id: 'memory', label: '不保存', note: '刷新页面就没了' },
]

/**
 * AI 接口配置：开关、厂商预设、Base URL、模型、Key、温度、测试连接。
 * 只负责「配」，不管「用」—— 真正出候选的地方在方向 / 正文两页。
 */
export function AiConfig() {
  const ai = useApp((s) => s.ai)
  const setAi = useApp((s) => s.setAi)
  const health = aiHealth(ai)

  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [pref, setPref] = useState<KeyPref>(readKeyPref)
  const [showKey, setShowKey] = useState(false)
  const [ack, setAck] = useState(() => {
    try {
      return localStorage.getItem(ACK_KEY) === '1'
    } catch {
      return false
    }
  })
  const [askEgress, setAskEgress] = useState(false)
  /** 用户点了某个「会外发」动作但还没签知情书：记住动作，同意后原样继续，不用再点一次 */
  const [pendingAction, setPendingAction] = useState<'toggle' | 'test' | null>(null)
  /** 设备加密是异步的：写完等半秒再回读一次，才知道是密文还是降级成了明文 */
  const [plainFallback, setPlainFallback] = useState(false)

  useEffect(() => {
    if (pref !== 'device') {
      setPlainFallback(false)
      return
    }
    const t = window.setTimeout(() => setPlainFallback(deviceStoreIsPlain()), 500)
    return () => window.clearTimeout(t)
  }, [pref, ai.apiKey])

  const acceptEgress = () => {
    try {
      localStorage.setItem(ACK_KEY, '1')
    } catch {
      /* 隐私模式：只在这次会话里记住 */
    }
    setAck(true)
    setAskEgress(false)
    // 知情之后把用户原本的动作补做完：开开关 / 继续这次测试连接。
    // 这是全模块所有外发动作的唯一闸门——测试连接也会把 Key 发出去，不能绕过。
    if (pendingAction === 'toggle') setAi({ enabled: true })
    else if (pendingAction === 'test') void runTest()
    setPendingAction(null)
  }

  const declineEgress = () => {
    setAskEgress(false)
    setPendingAction(null)
  }

  const toggle = (next: boolean) => {
    // 开启前必须先看一次「哪些内容会离开本机」，关掉不需要
    if (next && !ack) {
      setPendingAction('toggle')
      setAskEgress(true)
      return
    }
    setAi({ enabled: next })
  }

  const changePref = (next: KeyPref) => {
    setPref(next)
    writeKey(ai.apiKey, next)
  }

  const changeKey = (v: string) => {
    setAi({ apiKey: v })
    writeKey(v, pref)
  }

  const wipeKey = () => {
    clearKey()
    setAi({ apiKey: '' })
    setResult(null)
  }

  const runTest = async () => {
    setTesting(true)
    setResult(null)
    try {
      const t = await aiPing(ai)
      setResult({ ok: true, text: t || '可用' })
      // 能连通就顺手打开，省得用户再回来按一次开关
      if (!ai.enabled) setAi({ enabled: true })
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : '连接失败' })
    } finally {
      setTesting(false)
    }
  }

  const test = () => {
    // 测试连接会把 Key 和一次请求发到填写的 Base URL——同样属于「会外发」，
    // 必须过知情闸门，不能因为用户还没点开关就偷偷放行。
    if (!ack) {
      setPendingAction('test')
      setAskEgress(true)
      return
    }
    void runTest()
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2.5">
          <Switch checked={ai.enabled} onChange={toggle} label="开启 AI 辅助" />
          <span className="text-small font-medium">开启 AI 辅助</span>
        </div>
        <span className="mt-1 block text-small text-ink-soft/85">关掉后，各页的 AI 候选区会提示先回来配置</span>
      </div>

      {askEgress && (
        <div className="rounded-xl border border-brand/45 bg-brand/[0.06] p-3">
          <div className="text-small font-medium text-ink">开启前先看清楚：哪些内容会离开这台电脑</div>
          <ul className="mt-2 space-y-1 text-small leading-relaxed text-ink-soft">
            <li>· 会发送：你选中的正文片段、方向页的题材与关键词、以及你的提示词。</li>
            <li>· 连「测试连接」也会把你在上面填的 API Key 发到填写的 Base URL 做一次最小请求。</li>
            <li>· 不会发送：书库全量、设定集、合同、账号密码。</li>
            <li>· 接收方：你上面填的模型服务商；对方是否留存、是否用于训练，取决于它的条款，本产品无法保证。</li>
            <li>· 想完全不外发：把 Base URL 指向本机的 Ollama 等本地模型。</li>
          </ul>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Btn variant="primary" onClick={acceptEgress}>
              我已了解，{pendingAction === 'test' ? '继续测试连接' : '继续开启'}
            </Btn>
            <Btn variant="ghost" onClick={declineEgress}>先不开</Btn>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={ai.baseUrl === p.baseUrl}
            onClick={() => setAi({ baseUrl: p.baseUrl, model: p.model })}
            className={`min-h-7 rounded-md border px-2 py-1 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
              ai.baseUrl === p.baseUrl ? 'border-brand bg-brand/8 text-brand' : 'border-line bg-surface text-ink-soft hover:text-ink'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* 单列：452 宽下双列会让两边的提示各折 2–3 行，读起来像两列断句 */}
      <div className="grid gap-4">
        <Field label="Base URL" hint="到 /v1 为止，程序自己拼 /chat/completions">
          <Input value={ai.baseUrl} placeholder="https://api.openai.com/v1" onChange={(e) => setAi({ baseUrl: e.target.value })} />
        </Field>
        <Field label="模型名" hint="用厂商文档里的确切名字">
          <Input value={ai.model} placeholder="gpt-4o-mini" onChange={(e) => setAi({ model: e.target.value })} />
        </Field>
        <Field label="API Key" hint={KEY_PREFS.find((p) => p.id === pref)?.note ?? ''}>
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <Input
                type={showKey ? 'text' : 'password'}
                value={ai.apiKey}
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => changeKey(e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="min-h-7 shrink-0 rounded-md border border-line px-2 py-1 text-small text-ink-soft hover:text-ink"
              aria-label={showKey ? '隐藏密钥' : '显示密钥'}
            >
              {showKey ? '隐藏' : '显示'}
            </button>
            <button
              type="button"
              onClick={wipeKey}
              className="min-h-7 shrink-0 rounded-md border border-line px-2 py-1 text-small text-ink-soft hover:text-ink"
            >
              清除
            </button>
          </div>
        </Field>
        <Field label={`温度（${ai.temperature.toFixed(1)}）`} hint="越高越发散，范围 0–1.4；候选建议 0.7–1.0。正文改写会自动用更稳的温度，不受这条影响。">
          <div className="flex h-7 items-center">
            <input
              type="range"
              min={0}
              max={1.4}
              step={0.1}
              value={ai.temperature}
              onChange={(e) => setAi({ temperature: Number(e.target.value) })}
              className="h-7 w-full accent-brand"
            />
          </div>
          <div className="mt-0.5 flex justify-between text-small text-ink-soft/85">
            <span>0 更稳</span>
            <span>1.4 更发散</span>
          </div>
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-small text-ink-soft/85">密钥保存策略</span>
        {KEY_PREFS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => changePref(p.id)}
            aria-pressed={pref === p.id}
            className={`min-h-7 rounded-md border px-2 py-1 text-small transition-[color,background-color,border-color] ${
              pref === p.id ? 'border-brand/45 bg-brand/8 text-ink' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {pref === 'device' && plainFallback && (
        <div className="rounded-lg border border-warn-line bg-warn-bg/70 px-3 py-2 text-small leading-relaxed text-warn-ink">
          这台浏览器没给 WebCrypto，密钥只能明文存在本地。想更稳一点：改用「仅本次会话」，或换用桌面版 / 现代浏览器。
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Btn variant="primary" disabled={testing} onClick={test}>
          {testing ? '测试中…' : '测试连接'}
        </Btn>
        {!health.ok && <span className="text-small text-ink-soft/85">{health.why}</span>}
        {result && (
          <span className={`text-small ${result.ok ? 'text-brand' : 'text-danger-ink'}`}>
            {result.ok ? `通了：${result.text}` : result.text}
          </span>
        )}
      </div>
    </div>
  )
}
