import fs from 'node:fs'
const now = Date.now()
const projects = [{ id: 1, title: '两千章迁移压测书', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级','群像','权谋'], pitch: '少年握着一口破钟翻盘', channel: '男频', targetWords: 6000000, chapterWords: 3000, dailyWords: 6000, stockWords: 0, startDate: '2026-12-01', createdAt: now, updatedAt: now }]
const chapters = Array.from({ length: 2000 }, (_, i) => ({
  id: i + 1, projectId: 1, index: i + 1, title: `第${i + 1}章`, goal: `目标${i + 1}`, conflict: '冲突', hookType: '悬念', pleasureType: '打脸',
  characterIds: [], wordTarget: 3000, content: '他在钟声里抬头，看见满城灯火。'.repeat(120), status: i % 3 === 0 ? 'done' : 'draft', createdAt: now, updatedAt: now,
}))
const payload = { app: 'novel-forge', version: 1, exportedAt: new Date().toISOString(), data: { projects, chapters } }
fs.writeFileSync(process.env.TEMP + '\\nf-gen-2000.json', JSON.stringify(payload))
console.log('生成', chapters.length, '章，', Math.round(fs.statSync(process.env.TEMP + '\\nf-gen-2000.json').size / 1024), 'KB')
