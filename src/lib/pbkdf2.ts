/**
 * 纯 JS 的 PBKDF2-HMAC-SHA256（单块，32 字节输出）。
 *
 * 为什么要有这个：WebCrypto（crypto.subtle）只在 https / localhost 这类安全上下文里存在。
 * 桌面安装包从自定义协议里打开页面时，浏览器可能不给 crypto.subtle —— 而登录是进软件的
 * 唯一入口，一旦算不出哈希，桌面版就彻底进不去。所以这里留一条纯 JS 的路。
 *
 * 输出与 crypto.subtle 的 PBKDF2 逐字节一致（已用 node:crypto 对照验证），
 * 所以同一个账号在网页版和桌面版算出来的哈希相同，云端认的是同一串。
 * 代价：15 万轮约 0.5 秒，只发生在点「登录 / 注册」那一下。
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function sha256(msg: Uint8Array): Uint8Array {
  const len = msg.length
  const total = (((len + 8) >> 6) << 6) + 64
  const buf = new Uint8Array(total)
  buf.set(msg)
  buf[len] = 0x80
  const bitsLo = (len * 8) >>> 0
  const bitsHi = Math.floor((len * 8) / 4294967296)
  buf[total - 8] = (bitsHi >>> 24) & 0xff
  buf[total - 7] = (bitsHi >>> 16) & 0xff
  buf[total - 6] = (bitsHi >>> 8) & 0xff
  buf[total - 5] = bitsHi & 0xff
  buf[total - 4] = (bitsLo >>> 24) & 0xff
  buf[total - 3] = (bitsLo >>> 16) & 0xff
  buf[total - 2] = (bitsLo >>> 8) & 0xff
  buf[total - 1] = bitsLo & 0xff

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)
  const ror = (x: number, n: number) => (x >>> n) | (x << (32 - n))

  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const p = off + i * 4
      w[i] = (buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = H[0]
    let b = H[1]
    let c = H[2]
    let d = H[3]
    let e = H[4]
    let f = H[5]
    let g = H[6]
    let h = H[7]
    for (let i = 0; i < 64; i += 1) {
      const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0
    H[1] = (H[1] + b) >>> 0
    H[2] = (H[2] + c) >>> 0
    H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0
    H[5] = (H[5] + f) >>> 0
    H[6] = (H[6] + g) >>> 0
    H[7] = (H[7] + h) >>> 0
  }

  const out = new Uint8Array(32)
  for (let i = 0; i < 8; i += 1) {
    out[i * 4] = (H[i] >>> 24) & 0xff
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff
    out[i * 4 + 3] = H[i] & 0xff
  }
  return out
}

const BS = 64

function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const k = key.length > BS ? sha256(key) : key
  const inner = new Uint8Array(BS + data.length)
  const outer = new Uint8Array(BS + 32)
  for (let i = 0; i < BS; i += 1) {
    const v = i < k.length ? k[i] : 0
    inner[i] = v ^ 0x36
    outer[i] = v ^ 0x5c
  }
  inner.set(data, BS)
  outer.set(sha256(inner), BS)
  return sha256(outer)
}

/** PBKDF2-HMAC-SHA256，输出 32 字节（正好一个块，省掉多块循环） */
export function pbkdf2Sha256(password: Uint8Array, salt: Uint8Array, iterations: number): Uint8Array {
  const s1 = new Uint8Array(salt.length + 4)
  s1.set(salt)
  s1[salt.length + 3] = 1 // 块序号 U1 的低字节：PRF(P, S || INT(1))
  const u = hmacSha256(password, s1)
  const out = u.slice()
  let cur = u
  for (let i = 1; i < iterations; i += 1) {
    cur = hmacSha256(password, cur)
    for (let j = 0; j < 32; j += 1) out[j] ^= cur[j]
  }
  return out
}

/** 字节 → base64，避开 btoa 的 ASCII 限制 */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}
