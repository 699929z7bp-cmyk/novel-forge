import { CLOUD_BASE, getBaseUrl, setBaseUrl } from './cloud'

/**
 * 自托管多环境（阶段 D 24）。
 *
 * 单个「服务器地址」够用，但容灾时要在「线上网关 / 备用网关 / 本机」之间来回切。
 * 这里存一份具名环境列表（localStorage，不随书同步），一键切换只改当前地址；
 * 切换后旧令牌作废、要重新登录（和 AdvancedPanel 手填地址的行为一致）。
 *
 * 「默认云端」不进列表——它是兜底，随时能从恢复默认回到它。
 */
const ENVS_KEY = 'nf:cloud-envs'

export interface CloudEnv {
  name: string
  url: string
}

/** 读环境列表：坏数据不炸界面，当成空列表 */
export function listEnvs(): CloudEnv[] {
  try {
    const raw = localStorage.getItem(ENVS_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((e): e is CloudEnv =>
        !!e && typeof e.name === 'string' && typeof e.url === 'string' && /^https?:\/\//i.test(e.url),
      )
      .map((e) => ({ name: e.name.trim().slice(0, 24) || '未命名', url: e.url.trim().replace(/\/+$/, '') }))
      .filter((e) => e.url.length > 0)
  } catch {
    return []
  }
}

function saveEnvs(envs: CloudEnv[]): void {
  try {
    localStorage.setItem(ENVS_KEY, JSON.stringify(envs))
  } catch {
    /* 隐私模式存不住：本次会话内 ListEnvs 仍读不到，但不该让界面崩 */
  }
}

/** 新增或覆盖同名环境；返回新列表。名字去空格、大小写不敏感去重 */
export function upsertEnv(name: string, url: string): CloudEnv[] {
  const key = name.trim().toLowerCase()
  const envs = listEnvs().filter((e) => e.name.toLowerCase() !== key)
  envs.push({ name: name.trim().slice(0, 24) || '未命名', url: url.trim().replace(/\/+$/, '') })
  saveEnvs(envs)
  return envs
}

export function removeEnv(name: string): CloudEnv[] {
  const key = name.trim().toLowerCase()
  const envs = listEnvs().filter((e) => e.name.toLowerCase() !== key)
  saveEnvs(envs)
  return envs
}

/** 当前地址是否正好是某个环境（用来高亮「正在用」） */
export function activeEnvName(): string | null {
  const cur = getBaseUrl()
  return listEnvs().find((e) => e.url === cur)?.name ?? null
}

/** 切到某个环境：只改地址，令牌清理交给调用方（和手填地址共用同一套善后） */
export function switchEnv(name: string): boolean {
  const env = listEnvs().find((e) => e.name.toLowerCase() === name.trim().toLowerCase())
  if (!env) return false
  setBaseUrl(env.url)
  return true
}

/** 默认云端地址，给界面显示用 */
export const DEFAULT_URL = CLOUD_BASE
