import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const pairs = [
  [`      console.warn('[p201] checks start key=', checksKey)\n`, ``],
  [`  }, [checksKey, checksCfg])\n  console.warn('[p201] render key=', checksKey, 'issues=', issues && issues.length)`, `  }, [checksKey, checksCfg])`],
  [`  }, [data, opsCfg])`, `  }, [data, opsCfg, issues])`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 40)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('wired issues into memo')
