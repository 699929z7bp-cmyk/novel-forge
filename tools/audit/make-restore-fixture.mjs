import fs from 'node:fs'
const src = 'C:/Users/Administrator/Documents/novel-forge-backups/novel-forge-backup-202612050742.json'
const payload = JSON.parse(fs.readFileSync(src, 'utf8'))
const seedText = '他把碗放下，抬眼看见檐角的雨线，一根一根垂下来，像是有人在数着时辰。'
const chapters = []
for (let i = 1; i <= 2000; i++) {
  const t = payload.data.chapters[(i - 1) % payload.data.chapters.length]
  let content = (t.content || '').trim() || seedText
  while (content.length < 2200) content += '\n' + seedText
  chapters.push({ ...t, id: 110000 + i, index: i, projectId: payload.data.projects[0].id, content })
}
payload.data.chapters = chapters
payload.data.snapshots = []
const out = 'C:/Users/Administrator/AppData/Local/Temp/nf-shots/restore2000.json'
fs.writeFileSync(out, JSON.stringify(payload))
console.log(JSON.stringify({ out, chapters: chapters.length, mb: +(fs.statSync(out).size / 1024 / 1024).toFixed(2), per: chapters[0].content.length }))
