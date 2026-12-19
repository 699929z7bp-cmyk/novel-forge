import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Btn, Section } from './ui'
import { hostOf, probeCloud, type CloudHealth } from '../lib/cloudHealth'
import { daysSinceDiskBackup } from '../lib/diskBackup'

/**
 * 云端状态与逃生卡：放在「云端与协作」最上面。
 * 平时只是一行低调的状态；真连不上时给出「稿子在哪、怎么留住、去哪切服务器」三步，
 * 不把作者留在一句英文报错里。
 */
export function CloudHealthCard() {
  const nav = useNavigate()
  const [health, setHealth] = useState<CloudHealth | null>(null)
  const [checking, setChecking] = useState(false)

  const check = async (): Promise<void> => {
    setChecking(true)
    try {
      setHealth(await probeCloud())
    } catch {
      /* probeCloud 自己兜住了所有网络错误，这里只防意外 */
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    void check()
    // 从离线恢复时自动重测一次，不用手点
    const wake = () => void check()
    window.addEventListener('online', wake)
    return () => window.removeEventListener('online', wake)
  }, [])

  const down = health != null && !health.reachable
  const days = daysSinceDiskBackup()

  return (
    <Section
      title="云端状态"
      desc="书稿同步到哪台服务器、现在连不连得上。默认连的是墨稿的云端地址，也可以在「高级」里换成自己搭的服务。"
      actions={
        <Btn variant="ghost" size="sm" onClick={() => void check()} disabled={checking}>
          {checking ? '检测中…' : '重新检测'}
        </Btn>
      }
    >
      <div className="space-y-2 text-small leading-relaxed">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ink-soft">当前服务器</span>
          <code className="break-all rounded-md border border-line bg-paper/70 px-2 py-1 text-small text-ink">
            {hostOf(health?.base ?? '')}
          </code>
          {health?.custom && <span className="text-ink-soft/85">（你自己填的地址）</span>}
          {health && (
            <span className={health.reachable ? 'text-brand' : 'text-warn-ink'}>
              {health.reachable ? `可达 · ${health.latencyMs}ms` : '连不上'}
            </span>
          )}
          {!health && !checking && <span className="text-ink-soft/85">还没检测</span>}
        </div>
        {health && <div className="text-ink-soft/85">{health.reason}</div>}
      </div>

      {down && (
        <div className="mt-3 space-y-2 rounded-lg border border-warn-line-strong bg-warn-bg px-3 py-2.5 text-small leading-relaxed text-warn-ink">
          <div className="font-semibold">连不上服务器，但你的稿子没有丢</div>
          <div>· 已经写下的内容都还在这台电脑上，可以继续写；联网后会自动补推。</div>
          <div>· 为防止清缓存或重装把本机数据一起带走，先去「数据与备份」落一份磁盘备份或导出 JSON{days != null && days >= 7 ? '（已经超过 7 天没备份了）' : ''}。</div>
          <div>· 如果你用的是自己搭的服务，检查它是否在运行；否则到「高级」里确认服务器地址，或等服务恢复。</div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" size="sm" onClick={() => nav('/settings?tab=data')}>
              去「数据与备份」
            </Btn>
            <Btn variant="outline" size="sm" onClick={() => nav('/settings?tab=advanced')}>
              检查服务器地址
            </Btn>
          </div>
        </div>
      )}
    </Section>
  )
}
