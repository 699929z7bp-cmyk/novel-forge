/** 由 vite.config.ts 的 define 注入：本次构建的短标识（CI 是提交号，本地是 local-月日-时分） */
declare const __BUILD_ID__: string
/** 同上，完整 ISO 打包时间 */
declare const __BUILD_TIME__: string
/**
 * 单文件离线构建标记。正式构建恒为 false；vite.singlefile.config.ts 里为 true。
 * 为 true 时：跳过登录门禁、不记账待推队列、顶栏说「离线版」。
 */
declare const __SINGLE_FILE__: boolean