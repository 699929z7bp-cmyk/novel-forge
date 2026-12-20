import { Section } from '../components/ui'
import { LegalPage } from '../components/LegalPage'

/**
 * 隐私政策（#/privacy）。口径必须与代码真实行为一致：
 * 本机 IndexedDB + 腾讯云 PostgreSQL；AI 密钥与配置只在本机，不上云。
 * 条款编号 1.1/1.2 稳定，供用户协议与本页互相引用。
 */
export function PrivacyPage() {
  return (
    <LegalPage
      title="隐私政策"
      desc="我们收集什么、存在哪里、会不会上云，以及你如何删除自己的数据。"
      updated="2026-12-10"
      toc={[
        { id: 'privacy-1', label: '1  我们收集的信息' },
        { id: 'privacy-2', label: '2  数据存在哪里' },
        { id: 'privacy-3', label: '3  本地存储与追踪' },
        { id: 'privacy-4', label: '4  数据备份与删除' },
        { id: 'privacy-5', label: '5  AI 相关说明' },
        { id: 'privacy-6', label: '6  联系我们' },
      ]}
      crossLinks={[{ label: '用户协议', to: '/terms' }]}
    >
      <Section id="privacy-1" index="1" title="我们收集的信息">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>1.1　账号信息：用户名，以及密码在本机派生成的哈希值；明文密码从不离开这台设备。</li>
          <li>1.2　书稿内容：项目信息、章节正文、细纲、人物、伏笔、年表、素材等你写入的创作内容。</li>
          <li>1.3　设备标识：用于同步时对同一笔改动去重，不用于追踪个人身份。</li>
          <li>1.4　AI 配置：仅当你自行填写第三方 AI 接口地址与密钥时保存，只存在本机浏览器，不上云、不写进备份文件。</li>
        </ul>
      </Section>

      <Section id="privacy-2" index="2" title="数据存在哪里">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>2.1　本机：书稿默认保存在当前浏览器的 IndexedDB 本地数据库，离线也能打开和续写。</li>
          <li>2.2　云端：登录账号并开启同步后，书稿会经加密通道上传到腾讯云开发的 PostgreSQL 数据库（上海地域），用于跨设备续写与多人协作。</li>
          <li>2.3　我们不会把你的书稿、账号信息出售或共享给广告或第三方数据机构。</li>
        </ul>
      </Section>

      <Section id="privacy-3" index="3" title="本地存储与追踪">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>3.1　浏览器本地存储仅用于记住登录令牌、设备标识、外观偏好与备份提醒状态，不做跨站行为追踪。</li>
          <li>3.2　应用不接入第三方广告、统计或指纹识别脚本。</li>
        </ul>
      </Section>

      <Section id="privacy-4" index="4" title="数据备份与删除">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>4.1　你可以随时在「设置 · 数据」导出整库 JSON 备份；导出文件只保存在你选择的下载位置。</li>
          <li>4.2　删除单章、单本书时，本地会留下墓碑与近期快照，便于找回；回收站按本机策略定期清理。</li>
          <li>4.3　注销账号会删除云端该账号及其名下全部书库（项目、成员、正文、设定、墓碑、令牌一并级联清除），此操作不可恢复；本机缓存可在注销后由你在设备上清除。具体操作见《用户协议》第 6 条。</li>
        </ul>
      </Section>

      <Section id="privacy-5" index="5" title="AI 相关说明">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>5.1　默认不接入任何外部 AI 服务；AI 润色、降重等能力仅在你主动配置第三方接口后使用。</li>
          <li>5.2　发送给第三方接口的内容以你当次选中的片段为限；第三方如何处理这些内容，以该接口自身的条款为准。</li>
        </ul>
      </Section>

      <Section id="privacy-6" index="6" title="联系我们">
        <p className="text-small leading-relaxed text-ink-soft">
          6.1　如对本政策或个人数据处理有疑问，可通过应用内「设置 · 关于」页面提供的版本信息联系开发者。政策更新时会在本页注明最近更新日期。
        </p>
      </Section>
    </LegalPage>
  )
}
