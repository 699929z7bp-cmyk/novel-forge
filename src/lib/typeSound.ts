/**
 * 打字机音效。
 *
 * 为什么自己合成、不用素材文件：桌面版是本地安装的（Tauri），一个 mp3 就得进打包、
 * 还得管路径与解码；而机械键盘声本来就是「一段噪声 + 两个短衰减」，WebAudio 几行就够，
 * 零资源、零网络、离线可用，体积为零。音量也就能做成连续的。
 *
 * 为什么不做「逐字打印动画」：中文靠输入法上屏，一个字往往一次上来一串；
 * 在 textarea 上做延迟显示会跟 IME 抢光标，是写作工具里最典型的「听着酷、用着崩」。
 * 真正的打字机体感 = 光标固定在视口 1/3（见 hasTypewriterScroll）+ 敲键有声，都在这里。
 */

/** 默认音量：能听见，但不至于吵到隔壁 */
export const DEFAULT_TYPE_VOLUME = 0.35

/** 存进偏好里的字符串 → 0..1 音量；非法值退回默认 */
export function normalizeTypeVolume(raw: string | null | undefined): number {
  if (raw == null || raw === '') return DEFAULT_TYPE_VOLUME
  const v = Number(raw)
  if (!Number.isFinite(v) || v < 0) return DEFAULT_TYPE_VOLUME
  return Math.min(1, v)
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
      return null
    }
  }
  /* 自动播放策略：首次一定是在按键里调用的，resume 会成功；
     之后被系统挂起（切后台）也能自己醒过来。 */
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
}

function noiseBuffer(c: Ctx): AudioBuffer {
  if (noise) return noise
  const len = Math.floor(c.sampleRate * 0.05)
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    // 前 3ms 最响，之后指数衰减：这是「嗒」而不是「噗」
    const t = i / len
    d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 26)
  }
  noise = buf
  return buf
}

/** 敲一下。volume ≤ 0 直接不响（等于关掉，省得创建 AudioContext） */
export function playType(volume = DEFAULT_TYPE_VOLUME): void {
  if (volume <= 0) return
  const c = audio()
  if (!c) return
  const t0 = c.currentTime
  const vol = Math.min(1, volume)

  /* ① 高频「嗒」：带通噪声，20ms 内收干 */
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const bp = c.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 2400
  bp.Q.value = 0.9
  const g1 = c.createGain()
  g1.gain.setValueAtTime(0.5 * vol, t0)
  g1.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.028)
  src.connect(bp).connect(g1).connect(c.destination)
  src.start(t0)
  src.stop(t0 + 0.05)

  /* ② 低频「咚」：给一点厚度，光有噪声听着像点击声不像键帽 */
  const osc = c.createOscillator()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(190, t0)
  osc.frequency.exponentialRampToValueAtTime(120, t0 + 0.035)
  const g2 = c.createGain()
  g2.gain.setValueAtTime(0.16 * vol, t0)
  g2.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.045)
  osc.connect(g2).connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + 0.05)
}

/** 连响 n 声，间隔 40–70ms（真人连打不会等距） */
export function playClicks(n: number, volume = DEFAULT_TYPE_VOLUME): void {
  const k = clicksFor(n)
  for (let i = 0; i < k; i++) {
    if (i === 0) playType(volume)
    else setTimeout(() => playType(volume), 40 + i * 26)
  }
}

/** 只在测试/切身份时用：把挂在模块上的 AudioContext 放掉 */
export function releaseTypeAudio(): void {
  if (!ctx) return
  void ctx.close().catch(() => {})
  ctx = null
  noise = null
}
