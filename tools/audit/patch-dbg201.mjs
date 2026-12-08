import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `    const id = window.setTimeout(() => {
      setIssues(`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(a, `    const id = window.setTimeout(() => {
      console.warn('[p201] checks start key=', checksKey)
      setIssues(`)
src = src.replace(`    return () => window.clearTimeout(id)
  }, [checksKey, checksCfg])`, `    return () => window.clearTimeout(id)
  }, [checksKey, checksCfg])
  console.warn('[p201] render key=', checksKey, 'issues=', issues && issues.length)`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('instrumented')
