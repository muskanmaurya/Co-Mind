import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import test from 'node:test'
import invitationModel from '../models/invitation.model.js'
import noteModel from '../models/notes.model.js'
import { acceptInvitation, resolveClientUrl } from './notes.controller.js'

const makeResponse = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code
    return this
  },
  json(body) {
    this.body = body
    return this
  },
})

const mockInvitationModels = (invitation, note) => {
  const originalMethods = {
    findInvitation: invitationModel.findOne,
    claimInvitation: invitationModel.findOneAndUpdate,
    findNote: noteModel.findById,
  }

  invitationModel.findOne = async (query) => {
    assert.equal(query.invitationToken, invitation.invitationToken)
    return invitation
  }
  invitationModel.findOneAndUpdate = async (query, update) => {
    assert.equal(query.invitationToken, invitation.invitationToken)
    Object.assign(invitation, update.$set)
    return invitation
  }
  noteModel.findById = async () => note

  return () => {
    invitationModel.findOne = originalMethods.findInvitation
    invitationModel.findOneAndUpdate = originalMethods.claimInvitation
    noteModel.findById = originalMethods.findNote
  }
}

test('uses the single configured public frontend origin when CLIENT_URL is omitted', () => {
  const url = resolveClientUrl({
    clientOrigins: 'http://localhost:5173,https://co-mind-one.vercel.app',
    nodeEnv: 'production',
  })

  assert.equal(url.origin, 'https://co-mind-one.vercel.app')
})

test('requires CLIENT_URL when production has multiple public frontend origins', () => {
  assert.throws(
    () => resolveClientUrl({
      clientOrigins: 'https://co-mind-one.vercel.app,https://preview-co-mind.vercel.app',
      nodeEnv: 'production',
    }),
    /Set CLIENT_URL/
  )
})

test('accepts a link for an authenticated account with a different email', async () => {
  const inviteToken = randomBytes(32).toString('base64url')
  const invitation = {
    _id: 'invitation-id',
    noteId: 'note-id',
    invitedEmail: 'invited@example.com',
    invitationToken: createHash('sha256').update(inviteToken).digest('hex'),
    status: 'pending',
    role: 'editor',
    expiresAt: new Date(Date.now() + 60_000),
  }
  const note = {
    _id: 'note-id',
    userId: 'owner-id',
    collaborators: [],
    save: async () => {},
  }
  const restore = mockInvitationModels(invitation, note)
  const response = makeResponse()

  try {
    await acceptInvitation({
      body: { inviteToken },
      user: { id: 'account-id', email: 'different-account@example.com' },
    }, response)
  } finally {
    restore()
  }

  assert.equal(response.statusCode, 200)
  assert.deepEqual(note.collaborators, [{
    email: 'different-account@example.com',
    role: 'editor',
  }])
  assert.equal(invitation.status, 'accepted')
  assert.equal(invitation.acceptedBy, 'account-id')
  assert.equal(invitation.acceptedEmail, 'different-account@example.com')
})

test('does not let a second account reuse an accepted invitation', async () => {
  const inviteToken = randomBytes(32).toString('base64url')
  const invitation = {
    invitationToken: createHash('sha256').update(inviteToken).digest('hex'),
    status: 'accepted',
    acceptedBy: 'first-account',
    expiresAt: new Date(Date.now() + 60_000),
  }
  const restore = mockInvitationModels(invitation, null)
  const response = makeResponse()

  try {
    await acceptInvitation({
      body: { inviteToken },
      user: { id: 'second-account', email: 'second@example.com' },
    }, response)
  } finally {
    restore()
  }

  assert.equal(response.statusCode, 409)
})
