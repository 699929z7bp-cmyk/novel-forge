/** Deterministic data matrix writer. Runs inside the page. */
export async function seed(page, { books = 1, chapters = 2000, chars = 30, rels = 60 } = {}) {
  return page.evaluate(async ({ BOOKS, CHAPS, CHARS, RELS }) => {
    let seedv = 20261207
    const rnd = () => ((seedv = (seedv * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const pick = (a) => a[Math.floor(rnd() * a.length)]
    const now = Date.now()
    const SUR = ['陈', '林', '赵', '孙', '周', '吴', '郑', '王', '冯', '沈']
    const GIV = ['默', '砚', '青', '岚', '川', '舟', '野', '渡', '尘', '霜']
    const SENT = [
      '他没有回头，只把手里的灯又往前举了半寸，光在石阶上铺开一条窄路。',
      '风从檐下穿过去，带着雨后泥土和铁锈混在一起的味道。',
      '这句话说出口的时候，屋子里所有人都安静了下来。',
      '她数着自己心跳，一下、两下，到第七下的时候门终于开了。',
      '远处传来钟声，像是有人在很深的地方敲一面旧鼓。',
      '他把那张纸折了两折，塞进内襟，动作慢得近乎刻意。',
      '河面上浮着一层薄雾，渡船靠岸时只发出极轻的一声闷响。',
      '这三年里他学会的唯一一件事，是先把话听完再决定要不要生气。',
      '灯芯爆了一下，火光晃了晃，照出墙上那道陈年的裂缝。',
      '他们都知道今晚不会太平，但谁也没有先开口。',
    ]
    const para = (n) => {
      let s = ''
      while (s.length < n) s += pick(SENT)
      return s.slice(0, n)
    }
    const content = (chars) => {
      const out = []
      let left = chars
      while (left > 0) {
        const p = Math.min(left, 120)
        out.push(para(p))
        left -= p
      }
      return out.join('\n\n')
    }
    const han = (n) => {
      const d = '零一二三四五六七八九'
      if (n < 11) return n === 10 ? '十' : d[n]
      if (n < 20) return '十' + d[n % 10]
      if (n < 100) return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '')
      return String(n)
    }

    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const rows = {}
    const put = (s, r) => (rows[s] ??= []).push(r)
    const pids = []

    for (let b = 0; b < BOOKS; b++) {
      const pid = 100 + b
      pids.push(pid)
      put('projects', {
        id: pid,
        title: b === 0 ? '沈砚渡川录' : '并行之书' + (b + 1),
        genreGroup: '玄幻',
        subGenres: ['东方玄幻', '权谋'],
        tags: ['升级流', '群像', '复仇', '宗门'],
        topicLine: '一个被逐出宗门的记账人，用账本翻掉整座山门。',
        pitch: '沈砚是个只会记账的杂役，被逐出山门后靠着三十七本旧账，把当年吃空饷的长老一个个送上审判台。',
        channel: '男频',
        targetWords: 4000000,
        chapterWords: 2000,
        dailyWords: 6000,
        stockWords: 20000,
        startDate: '2026-01-01',
        verdict: 'doing',
        restDays: 1,
        createdAt: now - 86400000 * 30,
        updatedAt: now - b * 1000,
      })
      const cids = []
      for (let c = 0; c < CHARS; c++) {
        const cid = pid * 1000 + c
        cids.push(cid)
        put('characters', {
          id: cid,
          projectId: pid,
          name: SUR[c % 10] + GIV[Math.floor(c / 3) % 10] + (c > 9 ? han(c) : ''),
          aliases: c % 5 === 0 ? [SUR[c % 10] + '先生', '老' + SUR[c % 10]] : [],
          role: pick(['主角', '对手', '导师', '配角', '反派']),
          want: '活下去并拿回名字',
          obstacle: '旧账被人烧了一半',
          relationCurve: '由互利到互疑',
          firstChapter: 1 + (c % 20),
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let r = 0; r < RELS; r++) {
        put('relations', {
          id: pid * 1000 + 500 + r,
          projectId: pid,
          fromId: cids[r % CHARS],
          toId: cids[(r * 7 + 3) % CHARS],
          type: pick(['师徒', '宿敌', '同门', '血亲', '债主']),
          sinceChapter: 1 + (r % 50),
          note: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let f = 0; f < 50; f++) {
        put('foreshadows', {
          id: pid * 1000 + 800 + f,
          projectId: pid,
          plantChapter: 1 + f,
          content: '第' + (1 + f) + '章埋下的半张账页',
          planChapter: 20 + f * 9,
          resolved: f % 4 === 0,
          note: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let t = 0; t < 80; t++) {
        put('terms', {
          id: pid * 1000 + 200 + t,
          projectId: pid,
          name: '术语' + han(t + 1),
          type: pick(['功法', '器物', '地名', '组织']),
          definition: '解释' + (t + 1),
          firstChapter: 1 + t,
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let w = 0; w < 8; w++) {
        put('worldDims', {
          id: pid * 1000 + 300 + w,
          projectId: pid,
          dimension: '维度' + (w + 1),
          content: '设定内容' + (w + 1),
          revealVolume: w % 3 === 0 ? w + 1 : null,
          order: w,
          createdAt: now,
          updatedAt: now,
        })
      }
      put('goldenFingers', {
        id: pid * 1000 + 350,
        projectId: pid,
        name: '旧账本',
        ability: '记录即生效',
        boundary: '只能记账上发生过的事',
        cost: '每记一笔消耗一日寿',
        growthPath: '账页从三页到三百页',
        failCondition: '写了假账',
        counter: '被更高阶账房核对',
        revealVolume: 1,
        createdAt: now,
        updatedAt: now,
      })
      put('powerSystems', {
        projectId: pid,
        tiers: [
          { name: '记名', mark: '一', condition: '入门' },
          { name: '过账', mark: '二', condition: '满百笔' },
          { name: '清册', mark: '三', condition: '清一本' },
        ],
        advance: '按账册进度',
        jumpRule: '无',
        ceiling: '账房先生',
        relation: '与宗门俸禄挂钩',
        updatedAt: now,
      })
      put('readers', {
        projectId: pid,
        malePct: 72,
        ageRange: '18-28',
        scene: '通勤地铁',
        payHabit: '前 20 章不付费',
        pitfalls: ['开局太慢', '主角太软'],
        note: '',
        updatedAt: now,
      })
      put('direction', {
        projectId: pid,
        pov: '第三人称限知',
        structure: '单线推进',
        tone: '冷硬克制',
        style: '短句',
        mainPleasure: '打脸',
        mainHook: '反转',
        likeWhat: '像账房版武侠',
        different: '用记账做金手指',
        oneLine: '',
        discipline: ['每章必有钩子', '不写无意义战斗'],
        note: '',
        updatedAt: now,
      })
      for (let k = 0; k < 6; k++) {
        put('constraints', {
          id: pid * 1000 + 400 + k,
          projectId: pid,
          label: '禁令' + (k + 1),
          abilityKeyword: '账本|金手指',
          forbidKeyword: '焚|烧毁',
          note: '',
          enabled: true,
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let k = 0; k < 10; k++) {
        put('numericFacts', {
          id: pid * 1000 + 600 + k,
          projectId: pid,
          name: '第' + han(k + 1) + '笔账',
          value: 100 * (k + 1),
          unit: '两',
          note: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      const volCount = CHAPS === 10 ? 1 : CHAPS === 300 ? 3 : CHAPS === 1000 ? 3 : 5
      const perVol = Math.ceil(CHAPS / volCount)
      for (let v = 0; v < volCount; v++) {
        put('volumes', {
          id: pid * 1000 + 900 + v,
          projectId: pid,
          index: v + 1,
          title: '第' + han(v + 1) + '卷',
          goal: '拿下' + (v + 1) + '号山门',
          conflict: '旧账与新知冲突',
          climax: '当众对账',
          hook: '账页被撕',
          fromChapter: v * perVol + 1,
          toChapter: Math.min(CHAPS, (v + 1) * perVol),
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let c = 1; c <= CHAPS; c++) {
        put('chapters', {
          id: pid * 10000 + c,
          projectId: pid,
          index: c,
          title: '第' + c + '章 ' + pick(['夜雨', '旧账', '对质', '过河', '灯下', '空屋']),
          goal: '推进' + c,
          conflict: '与' + (c % 30) + '号人物冲突',
          hookType: c % 5 === 0 ? '' : pick(['反转', '危机', '新信息']),
          pleasureType: c % 3 === 0 ? '' : pick(['打脸', '升级', '获得']),
          characterIds: [cids[c % CHARS], cids[(c + 7) % CHARS]],
          wordTarget: 2000,
          content: content(c === 1 ? 10000 : 2000),
          status: c <= Math.floor(CHAPS * 0.6) ? 'done' : 'draft',
          writtenAt: now - (CHAPS - c) * 3600000,
          storyDay: c,
          createdAt: now,
          updatedAt: now - (CHAPS - c) * 1000,
        })
      }
      for (let d = 0; d < 180; d++) {
        put('opsDaily', {
          id: pid * 1000 + 100 + d,
          projectId: pid,
          date: new Date(now - d * 86400000).toISOString().slice(0, 10),
          words: 4000 + Math.floor(rnd() * 4000),
          reads: 1000 + Math.floor(rnd() * 2000),
          favorites: Math.floor(rnd() * 300),
          income: Math.floor(rnd() * 500),
          note: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let c = 1; c <= Math.min(CHAPS, 2000); c++) {
        put('retention', {
          id: pid * 10000 + c,
          projectId: pid,
          chapterNo: c,
          reads: 5000 - c * 2 + Math.floor(rnd() * 300),
          note: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      for (let t = 0; t < 12; t++) {
        put('timeline', {
          id: pid * 1000 + 700 + t,
          projectId: pid,
          order: t,
          name: '事件' + (t + 1),
          when: '二十年前',
          detail: '旧事',
          effect: '余波',
          chapter: t * 10 || null,
          createdAt: now,
          updatedAt: now,
        })
      }
    }

    const names = Object.keys(rows)
    const counts = {}
    for (const n of names) counts[n] = rows[n].length
    const t0 = performance.now()
    await new Promise((res, rej) => {
      const tx = db.transaction(names, 'readwrite')
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
      for (const n of names) {
        const st = tx.objectStore(n)
        for (const r of rows[n]) st.put(r)
        counts[n] = rows[n].length
      }
    })
    const writeMs = Math.round(performance.now() - t0)
    db.close()
    return { counts, writeMs, projectIds: pids, contentMB: +(JSON.stringify(rows.chapters).length / 1048576).toFixed(1) }
  }, { BOOKS: books, CHAPS: chapters, CHARS: chars, RELS: rels })
}

export async function setCurrent(page, pid) {
  await page.evaluate((id) => {
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: id }, version: 0 }))
  }, pid)
}
