import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from '../ui'
import { ConfirmButton } from '../ConfirmButton'
import { clearDsKey, readDsKey } from '../../lib/daosearch'
import { toast } from '../../lib/toast'

/** Key 只显示前后各 4 位：截图发出去也不至于把额度送人 */
const mask = (k: string): string => (k ? `${k.slice(0, 4)}••••${k.slice(-4)}` : '')

/**
 * 数据来源与 Key：设置 →「数据与备份」里的一块。
 *
 * 为什么放在这：作者要交稿给别人、要换电脑、要卸载重装时，第一个问的是
 * 「我的榜单是哪来的、Key 存在哪、怎么清干净」。这一块只回答这三件事。
 */
export function DataSourcePanel() {
  const navigate = useNavigate()
  const [key, setKey] = useState(() => readDsKey())

  // 在别的窗口刚清过 / 刚填过，回到这个窗口要跟着变
  useEffect(() => {
    const sync = () => setKey(readDsKey())
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [])

  const clear = () => {
    clearDsKey()
    setKey('')
    toast('已清除本机的 DaoSearch Key；市场调研的联网榜单要重新填', 'ok')
  }

  return (
    <Section
      title="第三方数据：DaoSearch 榜单"
      desc="市场调研的「联网榜单」拉的是 daosearch.io 的公开榜单；不联网、不填 Key 也能手录对标书。"
      actions={key ? <Badge tone="brand">Key 已配置</Badge> : <Badge tone="muted">未配置 Key</Badge>}
    >
      <div className="space-y-2.5 text-small leading-relaxed text-ink-soft">
        <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-medium text-ink">Key 存哪</span>
            <span>
              只存这台机器的浏览器本地（<code className="rounded bg-paper-deep px-1 text-micro">nf:ds-key</code>），
              不进备份、不随书同步、不上传到云端；换电脑或卸载重装要重新填。
            </span>
          </div>
          <div className="mt-1">
            {key ? (
              <span className="tabular-nums text-ink-soft/90">{mask(key)}</span>
            ) : (
              <span className="text-ink-soft/80">现在没有填 Key：只能手录书单，联网榜单用不了。</span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-medium text-ink">发出去的是什么</span>
            <span>
              只有「平台 + 榜单 + 你的 Key」这一条查询；不包含你的书名、正文、设定、人物。
              这和 AI 外发不是一回事，所以这里不需要签知情书。
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-medium text-ink">商用</span>
            <span>
              榜单数据用于对外商业产品（卖给他人、做成收费服务）时，需要自行向 DaoSearch 取得授权；
              个人写作参照按其服务条款使用。这里只存一份名次与字数快照，不转售数据。
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Btn size="sm" variant="outline" onClick={() => navigate('/verify')}>
            去市场调研 →
          </Btn>
          {key ? (
            <ConfirmButton
              onConfirm={clear}
              // 不传 itemName：那会把 aria-label 改成「删除「DaoSearch Key」」，
              // 读屏听到的和屏幕上写的「清除 Key」不是一个词（WCAG 2.5.3 label-in-name）
              confirmText="确认清除"
              title="清除本机保存的 DaoSearch Key；已导入的对标书不受影响"
              detail="只删本机这一份 Key，已导入的对标书与台账都还在"
              className="inline-flex h-8 items-center rounded-md border border-danger-line/60 px-2.5 text-small text-danger-ink transition-colors hover:bg-danger-bg"
            >
              清除 Key
            </ConfirmButton>
          ) : (
            <span className="text-micro text-ink-soft/80">没有可清的东西。</span>
          )}
        </div>
      </div>
    </Section>
  )
}
