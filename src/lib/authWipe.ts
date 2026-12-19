/**
 * 换账号清库前的保险丝。
 *
 * 界面承诺「清之前会自动下载一份备份」，那就必须做到：备份没成功就不许清库。
 * 这里把导出与清库做成可注入依赖，是为了让「导出失败 → 绝不清库」这条
 * 不可逆路径能被单测真正钉住，而不是只靠页面里的一句注释。
 */

export interface WipeDeps {
  exportBackup: (prefix: string) => Promise<string>
  clearLibrary: () => Promise<void>
}

export type WipeResult =
  | { ok: true; file: string }
  | { ok: false; reason: 'backup_failed' | 'clear_failed'; message: string }

const CHOOSE_KEEP = '可以重试，或选「先留着本机的书，直接进入」。'

/** 先备份，只有拿到文件名才清库；任一步失败都把本机数据原样留下。 */
export async function backupThenClear(deps: WipeDeps, prefix: string): Promise<WipeResult> {
  let file = ''
  try {
    file = await deps.exportBackup(prefix)
  } catch (e) {
    const why = e instanceof Error && e.message ? e.message : '未知错误'
    return {
      ok: false,
      reason: 'backup_failed',
      message: `备份没能生成（${why}），本机旧数据没有清。${CHOOSE_KEEP}`,
    }
  }
  if (!file) {
    return {
      ok: false,
      reason: 'backup_failed',
      message: `备份没有生成文件，本机旧数据没有清。${CHOOSE_KEEP}`,
    }
  }

  try {
    await deps.clearLibrary()
  } catch (e) {
    const why = e instanceof Error && e.message ? e.message : '未知错误'
    return {
      ok: false,
      reason: 'clear_failed',
      message: `备份已经生成（${file}），但本机缓存没能清干净（${why}）。数据没有丢，请重试或选「先留着本机的书，直接进入」。`,
    }
  }
  return { ok: true, file }
}
