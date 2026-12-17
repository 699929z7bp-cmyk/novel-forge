/**
 * 邮件通道：只用来发「找回密码验证码」。
 *
 * 不自带 SMTP 客户端，也不引依赖 —— 走 HTTP 邮件服务（Resend 一类），
 * 三个环境变量就能配起来：
 *   NF_MAIL_KEY   服务商 API Key
 *   NF_MAIL_FROM  发件人，如 "墨稿 <no-reply@example.com>"
 *   NF_MAIL_URL   可选，默认 https://api.resend.com/emails
 *
 * 没配就走不通，此时接口会如实告诉前端「这台服务器没开邮件通道」，
 * 而不是假装发出去让人一直等。
 */
export function mailConfigured(): boolean {
  return !!process.env.NF_MAIL_KEY?.trim() && !!process.env.NF_MAIL_FROM?.trim()
}

export async function sendMail(to: string, subject: string, text: string): Promise<{ ok: boolean; detail?: string }> {
  if (!mailConfigured()) return { ok: false, detail: 'mail not configured' }
  const url = process.env.NF_MAIL_URL?.trim() || 'https://api.resend.com/emails'
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.NF_MAIL_KEY}`,
      },
      body: JSON.stringify({ from: process.env.NF_MAIL_FROM, to: [to], subject, text }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, detail: `${res.status} ${body.slice(0, 200)}` }
    }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, detail: e?.message ? String(e.message) : 'mail send failed' }
  }
}

/** 验证码邮件正文：不写用户名以外的任何个人信息，也不放链接（免被当钓鱼） */
export function resetMailText(username: string, code: string): string {
  return [
    `${username}，你好：`,
    '',
    `你在墨稿里申请重置密码，验证码是 ${code}，15 分钟内有效。`,
    '如果不是你本人操作，忽略这封邮件即可，密码不会被改动。',
    '',
    '—— 墨稿',
  ].join('\n')
}
