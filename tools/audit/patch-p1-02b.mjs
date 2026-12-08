import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')

const startMark = `        <div
          ref={listRef}
          tabIndex={0}`
const endMark = `        <div className="space-y-1 border-t border-line p-2">`
const a = src.indexOf(startMark)
const b = src.indexOf(endMark)
if (a < 0) throw new Error('start not found')
if (b < 0) throw new Error('end not found')
if (b < a) throw new Error('order')

const replaced = `        <ChapterList
          groups={groups}
          hasVols={hasVols}
          activeId={active.id}
          wordsById={wordsById}
          onPick={(id) => setActiveId(id)}
          onKeyDown={onListKey}
        />
`
src = src.slice(0, a) + replaced + src.slice(b)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('stage2 ok, removed', b - a, 'chars')
