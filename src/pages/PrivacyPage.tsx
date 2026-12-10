import { PageHeader, Section } from '../components/ui'

/**
 * 隐私政策（#/privacy）。口径必须与代码真实行为一致：
 * 本机 IndexedDB + 腾讯云 PostgreSQL；AI 密钥与配置只在本机，不上云。
 */
export function PrivacyPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="隐私政策" desc="我们收集什么、存在哪里、会不会上云，以及你如何删除自己的数据。最近更新：2026-12-10。" />

      <Section title="一、我们收集的信息">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 账号信息：用户名，以及密码在本机派生成的哈希值；明文密码从不离开这台设备。</li>
          <li>· 书稿内容：项目信息、章节正文、细纲、人物、伏笔、年表、素材等你写入的创作内容。</li>
          <li>· 设备标识：用于同步时对同一笔改动去重，不用于追踪个人身份。</li>
          <li>· AI 配置：仅当你自行填写第三方 AI 接口地址与密钥时保存，只存在本机浏览器，不上云、不写进备份文件。</li>
        </ul>
      </Section>

      <Section title="二、数据存在哪里">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 本机：书稿默认保存在当前浏览器的 IndexedDB 本地数据库，离线也能打开和续写。</li>
          <li>· 云端：登录账号并开启同步后，书稿会经加密通道上传到腾讯云开发的 PostgreSQL 数据库（上海地域），用于跨设备续写与多人协作。</li>
          <li>· 我们不会把你的书稿、账号信息出售或共享给广告或第三方数据机构。</li>
        </ul>
      </Section>

      <Section title="三、本地存储与追踪">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 浏览器本地存储仅用于记住登录令牌、设备标识、外观偏好与备份提醒状态，不做跨站行为追踪。</li>
          <li>· 应用不接入第三方广告、统计或指纹识别脚本。</li>
        </ul>
      </Section>

      <Section title="四、数据备份与删除">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 你可以随时在「设置 · 数据」导出整库 JSON 备份；导出文件只保存在你选择的下载位置。</li>
          <li>· 删除单章、单本书时，本地会留下墓碑与近期快照，便于找回；回收站按本机策略定期清理。</li>
          <li>· 注销账号会删除云端该账号及其名下全部书库（项目、成员、正文、设定、墓碑、令牌一并级联清除），此操作不可恢复；本机缓存可在注销后由你在设备上清除。</li>
        </ul>
      </Section>

      <Section title="五、AI 相关说明">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 默认不接入任何外部 AI 服务；AI 润色、降重等能力仅在你主动配置第三方接口后使用。</li>
          <li>· 发送给第三方接口的内容以你当次选中的片段为限；第三方如何处理这些内容，以该接口自身的条款为准。</li>
        </ul>
      </Section>

      <Section title="六、联系我们">
        <p className="text-[12px] leading-relaxed text-ink-soft">
          如对本政策或个人数据处理有疑问，可通过应用内「设置 · 关于」页面提供的版本信息联系开发者。政策更新时会在本页注明最近更新日期。
        </p>
      </Section>
    </div>
  )
}