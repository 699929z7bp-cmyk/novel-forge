import fs from 'node:fs'
function edit(p, pairs) {
  const raw = fs.readFileSync(p, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = raw.replace(/\r\n/g, '\n')
  for (const [a, b] of pairs) {
    if (!src.includes(a)) throw new Error('MISS ' + p + ' :: ' + JSON.stringify(a.slice(0, 40)))
    src = src.replace(a, b)
  }
  fs.writeFileSync(p, src.replace(/\n/g, eol))
}
edit('src/store/app.ts', [
  [`import { DEFAULT_AI, type AiConfig } from '../lib/ai'`, `import { DEFAULT_AI, type AiConfig } from '../lib/ai'\nimport { readKey, writeKey } from '../lib/keyvault'`],
  [`      ai: DEFAULT_AI,
      setAi: (patch) => set((s) => ({ ai: { ...s.ai, ...patch } })),`, `      // 密钥不进 localStorage：开局从会话存储捞，改的时候同步写回会话存储
      ai: { ...DEFAULT_AI, apiKey: readKey() },
      setAi: (patch) =>
        set((s) => {
          if (patch.apiKey !== undefined) writeKey(patch.apiKey)
          return { ai: { ...s.ai, ...patch } }
        }),`],
  [`    { name: 'novel-forge-app' },`, `    {
      name: 'novel-forge-app',
      /** 其余设置照旧持久化，只有 API Key 剔出去 */
      partialize: (s) => ({ ...s, ai: { ...s.ai, apiKey: '' } }),
      merge: (persisted, current) => {
        const next = { ...current, ...(persisted as Partial<AppState>) }
        return { ...next, ai: { ...next.ai, apiKey: readKey() } }
      },
    },`],
])
edit('src/pages/AiPage.tsx', [
  [`<Field label="API Key" hint="只存本机；换机器要重填">`, `<Field label="API Key" hint="只存本次会话（关窗口要重填），不进备份">`],
])
console.log('P2-03 密钥挪出 localStorage')
