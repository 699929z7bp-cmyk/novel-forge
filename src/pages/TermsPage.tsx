import { Section } from '../components/ui'
import { LegalPage } from '../components/LegalPage'

/**
 * 用户协议（#/terms）。与隐私政策配套；条款口径保持克制，不替用户让渡未发生的权利。
 * 条款编号 1.1/1.2 稳定，供隐私政策与本页互相引用。
 */
export function TermsPage() {
  return (
    <LegalPage
      title="用户协议"
      desc="使用本应用前请阅读以下约定。"
      updated="2026-12-10"
      toc={[
        { id: 'terms-1', label: '1  服务内容' },
        { id: 'terms-2', label: '2  账号与责任' },
        { id: 'terms-3', label: '3  内容归属与合规' },
        { id: 'terms-4', label: '4  使用规范' },
        { id: 'terms-5', label: '5  服务变更与免责' },
        { id: 'terms-6', label: '6  账号注销与终止' },
        { id: 'terms-7', label: '7  协议更新' },
      ]}
      crossLinks={[{ label: '隐私政策', to: '/privacy' }]}
    >
      <Section id="terms-1" index="1" title="服务内容">
        <p className="text-small leading-relaxed text-ink-soft">
          1.1　本应用是一套长篇小说写作管理工具，提供选题、设定、细纲、正文、复盘等写作阶段的本机编辑能力，并可选接入云端同步与协作。应用按「现状」提供，你可自行导出备份。
        </p>
      </Section>

      <Section id="terms-2" index="2" title="账号与责任">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>2.1　账号由用户名与密码派生哈希构成，请自行保管登录信息；账号下的操作视为你本人行为。</li>
          <li>2.2　账号仅限本人使用，不得转让、出借或用于绕过平台限制。</li>
          <li>2.3　密码找回需服务器开通邮件通道；未开通时验证码由服务方人工提供，遗忘密码且无法找回的需重新注册账号，原有云端书库无法迁移。</li>
        </ul>
      </Section>

      <Section id="terms-3" index="3" title="内容归属与合规">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>3.1　你写入的书稿内容，著作权归你本人所有；应用仅为你提供存储、编辑与同步工具。</li>
          <li>3.2　你应保证上传与创作的内容不侵犯第三方知识产权，不含有违法违规、侵权或有害信息。</li>
          <li>3.3　因内容本身引发的争议与责任，由内容创作者自行承担。</li>
        </ul>
      </Section>

      <Section id="terms-4" index="4" title="使用规范">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>4.1　不得利用本应用从事违反法律法规、干扰服务运行或侵害他人权益的行为。</li>
          <li>4.2　不得逆向、爬取、破坏应用与云端接口的可用性，或尝试越权访问他人书库。</li>
        </ul>
      </Section>

      <Section id="terms-5" index="5" title="服务变更与免责">
        <ul className="space-y-1.5 text-small leading-relaxed text-ink-soft">
          <li>5.1　云端同步依赖第三方托管与数据库服务的可用性，我们不承诺服务不间断或绝不丢失数据；重要稿件请定期导出本机备份。</li>
          <li>5.2　在法律允许的范围内，对因使用或无法使用本应用造成的间接损失不承担责任。</li>
        </ul>
      </Section>

      <Section id="terms-6" index="6" title="账号注销与终止">
        <p className="text-small leading-relaxed text-ink-soft">
          6.1　你可在「设置 · 账号」中注销账号；注销将删除云端账号及名下全部书库，不可恢复。数据删除的具体口径见《隐私政策》第 4 条。我们保留因违规而中止向你提供服务的权利。
        </p>
      </Section>

      <Section id="terms-7" index="7" title="协议更新">
        <p className="text-small leading-relaxed text-ink-soft">
          7.1　本协议可能随版本迭代更新；更新后会在本页注明日期。继续使用应用即视为接受更新后的协议。
        </p>
      </Section>
    </LegalPage>
  )
}
