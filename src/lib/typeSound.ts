/**
 * 打字机音效。
 *
 * 为什么自己合成、不用素材文件：桌面版是本地安装的（Tauri），一个 mp3 就得进打包、
 * 还得管路径与解码；而键盘声本来就是「一段噪声 + 一个短衰减」，WebAudio 几行就够，
 * 零资源、零网络、离线可用，体积为零。
 *
 * 为什么不做「逐字打印动画」：中文靠输入法上屏，一个字往往一次上来一串；
 * 在 textarea 上做延迟显示会跟 IME 抢光标，是写作工具里最典型的「听着酷、用着崩」。
 * 真正的打字机体感 = 光标固定在视口 1/3 + 敲键有声。
 *
 * 0.1.33 修的三件事（0.1.32 装上去「不响」）：
 * ① WebView2 里 AudioContext 首次是 suspended，原来 void resume() 之后立刻 start，
 *    节点排进了一个停摆的时钟，第一声（也是最该响的那声）必然丢。改成 await resume 再排音。
 * ② 音量太小：噪声峰值只有 0.175、28ms 就收干，笔记本小喇叭基本听不见。
 * ③ 没有音色可选：加 机械 / 老式 / 轻点 三种，切换时立刻试听一声。
 *
 * 0.1.34 只改一件事：三种音色的差别拉大。
 * 0.1.33 的 mech 与 type 差距只有「2400Hz vs 1050Hz」，尾巴 50ms vs 70ms，
 * 峰值系数都是 0.95 —— 实测听上去就是「同一声响了两遍」。现在按三个维度一起分开：
 *   频谱重心：3200Hz（脆）/ 820Hz（闷）/ 4000Hz 高通（薄）
 *   时长：    38+回弹 30ms（短促）/ 110ms（拖尾巴）/ 18ms（一闪）
 *   低频厚度：0.20（几乎无）/ 0.60（明显「咚」）/ 无
 * 换音色时试听音量抬到 0.7，否则在小喇叭上根本分不出来。
 */

export type TypeVoice = 'mech' | 'type' | 'soft'

/** 三种音色：机械（脆亮）、老式（闷重）、轻点（极短） */
export const TYPE_VOICES: Array<{ id: TypeVoice; label: string; hint: string }> = [
  { id: 'mech', label: '机械', hint: '脆亮、短，像青轴：高频「嗒」带一点回弹' },
  { id: 'type', label: '老式', hint: '闷重、拖尾巴，像老式打字机落字' },
  { id: 'soft', label: '轻点', hint: '很轻很短，几乎听不出尾巴' },
]

/** 默认音量：听得见，但不至于吵到隔壁 */
export const DEFAULT_TYPE_VOLUME = 0.5

/**
 * 老版本存过连续音量（0.1.32 是 0.35），而 UI 只有三档。
 * 这里按语义吸附：0.7 以上算「响」（0.1.32 的最高档就是 0.7），0.25 以上算「轻」，其余算静音。
 * 不吸附的话会出现「界面上亮着『轻』、实际音量 0.35」，点一下才对齐，用户只觉音量乱跳。
 */
export function snapTypeVolume(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0
  if (v >= 0.7) return 1
  if (v >= 0.25) return 0.5
  return 0
}

/** 存进偏好里的字符串 → 0 / 0.5 / 1 三档之一；非法值退回默认 */
export function normalizeTypeVolume(raw: string | null | undefined): number {
  if (raw == null || raw === '') return DEFAULT_TYPE_VOLUME
  const v = Number(raw)
  if (!Number.isFinite(v) || v < 0) return DEFAULT_TYPE_VOLUME
  return snapTypeVolume(Math.min(1, v))
}

/** 存进偏好里的字符串 → 音色；不认识的退回机械 */
export function normalizeTypeVoice(raw: string | null | undefined): TypeVoice {
  return raw === 'type' || raw === 'soft' || raw === 'mech' ? raw : 'mech'
}

/**
 * 一次输入该响几声。
 *
 * 中文上屏一次可能带上来四五个字，粘贴更是几百字 —— 全响会变成一串鞭炮。
 * 上限 3 声：听感上是「敲了几下」，不至于把人吓一跳，也不会因为粘贴卡住主线程。
 */
export function clicksFor(added: number): number {
  if (!Number.isFinite(added) || added <= 0) return 0
  return Math.min(3, Math.floor(added))
}

type Ctx = AudioContext

let ctx: Ctx | null = null
let noise: AudioBuffer | null = null

function audio(): Ctx | null {
  if (typeof window === 'undefined') return null
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!C) return null
  if (!ctx) {
    try {
      ctx = new C()
    } catch {
      /* 有些环境（老 WebView / 被策略禁用）建不出来，静默降级：没声音，但不能崩 */
      return null
    }
  }
  return ctx
}

/**
 * 拿到一个「已经跑起来」的上下文。
 *
 * 这是 0.1.32 不响的根因：新建的 AudioContext 在 WebView2 里是 suspended，
 * resume() 是异步的；原来 void resume() 之后马上 start，声音排进一个停摆的时钟里，
 * 于是第一声永远丢，后面看运气。必须 await。
 */
async function running(): Promise<Ctx | null> {
  const c = audio()
  if (!c) return null
  if (c.state === 'suspended') {
    try {
      await c.resume()
    } catch {
      return null
    }
  }
  return c
}

function noiseBuffer(c: Ctx): AudioBuffer {
  if (noise) return noise
  const len = Math.floor(c.sampleRate * 0.08)
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    // 起手最响，之后指数衰减：这是「嗒」而不是「噗」
    const t = i / len
    d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 12)
  }
  noise = buf
  return buf
}

/** 一段滤波后的噪声：键盘声的「嗒」都是它 */
function noiseHit(
  c: Ctx,
  t0: number,
  type: BiquadFilterType,
  freq: number,
  q: number,
  peak: number,
  attack: number,
  dur: number,
): void {
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak), t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
  src.connect(f).connect(g).connect(c.destination)
  src.start(t0)
  src.stop(t0 + dur + 0.02)
}

/** 一个短促的低频「咚」：给键帽落到底的重量 */
function thump(
  c: Ctx,
  t0: number,
  wave: OscillatorType,
  from: number,
  to: number,
  peak: number,
  dur: number,
): void {
  const osc = c.createOscillator()
  osc.type = wave
  osc.frequency.setValueAtTime(from, t0)
  osc.frequency.exponentialRampToValueAtTime(to, t0 + dur * 0.7)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak), t0 + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
  osc.connect(g).connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

/** 把一声排进时间轴（上下文已经 running） */
function burst(c: Ctx, volume: number, voice: TypeVoice): void {
  const t0 = c.currentTime + 0.005
  const vol = Math.min(1, Math.max(0, volume))

  if (voice === 'soft') {
    /* 轻点：4kHz 以上一刀，18ms 就收，没有任何低频 —— 像手指关节轻磕桌面 */
    noiseHit(c, t0, 'highpass', 4000, 0.7, 0.55 * vol, 0.002, 0.018)
    return
  }

  if (voice === 'mech') {
    /* 机械：主击 3200Hz 很脆、38ms；30ms 后一记更薄的「回弹」；低频只留一点点 */
    noiseHit(c, t0, 'bandpass', 3200, 1.4, 1.0 * vol, 0.002, 0.038)
    noiseHit(c, t0 + 0.03, 'bandpass', 4200, 2.0, 0.3 * vol, 0.002, 0.018)
    thump(c, t0, 'triangle', 210, 150, 0.2 * vol, 0.035)
    return
  }

  /* 老式：820Hz 闷响、110ms 拖尾巴；起手一记极短的「咔」；低频方波轰一下，有明显重量 */
  noiseHit(c, t0, 'bandpass', 820, 1.5, 0.9 * vol, 0.003, 0.11)
  noiseHit(c, t0, 'highpass', 2600, 0.8, 0.22 * vol, 0.001, 0.008)
  thump(c, t0, 'square', 96, 52, 0.6 * vol, 0.13)
}

/** 敲一下。volume ≤ 0 直接不响（等于关掉，省得创建 AudioContext） */
export function playType(volume = DEFAULT_TYPE_VOLUME, voice: TypeVoice = 'mech'): void {
  if (volume <= 0) return
  void running().then((c) => {
    if (c) burst(c, volume, voice)
  })
}

/** 连响 n 声，间隔 40–70ms（真人连打不会等距） */
export function playClicks(n: number, volume = DEFAULT_TYPE_VOLUME, voice: TypeVoice = 'mech'): void {
  const k = clicksFor(n)
  for (let i = 0; i < k; i++) {
    if (i === 0) playType(volume, voice)
    else setTimeout(() => playType(volume, voice), 40 + i * 26)
  }
}

/**
 * 试听：点「音效 / 音色」按钮时立刻响一声。
 *
 * 固定抬到 0.7 —— 用当前音量试听会出问题：用户把音量调到「轻」，切换音色时
 * 三声都一样小，根本分不出脆和闷，于是又变成「感觉声音都一样」。
 */
export function previewType(volume = DEFAULT_TYPE_VOLUME, voice: TypeVoice = 'mech'): void {
  playType(volume > 0 ? Math.max(volume, 0.7) : 0, voice)
}

/** 只在测试/切身份时用：把挂在模块上的 AudioContext 放掉 */
export function releaseTypeAudio(): void {
  if (!ctx) return
  void ctx.close().catch(() => {})
  ctx = null
  noise = null
}
