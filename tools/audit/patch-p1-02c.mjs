import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const rep = (a, b) => { if (!src.includes(a)) throw new Error('MISS ' + a.slice(0, 80)); src = src.replace(a, b) }
rep(`import { Fragment, useEffect, useMemo, useRef, useState } from 'react'`, `import { useEffect, useMemo, useRef, useState } from 'react'`)
rep(`          activeId={active.id}`, `          activeId={active.id!}`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('ok')
