import nodemailer from 'nodemailer'

const gmailTokenUrl = 'https://oauth2.googleapis.com/token'
const gmailApiUrl = 'https://gmail.googleapis.com/gmail/v1/users/me'
let cachedGmailToken

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
})[character])

const getEmailTransportMode = () => {
  const mode = String(process.env.EMAIL_TRANSPORT || 'smtp').trim().toLowerCase()
  if (!['smtp', 'gmail-api'].includes(mode)) {
    throw new Error('EMAIL_TRANSPORT must be either smtp or gmail-api.')
  }
  return mode
}

const getGmailAccessToken = async () => {
  const clientId = String(process.env.GMAIL_OAUTH_CLIENT_ID || '').trim()
  const clientSecret = String(process.env.GMAIL_OAUTH_CLIENT_SECRET || '').trim()
  const refreshToken = String(process.env.GMAIL_OAUTH_REFRESH_TOKEN || '').trim()

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Gmail API email requires GMAIL_OAUTH_CLIENT_ID, GMAIL_OAUTH_CLIENT_SECRET, and GMAIL_OAUTH_REFRESH_TOKEN.'
    )
  }

  if (
    cachedGmailToken &&
    cachedGmailToken.clientId === clientId &&
    cachedGmailToken.refreshToken === refreshToken &&
    cachedGmailToken.expiresAt > Date.now() + 60_000
  ) {
    return cachedGmailToken.accessToken
  }

  const response = await fetch(gmailTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const result = await response.json()

  if (!response.ok || !result.access_token) {
    const errorCode = result.error || `HTTP ${response.status}`
    const description = result.error_description ? `: ${result.error_description}` : ''
    throw new Error(`Gmail OAuth token request failed (${response.status} ${errorCode})${description}`)
  }

  const expiresIn = Number(result.expires_in) || 3600
  cachedGmailToken = {
    clientId,
    refreshToken,
    accessToken: result.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  }

  return cachedGmailToken.accessToken
}

const gmailApiRequest = async (url, options = {}) => {
  const accessToken = await getGmailAccessToken()
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const result = await response.json()

  if (!response.ok) {
    const reason = result.error?.message || result.error || `HTTP ${response.status}`
    throw new Error(`Gmail API request failed (HTTP ${response.status}): ${reason}`)
  }

  return result
}

const sendWithGmailApi = async (mailOptions) => {
  const mimeTransport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'unix',
  })

  let message
  try {
    ({ message } = await mimeTransport.sendMail(mailOptions))
  } finally {
    mimeTransport.close()
  }

  const raw = Buffer.from(message).toString('base64url')
  const result = await gmailApiRequest(`${gmailApiUrl}/messages/send`, {
    method: 'POST',
    body: JSON.stringify({ raw }),
  })

  return { messageId: result.id, threadId: result.threadId }
}

export const createEmailTransport = () => {
  const host = String(process.env.SMTP_HOST || '').trim()
  const user = String(process.env.SMTP_USER || process.env.EMAIL_USER || '').trim()
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS || ''

  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('SMTP authentication requires both SMTP_USER and SMTP_PASS.')
  }

  if (host) {
    const port = Number(process.env.SMTP_PORT || 587)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SMTP_PORT must be a valid port number between 1 and 65535.')
    }

    const secureValue = String(process.env.SMTP_SECURE || '').trim().toLowerCase()
    let secure = port === 465
    if (secureValue) {
      if (['true', '1', 'yes'].includes(secureValue)) {
        secure = true
      } else if (['false', '0', 'no'].includes(secureValue)) {
        secure = false
      } else {
        throw new Error('SMTP_SECURE must be true or false.')
      }
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {}),
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    })
  }

  if (!user || !pass) {
    throw new Error(
      'Email is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS, or use EMAIL_USER and EMAIL_PASS for Gmail.'
    )
  }

  return nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  })
}

export const verifyEmailConnection = async () => {
  if (getEmailTransportMode() === 'gmail-api') {
    await getGmailAccessToken()
    return { authenticated: true, transport: 'gmail-api' }
  }

  const transporter = createEmailTransport()
  try {
    return await transporter.verify()
  } finally {
    transporter.close()
  }
}

export const buildInvitationContent = ({ invitedEmail, noteTitle, inviterName, invitationLink, role }) => {
  const safeInviterName = escapeHtml(inviterName || 'A Co-Mind user')
  const safeNoteTitle = escapeHtml(noteTitle || 'Untitled note')
  const safeInvitationLink = escapeHtml(invitationLink)
  const roleLabel = role === 'viewer' ? 'Viewer (read-only access)' : 'Editor (can make changes)'
  const subject = `${inviterName || 'A Co-Mind user'} invited you to collaborate on "${noteTitle || 'Untitled note'}"`
    .replace(/[\r\n]+/g, ' ')
    .trim()

  const text = [
    `${inviterName || 'A Co-Mind user'} invited you to collaborate on "${noteTitle || 'Untitled note'}" in Co-Mind.`,
    '',
    `Your role: ${roleLabel}`,
    `Open your invitation: ${invitationLink}`,
    '',
    'You can accept this invitation with any Co-Mind account.',
    'This invitation expires in 30 days.',
  ].join('\n')

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Co-Mind collaboration invitation</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px;background-color:#0f172a;color:#ffffff;">
                <p style="margin:0 0 8px;font-size:13px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#7dd3fc;">Co-Mind Workspace</p>
                <h1 style="margin:0;font-size:25px;line-height:1.3;">You are invited to collaborate</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:30px 32px;">
                <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">
                  <strong>${safeInviterName}</strong> invited you to collaborate on a note.
                </p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 6px;font-size:11px;font-weight:bold;letter-spacing:.8px;text-transform:uppercase;color:#64748b;">Note</p>
                      <p style="margin:0 0 16px;font-size:17px;font-weight:bold;line-height:1.4;color:#0f172a;">${safeNoteTitle}</p>
                      <p style="margin:0 0 6px;font-size:11px;font-weight:bold;letter-spacing:.8px;text-transform:uppercase;color:#64748b;">Your access</p>
                      <p style="margin:0;font-size:14px;line-height:1.5;color:#334155;">${roleLabel}</p>
                    </td>
                  </tr>
                </table>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 22px;">
                  <tr>
                    <td style="border-radius:7px;background-color:#0284c7;">
                      <a href="${safeInvitationLink}" style="display:inline-block;padding:13px 22px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;">Open invitation</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#64748b;">
                  If the button doesn't work, copy and paste this link into your browser:
                </p>
                <p style="margin:0 0 20px;font-size:13px;line-height:1.6;word-break:break-all;">
                  <a href="${safeInvitationLink}" style="color:#0369a1;">${safeInvitationLink}</a>
                </p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
                  You can accept this invitation with any Co-Mind account. This invitation expires in 30 days.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;">
                <p style="margin:0;font-size:12px;color:#94a3b8;">Co-Mind - AI-powered notes and collaboration</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  return { invitedEmail, subject, text, html }
}

export const sendInvitationEmail = async (
  invitedEmail,
  noteTitle,
  inviterName,
  invitationLink,
  role = 'editor'
) => {
  const transportMode = getEmailTransportMode()
  const smtpUser = String(process.env.SMTP_USER || process.env.EMAIL_USER || '').trim()
  const from = String(process.env.EMAIL_FROM || '').trim()
    || (smtpUser ? `"Co-Mind Workspace" <${smtpUser}>` : '')

  if (!from) {
    throw new Error('EMAIL_FROM is required to send invitation emails.')
  }

  const email = buildInvitationContent({
    invitedEmail,
    noteTitle,
    inviterName,
    invitationLink,
    role,
  })

  const replyTo = String(process.env.EMAIL_REPLY_TO || '').trim()
  const mailOptions = {
    from,
    to: email.invitedEmail,
    subject: email.subject,
    text: email.text,
    html: email.html,
    ...(replyTo ? { replyTo } : {}),
  }

  if (transportMode === 'gmail-api') {
    return sendWithGmailApi(mailOptions)
  }

  return createEmailTransport().sendMail(mailOptions)
}

export default { sendInvitationEmail }
