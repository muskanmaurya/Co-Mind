import assert from 'node:assert/strict'
import test from 'node:test'
import { buildInvitationContent, createEmailTransport, sendInvitationEmail, verifyEmailConnection } from './email.service.js'

test('formats a readable invitation and escapes user-controlled HTML', () => {
  const email = buildInvitationContent({
    invitedEmail: 'collaborator@example.com',
    noteTitle: '<img src=x onerror=alert(1)>',
    inviterName: 'Alex & Co',
    invitationLink: 'https://example.com/signup?email=a%40b.com&source=invite',
    role: 'viewer',
  })

  assert.equal(email.invitedEmail, 'collaborator@example.com')
  assert.match(email.subject, /Alex & Co invited you/)
  assert.match(email.text, /Your role: Viewer \(read-only access\)/)
  assert.match(email.text, /Open your invitation:/)
  assert.match(email.html, /Alex &amp; Co/)
  assert.match(email.html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(email.html, /<img src=x/)
  assert.match(email.html, /href="https:\/\/example\.com\/signup\?email=a%40b\.com&amp;source=invite"/)
})

test('creates SMTP transport from configured settings', () => {
  const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_USER', 'EMAIL_PASS']
  const originalValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '2525',
    SMTP_SECURE: 'false',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-password',
  })
  delete process.env.EMAIL_USER
  delete process.env.EMAIL_PASS

  try {
    const transport = createEmailTransport()
    assert.equal(transport.options.host, 'smtp.example.com')
    assert.equal(transport.options.port, 2525)
    assert.equal(transport.options.secure, false)
    assert.equal(transport.options.auth.user, 'smtp-user')
    transport.close()
  } finally {
    for (const key of keys) {
      if (originalValues[key] === undefined) delete process.env[key]
      else process.env[key] = originalValues[key]
    }
  }
})

test('sends a Gmail API invitation over HTTPS using a Nodemailer-generated MIME message', async () => {
  const keys = [
    'EMAIL_TRANSPORT',
    'EMAIL_FROM',
    'SMTP_USER',
    'GMAIL_OAUTH_CLIENT_ID',
    'GMAIL_OAUTH_CLIENT_SECRET',
    'GMAIL_OAUTH_REFRESH_TOKEN',
  ]
  const originalValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  const requests = []

  Object.assign(process.env, {
    EMAIL_TRANSPORT: 'gmail-api',
    EMAIL_FROM: 'Co-Mind Workspace <sender@gmail.com>',
    GMAIL_OAUTH_CLIENT_ID: 'test-client-id',
    GMAIL_OAUTH_CLIENT_SECRET: 'test-client-secret',
    GMAIL_OAUTH_REFRESH_TOKEN: 'test-refresh-token',
  })
  delete process.env.SMTP_USER

  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === 'https://oauth2.googleapis.com/token') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'test-access-token', expires_in: 3600 }),
      }
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'gmail-message-id', threadId: 'gmail-thread-id' }),
    }
  }

  try {
    const result = await sendInvitationEmail(
      'collaborator@example.com',
      'Project plan',
      'Alex',
      'https://example.com/signup?inviteToken=token',
      'editor'
    )

    assert.deepEqual(result, { messageId: 'gmail-message-id', threadId: 'gmail-thread-id' })
    assert.equal(requests.length, 2)
    assert.equal(requests[0].url, 'https://oauth2.googleapis.com/token')
    assert.equal(requests[1].url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send')
    assert.equal(requests[1].options.headers.Authorization, 'Bearer test-access-token')

    const raw = JSON.parse(requests[1].options.body).raw
    const mimeMessage = Buffer.from(raw, 'base64url').toString('utf8')
    assert.match(mimeMessage, /To: collaborator@example\.com/)
    assert.match(mimeMessage, /Project plan/)
    assert.match(mimeMessage, /https:\/\/example\.com\/signup\?inviteToken=token/)
  } finally {
    globalThis.fetch = originalFetch
    for (const key of keys) {
      if (originalValues[key] === undefined) delete process.env[key]
      else process.env[key] = originalValues[key]
    }
  }
})

test('verifies Gmail OAuth token exchange without requesting unrelated profile scope', async () => {
  const keys = [
    'EMAIL_TRANSPORT',
    'GMAIL_OAUTH_CLIENT_ID',
    'GMAIL_OAUTH_CLIENT_SECRET',
    'GMAIL_OAUTH_REFRESH_TOKEN',
  ]
  const originalValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  const requests = []

  Object.assign(process.env, {
    EMAIL_TRANSPORT: 'gmail-api',
    GMAIL_OAUTH_CLIENT_ID: 'verify-client-id',
    GMAIL_OAUTH_CLIENT_SECRET: 'verify-client-secret',
    GMAIL_OAUTH_REFRESH_TOKEN: 'verify-refresh-token',
  })

  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === 'https://oauth2.googleapis.com/token') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'verify-access-token', expires_in: 3600 }),
      }
    }
  }

  try {
    const result = await verifyEmailConnection()
    assert.deepEqual(result, { authenticated: true, transport: 'gmail-api' })
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, 'https://oauth2.googleapis.com/token')
  } finally {
    globalThis.fetch = originalFetch
    for (const key of keys) {
      if (originalValues[key] === undefined) delete process.env[key]
      else process.env[key] = originalValues[key]
    }
  }
})

test('reports the OAuth error code when Gmail rejects the refresh token', async () => {
  const keys = [
    'EMAIL_TRANSPORT',
    'GMAIL_OAUTH_CLIENT_ID',
    'GMAIL_OAUTH_CLIENT_SECRET',
    'GMAIL_OAUTH_REFRESH_TOKEN',
  ]
  const originalValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch

  Object.assign(process.env, {
    EMAIL_TRANSPORT: 'gmail-api',
    GMAIL_OAUTH_CLIENT_ID: 'rejected-client-id',
    GMAIL_OAUTH_CLIENT_SECRET: 'rejected-client-secret',
    GMAIL_OAUTH_REFRESH_TOKEN: 'rejected-refresh-token',
  })

  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: 'unauthorized_client', error_description: 'Unauthorized' }),
  })

  try {
    await assert.rejects(
      verifyEmailConnection(),
      /Gmail OAuth token request failed \(401 unauthorized_client\): Unauthorized/
    )
  } finally {
    globalThis.fetch = originalFetch
    for (const key of keys) {
      if (originalValues[key] === undefined) delete process.env[key]
      else process.env[key] = originalValues[key]
    }
  }
})
