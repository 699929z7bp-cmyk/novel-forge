import { useState } from 'react'
import { Btn, Section } from '../ui'
import { getBaseUrl, isCustomBase, resetBaseUrl, setBaseUrl } from '../../lib/cloud'
import { clearSettings } from '../../lib/sync'
import { clearKey } from '../../lib/keyvault'
import { keysToReset } from '../../lib/settingsRegistry'
import { toast } from '../../lib/toast'

/** 把地址拆成「协议 / 主机 / 端口」，拆不开就原样返回——绝不因为用户填错就抛异常 */
function describe(raw: string): { ok: boolean; proto: string; host: string; port: string; local: boolean } {
  try {
    const u = new URL(raw)
    const local = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname)
    return { ok: true, proto: u.protocol.replace(':', ''), host: u.hostname, port: u.port || (u.protocol === 'https:' ? '443' : '80'), local }
  } catch {
    return { ok: false, proto: '', host: raw, port: '', local: false }
  }
}

/**
 * 高级：平时用不到的连接设置放这里，默认折叠在主区最底部。
 * 服务器地址尤其不该放在账号卡里 —— 改错会导致无法登录，所以单独收在这里并加二次确认。
 */
export function AdvancedPanel({ onSignedOut }: { onSignedOut: () => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => getBaseUrl())
  const [confirming, setConfirming] = useState(false)
  const [custom, setCustom] = useState(() => isCustomBase())
  const [confirmReset, setConfirmReset] = useState(false)

  const current = describe(getBaseUrl())
  const next = describe(draft)

  const commit = () => {
    try {
      setBaseUrl(draft)
      // 旧令牌只对旧服务器有效：换完必须重登，否则每个请求都是 401
      clearSettings()
      setCustom(isCustomBase())
      setEditing(false)
      setConfirming(false)
      onSignedOut()
      toast('服务器地址已换，请重新登录一次', 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '地址不对', 'error')
    }
  }

  const useDefault = () => {
    resetBaseUrl()
    clearSettings()
    setCustom(false)
    setDraft(getBaseUrl())
    onSignedOut()
    toast('已改回默认云端地址，请重新登录', 'ok')
  }

  const resetLocalPrefs = () => {
    // 清哪些键由 settingsRegistry 说了算：界面上「重置」和清单必须永远是同一份
    for (const k of keysToReset()) {
      try {
        localStorage.removeItem(k)
      } catch {
        /* 隐私模式读不到也不影响 */
      }
    }
    clearKey()
    setConfirmReset(false)
    toast('外观与 AI 设置已恢复默认，正在刷新', 'ok')
    setTimeout(() => window.location.reload(), 400)
  }

  if (__SINGLE_FILE__) {
    return (
      <div className="space-y-4">
        <Section title="高级" desc="离线单文件版没有服务器，也没有需要调的高级项。">
          <div className="text-xs leading-relaxed text-ink-soft">
            数据、AI、外观都在前面的分区里；这一页留空是故意的。
          </div>
        </Section>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Section
        title="服务器地址"
        desc="只有你自己搭建了专属服务时才需要改。改成他人的地址等于把账号信息交给对方，请勿随意填写来源不明的地址。"
      >
        <details className="text-xs text-ink-soft">
          <summary className="cursor-pointer select-none">
            当前：<span className="break-all font-medium text-ink">{getBaseUrl()}</span>
            <span className="ml-1 text-ink-soft/80">（点开查看连接信息 / 修改）</span>
          </summary>

          <div className="mt-2 space-y-2">
            <div className="grid gap-1 rounded-lg border border-line bg-paper/60 px-3 py-2 sm:grid-cols-3">
              <div>
                协议：<span className="text-ink">{current.ok ? current.proto : '无法解析'}</span>
              </div>
              <div>
                主机：<span className="break-all text-ink">{current.host}</span>
              </div>
              <div>
                端口：<span className="text-ink">{current.port || '—'}</span>
              </div>
            </div>
            {current.ok && current.proto === 'http' && !current.local && (
              <div className="rounded-lg border border-warn-line bg-warn-bg/70 px-3 py-2 leading-relaxed text-warn-ink">
                这条地址是 http 明文：账号密码和书稿会以明文经过网络。远程使用请务必换成 https。
              </div>
            )}
            <div className="leading-relaxed">
              连接是否安全由浏览器校验；想查看证书，点浏览器地址栏左侧的小锁图标即可。这里显示的是当前实际连接的地址信息。
            </div>

            {!editing ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Btn variant="outline" size="sm" onClick={() => { setDraft(getBaseUrl()); setEditing(true); setConfirming(false) }}>
                  改服务器地址
                </Btn>
                {custom && (
                  <Btn variant="ghost" size="sm" onClick={useDefault}>
                    恢复默认云端
                  </Btn>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                <input
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value)
                    setConfirming(false)
                  }}
                  placeholder="https://你的域名"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink outline-none focus:border-brand"
                />
                <div className="flex flex-wrap items-baseline gap-2">
                  <span>将连到</span>
                  <span className="break-all font-medium text-ink">
                    {next.ok ? `${next.proto}://${next.host}:${next.port}` : '（地址填得不像个网址）'}
                  </span>
                  {next.ok && next.proto === 'http' && !next.local && <span className="text-warn-ink-soft">明文传输</span>}
                </div>
                {confirming ? (
                  <div className="rounded-lg border border-warn-line bg-warn-bg/70 px-3 py-2 leading-relaxed text-warn-ink">
                    确认切到上面这条地址？切换后当前登录会失效，需要在新服务器上重新登录；书稿不会跟着搬过去。
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Btn variant="primary" size="sm" onClick={commit}>
                        确认切换
                      </Btn>
                      <Btn variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                        再想想
                      </Btn>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Btn variant="primary" size="sm" onClick={() => setConfirming(true)}>
                      保存并切换
                    </Btn>
                    <Btn variant="ghost" size="sm" onClick={() => { setEditing(false); setDraft(getBaseUrl()) }}>
                      取消
                    </Btn>
                  </div>
                )}
              </div>
            )}
          </div>
        </details>
      </Section>

      <Section title="重置本机设置" desc="只清外观与 AI 偏好，不碰书稿、不碰云端；清完自动刷新。">
        <div className="flex flex-wrap items-center gap-2">
          {confirmReset ? (
            <>
              <span className="text-xs text-warn">确认恢复默认？外观与 AI 密钥会一起清掉。</span>
              <Btn variant="outline" onClick={resetLocalPrefs}>
                确认恢复
              </Btn>
              <Btn variant="ghost" onClick={() => setConfirmReset(false)}>
                取消
              </Btn>
            </>
          ) : (
            <Btn variant="ghost" onClick={() => setConfirmReset(true)}>
              恢复默认外观与 AI 设置
            </Btn>
          )}
        </div>
      </Section>
    </div>
  )
}
