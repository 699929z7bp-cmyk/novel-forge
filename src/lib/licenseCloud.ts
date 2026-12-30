/**
 * 授权码服务端验签。
 *
 * 与 license.ts 的分工：那边只管「本机展示哪一档」，这里管「码是不是真的」。
 * 码的有效性完全由服务端 nf_licenses 表决定 —— 前端改代码、改 localStorage
 * 都造不出有效码，因为没有数据库写权限。
 *
 * 内测阶段只验真伪，不做功能门控：验签通过后把服务端返回的档位写回本机展示，
 * 但不会因此锁住任何功能。
 */
import { rpc, CloudError, isMissingFunction } from './cloud'
import { readSettings } from './sync'
import { savePlan, type PlanId } from './license'

export interface RedeemResult {
  ok: boolean
  plan?: PlanId
  seats?: number
  expiresAt?: string | null
  message?: string
}

const PLANS: PlanId[] = ['free', 'pro', 'studio']

/**
 * 兑换授权码：登录状态下调服务端验签并绑定账号。
 * 未登录 / 断网 / 码无效都返回 ok:false + 人话原因，不抛异常给界面。
 */
export async function redeemLicense(key: string): Promise<RedeemResult> {
  const settings = readSettings()
  if (!settings) {
    return { ok: false, message: '请先登录同步账号，再校验授权码' }
  }
  try {
    const r = await rpc<{
      ok: boolean
      plan?: string
      seats?: number
      expiresAt?: string | null
    }>('nf_license_redeem', { p_code: key }, settings.token)
    if (!r?.ok || !r.plan || !PLANS.includes(r.plan as PlanId)) {
      return { ok: false, message: '授权码无效' }
    }
    // 通过后才更新本机展示档位；验真与展示分开，避免本机自切被误当成已授权
    savePlan(r.plan as PlanId)
    return {
      ok: true,
      plan: r.plan as PlanId,
      seats: r.seats,
      expiresAt: r.expiresAt ?? null,
    }
  } catch (e) {
    return { ok: false, message: licenseError(e) }
  }
}

export interface LicenseStatus {
  valid: boolean
  plan?: PlanId
  seats?: number
  expiresAt?: string | null
  reason?: 'signed_out' | 'none' | 'invalid' | 'unavailable'
}

/**
 * 查当前账号的授权状态：用于换设备登录后恢复档位显示。
 * 未登录 / 没码 / 断网都返回 valid:false，不打扰用户。
 */
/**
 * 云端还没建 nf_license_status 时（现在就是这样：网关 404），每进一次账号页都会在控制台
 * 留一条红色 404。记下「函数没上线」这件事，同一次运行里就不再打；用户手动点「核对」
 * 会重置这个记性，重新问一次。
 */
let missingAt = 0
const MISSING_TTL = 10 * 60 * 1000

export function resetLicenseProbe(): void {
  missingAt = 0
}

export async function fetchLicenseStatus(): Promise<LicenseStatus> {
  const settings = readSettings()
  if (!settings) return { valid: false, reason: 'signed_out' }
  if (missingAt && Date.now() - missingAt < MISSING_TTL) return { valid: false, reason: 'unavailable' }
  try {
    const r = await rpc<{
      valid: boolean
      plan?: string
      seats?: number
      expiresAt?: string | null
      reason?: string
    }>('nf_license_status', {}, settings.token)
    if (!r?.valid || !r.plan || !PLANS.includes(r.plan as PlanId)) {
      return { valid: false, reason: r?.reason === 'none' ? 'none' : 'invalid' }
    }
    return {
      valid: true,
      plan: r.plan as PlanId,
      seats: r.seats,
      expiresAt: r.expiresAt ?? null,
    }
  } catch (e) {
    // 网关通但函数没上线：不是「没有授权码」，更不是断网。别把本机档位误抹成无效。
    if (isMissingFunction(e)) {
      missingAt = Date.now()
      return { valid: false, reason: 'unavailable' }
    }
    return { valid: false, reason: 'invalid' }
  }
}

function licenseError(e: unknown): string {
  if (isMissingFunction(e)) return '云端还没开通授权校验，码暂时无法核对；本机数据没动'
  if (e instanceof CloudError) {
    if (e.status === 401) return '登录已过期，请重新登录后再校验'
    if (e.status === 0) return '连不上云端，请检查网络后重试'
    return e.message || '授权码校验失败'
  }
  return e instanceof Error ? e.message : '授权码校验失败'
}
