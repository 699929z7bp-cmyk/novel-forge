import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_IMPORT_BYTES, readBackupFile } from '../src/lib/backup'

/** 只改 size，不真造一个大文件：守的是「读之前先看大小」这道门 */
function fileOfSize(size: number, body = '{}'): File {
  const f = new File([body], 'huge.json', { type: 'application/json' })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

test('超过上限的备份文件在读之前就被拒', async () => {
  await assert.rejects(() => readBackupFile(fileOfSize(MAX_IMPORT_BYTES + 1)), /上限/)
})

test('上限以内的文件照常进入解析（失败原因不该是体积）', async () => {
  await assert.rejects(() => readBackupFile(fileOfSize(1024, 'not json')), /不是合法 JSON/)
})
