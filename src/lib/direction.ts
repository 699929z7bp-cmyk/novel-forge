import type { ChapterRow, CharacterRow, DirectionProfile, Project } from '../db/types'

export interface DirIssue {
  key: string
  level: 'red' | 'yellow'
  title: string
  detail: string
  to?: string
}

/** 一句话定位：像什么 + 哪里不一样 */
export function composeOneLine(dir: Pick<DirectionProfile, 'likeWhat' | 'different' | 'oneLine'>): string {
  if (dir.oneLine.trim()) return dir.oneLine.trim()
  const like = dir.likeWhat.trim()
  const diff = dir.different.trim()
  if (like && diff) return `像 ${like}，但 ${diff}`
  if (like) return `像 ${like}`
  if (diff) return diff
  return ''
}

function ratio(chapters: ChapterRow[], pick: (c: ChapterRow) => string, value: string): { hit: number; total: number } {
  const total = chapters.length
  const hit = chapters.filter((c) => pick(c) === value).length
  return { hit, total }
}

/**
 * 方向一致性：这一页的「机器部分」。
 * 只查两类事：方向自相矛盾，方向和已经写下的执行不一致。
 */
export function directionIssues(
  dir: DirectionProfile | undefined,
  project: Project,
  chapters: ChapterRow[],
  characters: CharacterRow[],
): DirIssue[] {
  if (!dir) return []
  const out: DirIssue[] = []

  // 1. 验证结论说「不做」，方向却已经定死了
  if (project.verdict === 'not' && (dir.pov || dir.structure || dir.mainPleasure)) {
    out.push({
      key: 'verdict-not',
      level: 'red',
      title: '验证结论是「不做」，但创作方向已经定了',
      detail: '两个判断打架。要么回 ② 改结论并写清为什么改，要么这里先停手——不要靠已经开始写了来说服自己。',
      to: '/verify',
    })
  }

  // 2. 主线爽点 vs 细纲里实际写的爽点
  if (dir.mainPleasure && chapters.length >= 5) {
    const { hit, total } = ratio(chapters, (c) => c.pleasureType, dir.mainPleasure)
    const share = hit / total
    if (share < 0.25) {
      out.push({
        key: 'pleasure-drift',
        level: 'yellow',
        title: `主线爽点是「${dir.mainPleasure}」，但细纲里只有 ${hit}/${total} 章是它（${Math.round(share * 100)}%）`,
        detail:
          hit === 0
            ? '一章都没有。方向写在纸上，执行已经跑到别的路上——读者感受到的是细纲，不是方向。'
            : '方向和执行不是一回事。要么改方向承认这本主要靠别的爽点，要么改细纲把主线爽点补回来。',
        to: '/chapters',
      })
    }
  }

  // 3. 钩子偏好 vs 细纲里实际的钩子
  if (dir.mainHook && chapters.length >= 5) {
    const { hit, total } = ratio(chapters, (c) => c.hookType, dir.mainHook)
    const share = hit / total
    if (share < 0.3) {
      out.push({
        key: 'hook-drift',
        level: 'yellow',
        title: `钩子偏好是「${dir.mainHook}」，细纲里只有 ${hit}/${total} 章（${Math.round(share * 100)}%）`,
        detail: '每章都换钩子类型不算错，但偏好说明你最擅长哪种。低于 30% 通常意味着你在硬写不擅长的。',
        to: '/chapters',
      })
    }
  }

  // 4. 群像多线需要够多的人物
  if (dir.structure === '群像多线') {
    const functional = characters.filter((c) => c.role && c.role !== '').length
    if (functional < 3) {
      out.push({
        key: 'cast-thin',
        level: 'yellow',
        title: `结构选了「群像多线」，但只有 ${functional} 个有功能位的人物`,
        detail: '群像至少 3 条能独立推进的线。人物不够就去 ④ 设定补，否则写到 30 章会只剩主角一个人在说话。',
        to: '/setting',
      })
    }
  }

  // 5. 写作纪律不满 3 条
  const rules = dir.discipline.filter((x) => x.trim())
  if (rules.length < 3) {
    out.push({
      key: 'discipline-short',
      level: 'yellow',
      title: `写作纪律只有 ${rules.length} 条`,
      detail: '纪律写的是「我不写什么」，不是「我要写好什么」。三条起，比如：不写超过 300 字的说明文、不让主角连续两章被动。',
    })
  }

  // 6. 免费站单章字数偏离频道约束
  if (project.channel === '男频免费' && project.chapterWords > 2500) {
    out.push({
      key: 'channel-words',
      level: 'yellow',
      title: `频道是「男频免费」，单章却定在 ${project.chapterWords} 字`,
      detail: '免费站靠推荐流，单章 2000 字左右更容易被读完。超过 2500 会拉低完读率。',
      to: '/setup',
    })
  }

  // 7. 视角撑不起结构
  if (dir.pov === '第一人称' && (dir.structure === '群像多线' || dir.structure === '双视角交替')) {
    out.push({
      key: 'pov-struct-clash',
      level: 'red',
      title: `第一人称配「${dir.structure}」：视角不够用`,
      detail:
        '第一人称只能写「我」看见、听见、猜到的事。另一条线的戏要么靠转述，要么硬切出去——一硬切，读者立刻出戏。要么换成第三人称限知，要么把结构压回单线。',
    })
  }

  // 8. 爽点密度和文风/基调互相拖
  if (dir.tone === '爽感优先' && dir.style === '细节铺陈') {
    out.push({
      key: 'tone-style-drag',
      level: 'yellow',
      title: '「爽感优先」配「细节铺陈」：一个催快，一个要慢',
      detail: '爽点靠密度，铺陈靠留白，两样一起用通常是两头不落地。要么文风改成白描快节奏，要么承认这本其实是细节流、爽点做辅助。',
    })
  }
  if (dir.tone === '悬疑压迫' && dir.mainPleasure === '打脸') {
    out.push({
      key: 'tone-pleasure-leak',
      level: 'yellow',
      title: '「悬疑压迫」配「打脸」：爽得太早会泄底',
      detail: '悬疑靠信息差撑住读者的不安，打脸需要明牌的对手和见证者。不是不能写，但每次打脸都在交底——数一下你有多少底可以交。',
    })
  }
  if (dir.tone === '克制写实' && (dir.mainPleasure === '升级' || dir.mainPleasure === '打脸')) {
    out.push({
      key: 'tone-pleasure-weak',
      level: 'yellow',
      title: `「克制写实」配「${dir.mainPleasure}」：爽点会被写没`,
      detail: '克制写实要压夸张、压巧合，而升级和打脸都靠「明显的反差」。两条一起走，最后往往是爽点不够、写实也不够。',
    })
  }
  if (dir.style === '文青叙述' && dir.tone === '爽感优先') {
    out.push({
      key: 'style-tone-clash',
      level: 'yellow',
      title: '「文青叙述」配「爽感优先」：语言会拖慢爽点',
      detail: '文青的卖点是语言本身，爽文的卖点是节奏。想两头占，通常是语言变啰嗦、爽点变温吞。选一个当主卖点。',
    })
  }
  return out
}

/** 方向完成度：6 个维度 + 定位公式 + 3 条纪律 */
export function directionProgress(dir: DirectionProfile | undefined): { done: number; total: number } {
  const total = 10
  if (!dir) return { done: 0, total }
  const checks = [
    dir.pov,
    dir.structure,
    dir.tone,
    dir.style,
    dir.mainPleasure,
    dir.mainHook,
    composeOneLine(dir),
    ...dir.discipline.filter((x) => x.trim()),
  ]
  return { done: checks.filter(Boolean).length, total }
}
