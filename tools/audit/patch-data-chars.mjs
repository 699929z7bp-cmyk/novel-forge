import fs from 'node:fs'
const P = 'tools/audit/data.mjs'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const pairs = [
  [`export async function seed(page, { books = 1, chapters = 2000 } = {}) {
  return page.evaluate(async ({ BOOKS, CHAPS }) => {`, `export async function seed(page, { books = 1, chapters = 2000, chars = 30, rels = 60 } = {}) {
  return page.evaluate(async ({ BOOKS, CHAPS, CHARS, RELS }) => {`],
  [`      for (let c = 0; c < 30; c++) {`, `      for (let c = 0; c < CHARS; c++) {`],
  [`      for (let r = 0; r < 60; r++) {`, `      for (let r = 0; r < RELS; r++) {`],
  [`          fromId: cids[r % 30],
          toId: cids[(r * 7 + 3) % 30],`, `          fromId: cids[r % CHARS],
          toId: cids[(r * 7 + 3) % CHARS],`],
  [`          characterIds: [cids[c % 30], cids[(c + 7) % 30]],`, `          characterIds: [cids[c % CHARS], cids[(c + 7) % CHARS]],`],
  [`  }, { BOOKS: books, CHAPS: chapters })`, `  }, { BOOKS: books, CHAPS: chapters, CHARS: chars, RELS: rels })`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 40)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('data.mjs 支持 chars/rels')
