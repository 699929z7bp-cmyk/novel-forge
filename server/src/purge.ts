/**
 * 清理「注销满 7 天」的账号。
 *
 * 注销不再是立刻删行（见 cloud.sql 的 nf_delete_account）：先打时间戳、清令牌，
 * 7 天内用户拿原密码登录还能撤销。真正删数据只能由这个脚本干，开放给前端等于
 * 给了一条「删库」接口。
 *
 * 跑法：
 *   node src/purge.ts          # 删一次就退出
 *   node src/purge.ts --watch  # 每天跑一次（常驻，适合 docker 里再开一个进程）
 * 也可以用系统 cron 每天调一次，不必常驻。
 */
import { callFn, initDb } from './db.ts'

const once = async (): Promise<void> => {
  const r = await callFn('select nf_purge_deleted() as r', [], {})
  const n = Number(r?.purged ?? 0)
  console.log(`[purge] ${new Date().toISOString()} 清理已注销账号 ${n} 个`)
}

await initDb()
await once()

if (process.argv.includes('--watch')) {
  const day = 24 * 60 * 60 * 1000
  setInterval(() => {
    void once().catch((e) => console.error('[purge] 失败：', e?.message ?? e))
  }, day)
}
