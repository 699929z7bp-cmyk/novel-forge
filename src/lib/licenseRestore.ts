/**
 * 授权档位恢复（阶段 C / P2-7）。
 *
 * 「权益与席位」页已从导航隐藏，原来只有那一页进页时才调 nf_license_status，
 * 于是换设备登录后没人把账号里的档位写回本机展示层。
 * 这里把「查服务端状态 → 写回本机」抽成单一真源，两个时机都调：
 *   ① App 启动（本机已记着登录令牌时）
 *   ② 登录 / 注册成功后（AuthPage）
 *
 * 内测阶段档位只影响席位数字展示、不锁任何功能，所以失败一律静默——
 * 离线、未登录、查不到码都保持本机现状，绝不弹窗打扰写作。
 */
import { fetchLicenseStatus, type LicenseStatus } from './licenseCloud'
import { savePlan, type PlanId } from './license'

/**
 * 服务端确认有效才写回；返回是否恢复成功，便于测试与调用方判断。
 * 调用方若已经查过状态（如权益页本身要显示有效期），可传入复用，避免二次请求。
 */
export async function restorePlanFromCloud(known?: LicenseStatus): Promise<boolean> {
  const s = known ?? (await fetchLicenseStatus())
  if (s.valid && s.plan) {
    const plan = s.plan as PlanId
    savePlan(plan)
    return true
  }
  return false
}
