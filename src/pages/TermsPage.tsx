import { PageHeader, Section } from '../components/ui'

/**
 * 用户协议（#/terms）。与隐私政策配套；条款口径保持克制，不替用户让渡未发生的权利。
 */
export function TermsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="用户协议" desc="使用本应用前请阅读以下约定。最近更新：2026-12-10。" />

      <Section title="一、服务内容">
        <p className="text-[12px] leading-relaxed text-ink-soft">
          本应用是一套长篇小说写作管理工具，提供选题、设定、细纲、正文、复盘等写作阶段的本机编辑能力，并可选接入云端同步与协作。应用按「现状」提供，你可自行导出备份。
        </p>
      </Section>

      <Section title="二、账号与责任">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 账号由用户名与密码派生哈希构成，请自行保管登录信息；账号下的操作视为你本人行为。</li>
          <li>· 账号仅限本人使用，不得转让、出借或用于绕过平台限制。</li>
          <li>· 目前暂不提供密码找回；遗忘密码需重新注册账号，原有云端书库无法迁移。</li>
        </ul>
      </Section>

      <Section title="三、内容归属与合规">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 你写入的书稿内容，著作权归你本人所有；应用仅为你提供存储、编辑与同步工具。</li>
          <li>· 你应保证上传与创作的内容不侵犯第三方知识产权，不含有违法违规、侵权或有害信息。</li>
          <li>· 因内容本身引发的争议与责任，由内容创作者自行承担。</li>
        </ul>
      </Section>

      <Section title="四、使用规范">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 不得利用本应用从事违反法律法规、干扰服务运行或侵害他人权益的行为。</li>
          <li>· 不得逆向、爬取、破坏应用与云端接口的可用性，或尝试越权访问他人书库。</li>
        </ul>
      </Section>

      <Section title="五、服务变更与免责">
        <ul className="space-y-1.5 text-[12px] leading-relaxed text-ink-soft">
          <li>· 云端同步依赖第三方托管与数据库服务的可用性，我们不承诺服务不间断或绝不丢失数据；重要稿件请定期导出本机备份。</li>
          <li>· 在法律允许的范围内，对因使用或无法使用本应用造成的间接损失不承担责任。</li>
        </ul>
      </Section>

      <Section title="六、账号注销与终止">
        <p className="text-[12px] leading-relaxed text-ink-soft">
          你可在「设置 · 账号」中注销账号；注销将删除云端账号及名下全部书库，不可恢复。我们保留因违规而中止向你提供服务的权利。
        </p>
      </Section>

      <Section title="七、协议更新">
        <p className="text-[12px] leading-relaxed text-ink-soft">
          本协议可能随版本迭代更新；更新后会在本页注明日期。继续使用应用即视为接受更新后的协议。
        </p>
      </Section>
    </div>
  )
}