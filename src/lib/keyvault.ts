import { bytesToBase64 } from './pbkdf2'

/**
 * API Key 的落点，三种保存策略：
 * 1. 仅本次会话（默认）：sessionStorage，关窗即失效，重开要重填；
 * 2. 记住在这台设备：**加密**后写 localStorage，密钥放在浏览器的 CryptoKey 库里（不可导出）；
 * 3. 不保存：只留内存副本，刷新即丢。
 * 无论哪种，Key 都不进备份、不进云端。
 *
 * 诚实说明：这挡的是「别人拷走这台电脑上的 localStorage 文件 / 同步盘带出去」，
 * 挡不住「已经能在本页执行脚本的攻击者」（他可以直接调用同样的解密函数）。
 * 想要后者需要口令加密，那就要每次启动输一次口令 —— 对写作工具来说太重，这里不做。
 */
const SESSION_KEY = 'nf:ai-key'
const REMEMBER_KEY = 'nf:ai-key-remember'
const PREF_KEY = 'nf:ai-remember' // '1' 记住 | '0' 不保存 | 缺省 = 仅本次会话
/** 老版本留下的明文形态；读到就迁移成密文 */
const PLAIN_PREFIX = 'plain:'
const ENC_PREFIX = 'enc:v1:'
let memory = ''

export type KeyPref = 'session' | 'device' | 'memory'

export function readKeyPref(): KeyPref {
  try {
    const v = localStorage.getItem(PREF_KEY)
    if (v === '1') return 'device'
    if (v === '0') return 'memory'
  } catch {
    /* 隐私模式 */
  }
  return 'session'
}

/* ---------------- 设备密钥：不可导出的 AES-GCM，存在 IndexedDB ---------------- */

const DB_NAME = 'nf-vault'
const STORE = 'keys'
const KEY_ID = 'ai-key'

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('no indexedDB'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const dbi = req.result
      if (!dbi.objectStoreNames.contains(STORE)) dbi.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('open failed'))
  })

const idbGet = async <T>(k: string): Promise<T | null> => {
  const dbi = await openDb()
  return new Promise((resolve, reject) => {
    const t = dbi.transaction(STORE, 'readonly').objectStore(STORE).get(k)
    t.onsuccess = () => resolve((t.result as T) ?? null)
    t.onerror = () => reject(t.error)
  })
}

const idbSet = async (k: string, v: unknown): Promise<void> => {
  const dbi = await openDb()
  return new Promise((resolve, reject) => {
    const t = dbi.transaction(STORE, 'readwrite').objectStore(STORE).put(v, k)
    t.onsuccess = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

const idbDel = async (k: string): Promise<void> => {
  const dbi = await openDb()
  return new Promise((resolve, reject) => {
    const t = dbi.transaction(STORE, 'readwrite').objectStore(STORE).delete(k)
    t.onsuccess = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

const subtle = (): SubtleCrypto | null =>
  typeof crypto !== 'undefined' && crypto.subtle ? crypto.subtle : null

/** 拿设备密钥；没有就生成一把。生成时 extractable=false：JS 拿不走原始字节 */
async function deviceKey(create: boolean): Promise<CryptoKey | null> {
  const s = subtle()
  if (!s) return null
  try {
    const cur = await idbGet<CryptoKey>(KEY_ID)
    if (cur) return cur
    if (!create) return null
    const k = await s.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await idbSet(KEY_ID, k)
    return k
  } catch {
    return null
  }
}

const b64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function encryptText(text: string): Promise<string | null> {
  const s = subtle()
  const key = await deviceKey(true)
  if (!s || !key) return null
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const buf = await s.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, new TextEncoder().encode(text))
  return `${ENC_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(buf))}`
}

async function decryptText(blob: string): Promise<string> {
  const s = subtle()
  const key = await deviceKey(false)
  if (!s || !key) return ''
  const rest = blob.slice(ENC_PREFIX.length)
  const [ivB64, ctB64] = rest.split(':')
  if (!ivB64 || !ctB64) return ''
  try {
    const buf = await s.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(ivB64) as unknown as BufferSource },
      key,
      b64ToBytes(ctB64) as unknown as BufferSource,
    )
    return new TextDecoder().decode(buf)
  } catch {
    // 设备密钥被清过（换浏览器 / 清了站点数据）：密文再也解不开，按「没存」处理
    return ''
  }
}

/* ---------------- 对外接口 ---------------- */

/** 同步读：只认内存与会话存储。设备密文要解密，走 loadKey() */
export function readKey(): string {
  if (memory) return memory
  try {
    return sessionStorage.getItem(SESSION_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * 启动时调一次：把「记住在这台设备」的密文解开塞回内存。
 * 解不开（换了浏览器、清了站点数据）就当没存过，界面上让人重填一次。
 */
export async function loadKey(): Promise<string> {
  if (memory) return memory
  const session = readKey()
  if (session) return session
  let blob = ''
  try {
    blob = localStorage.getItem(REMEMBER_KEY) ?? ''
  } catch {
    return ''
  }
  if (!blob) return ''
  if (blob.startsWith(PLAIN_PREFIX)) {
    // 老版本明文：能读到就顺手升级成密文
    const plain = blob.slice(PLAIN_PREFIX.length)
    memory = plain
    await saveEncrypted(plain)
    return plain
  }
  if (!blob.startsWith(ENC_PREFIX)) return ''
  const plain = await decryptText(blob)
  if (plain) {
    memory = plain
    try {
      sessionStorage.setItem(SESSION_KEY, plain)
    } catch {
      /* 会话存储满/被禁：仅本次内存 */
    }
  }
  return plain
}

async function saveEncrypted(v: string): Promise<void> {
  try {
    if (!v) {
      localStorage.removeItem(REMEMBER_KEY)
      return
    }
    const enc = await encryptText(v)
    if (enc) localStorage.setItem(REMEMBER_KEY, enc)
    else localStorage.setItem(REMEMBER_KEY, `${PLAIN_PREFIX}${v}`) // 没有 WebCrypto：退化为明文，界面会提示
  } catch {
    /* 存不住就只留内存 */
  }
}

/**
 * 写密钥。同步部分立刻生效（会话存储 / 偏好），设备密文异步补上。
 * 调用方不需要 await —— 这也让老的调用点一行都不用改。
 */
export function writeKey(v: string, pref: KeyPref = readKeyPref()): void {
  memory = pref === 'memory' ? v : ''
  try {
    if (pref === 'device') localStorage.setItem(PREF_KEY, '1')
    else if (pref === 'memory') localStorage.setItem(PREF_KEY, '0')
    else localStorage.removeItem(PREF_KEY)

    if (v) sessionStorage.setItem(SESSION_KEY, v)
    else sessionStorage.removeItem(SESSION_KEY)
  } catch {
    /* 隐私模式：只留内存 */
  }
  void saveEncrypted(pref === 'device' ? v : '')
}

/** 「记住在这台设备」那一条是不是还没加密（旧版遗留 / 浏览器不支持 WebCrypto） */
export function deviceStoreIsPlain(): boolean {
  try {
    const blob = localStorage.getItem(REMEMBER_KEY) ?? ''
    return blob.startsWith(PLAIN_PREFIX)
  } catch {
    return false
  }
}

/** 清除密钥（三处一起清），偏好保留 */
export function clearKey(): void {
  memory = ''
  try {
    localStorage.removeItem(REMEMBER_KEY)
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    /* 同上 */
  }
  void idbDel(KEY_ID).catch(() => {})
}
