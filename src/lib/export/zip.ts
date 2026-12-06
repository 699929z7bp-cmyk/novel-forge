/**
 * 最小 ZIP 写入器（store，不压缩）：DOCX 与 EPUB 共用。
 * 不引第三方库的原因：只为两个导出格式装一个 zip 依赖，包体会多出几十 KB，
 * 而这两个格式只需要「本地文件头 + 中央目录 + EOCD」这三样。
 */

export interface ZipEntry {
  name: string
  data: Uint8Array
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(u8: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)

/** 通用标志位 bit 11：文件名按 UTF-8 解释。不置这一位，中文卷名在 Windows 解压时会变乱码 */
const FLAG_UTF8 = 0x0800

function u16(v: number): Uint8Array {
  const b = new Uint8Array(2)
  b[0] = v & 255
  b[1] = (v >>> 8) & 255
  return b
}

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4)
  b[0] = v & 255
  b[1] = (v >>> 8) & 255
  b[2] = (v >>> 16) & 255
  b[3] = (v >>> 24) & 255
  return b
}

export function zipStore(files: ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = utf8(f.name)
    const crc = crc32(f.data)
    chunks.push(
      u32(0x04034b50),
      u16(20),
      u16(FLAG_UTF8),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(f.data.length),
      u32(f.data.length),
      u16(name.length),
      u16(0),
      name,
      f.data,
    )
    central.push(
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(FLAG_UTF8),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(f.data.length),
      u32(f.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    )
    offset += 30 + name.length + f.data.length
  }
  const cdLen = central.reduce((s, b) => s + b.length, 0)
  const eocd = [u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdLen), u32(offset), u16(0)]
  const all = chunks.concat(central, eocd)
  const total = all.reduce((s, b) => s + b.length, 0)
  const out = new Uint8Array(total)
  let p = 0
  for (const b of all) {
    out.set(b, p)
    p += b.length
  }
  return out
}
