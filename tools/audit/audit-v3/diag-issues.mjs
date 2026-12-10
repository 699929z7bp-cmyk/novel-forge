import { chromium } from 'playwright'
const EXE='C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const b=await chromium.launch({headless:true,executablePath:EXE})
const ctx=await b.newContext({viewport:{width:1440,height:900}})
const p=await ctx.newPage()
await p.addInitScript(()=>{localStorage.setItem('nf:sync-token','a');localStorage.setItem('nf:sync-user','a')})
await p.goto('http://localhost:4173/#/overview',{waitUntil:'domcontentloaded'})
await p.waitForTimeout(1500)
const r=await p.evaluate(()=>{const t=document.body.innerText;const m=t.match(/修订[^\n]*\n?[^\n]*/);return {len:t.length, rev:(t.match(/[^\n]*校验中…[^\n]*/)||['(无校验中字样)'])[0], has:(t.match(/[^\n]*\b干净\b[^\n]*/)||[''])[0]}})
console.log(JSON.stringify(r,null,2));await b.close()
