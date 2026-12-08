import fs from 'node:fs'
const P = 'tests/import-size.test.ts'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
src = src.replace(`function fileOfSize(size: number): File {
  const f = new File(['{}'], 'huge.json', { type: 'application/json' })`,
`function fileOfSize(size: number, body = '{}'): File {
  const f = new File([body], 'huge.json', { type: 'application/json' })`)
src = src.replace(`  await assert.rejects(() => readBackupFile(fileOfSize(1024)), /不是合法 JSON/)`,
`  await assert.rejects(() => readBackupFile(fileOfSize(1024, 'not json')), /不是合法 JSON/)`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('fixed test')
