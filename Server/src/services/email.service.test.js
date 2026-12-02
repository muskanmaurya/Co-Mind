import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildInvitationContent,
  createEmailTransport,
  validateEmailConfiguration,
} from './email.service.js'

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

test('requires SMTP settings and a valid sender configuration', () => {
  assert.throws(
    () => validateEmailConfiguration({}),
    /SMTP is not configured/
  )
  assert.throws(
    () => validateEmailConfiguration({
      SMTP_HOST: 'smtp.example.com',
    }),
    /SMTP sender is missing/
  )
  assert.throws(
    () => validateEmailConfiguration({
      SMTP_HOST: 'smtp.example.com',
      SMTP_USER: 'smtp-user',
    }),
    /requires both SMTP_USER and SMTP_PASS/
  )

  assert.deepEqual(validateEmailConfiguration({
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-password',
  }), {
    host: 'smtp.example.com',
    user: 'smtp-user',
    pass: 'smtp-password',
    from: '',
  })
})
