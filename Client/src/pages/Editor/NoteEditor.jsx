import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { io } from 'socket.io-client'
import {
  Sparkles,
  Copy,
  Globe,
  Lock,
  ArrowLeft,
  CheckSquare,
  Tag,
  Archive,
  ArchiveRestore,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import api, { API_BASE } from '../../services/api'
import NotFound from '../NotFound/NotFound' // ✅ Pull in aesthetic error view
import { ToastContainer } from '../../components/Toast'
import { useToast } from '../../hooks/useToast'

const normalizeActionItems = (actionItems = []) => {
  if (!Array.isArray(actionItems)) return []

  return actionItems
    .map((item) => {
      if (typeof item === 'string') {
        const text = item.trim()
        return text ? { text, isCompleted: false } : null
      }

      if (!item || typeof item !== 'object') return null

      const text = typeof item.text === 'string' ? item.text.trim() : ''
      if (!text) return null

      return {
        text,
        isCompleted: Boolean(item.isCompleted),
      }
    })
    .filter(Boolean)
}

const getShareUrl = (shareId) => `${window.location.origin}/shared/${shareId}`

const NoteEditor = () => {
  const { id } = useParams()
  const { token, user } = useAuth()
  const navigate = useNavigate()
  const socketRef = useRef(null)
  const { toasts, removeToast, showSuccess, showError } = useToast()

  // ✅ STATE: Only for rendering
  const [note, setNote] = useState(null)
  const [saving, setSaving] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [isInitialLoading, setIsInitialLoading] = useState(true)
  const [noteExists, setNoteExists] = useState(true) // ✅ Safe state tracking
  const [socketRole, setSocketRole] = useState(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('editor')
  const [inviteLoading, setInviteLoading] = useState(false)
  const [deletingNote, setDeletingNote] = useState(false)
  const [inviteMessage, setInviteMessage] = useState('')
  const [collabError, setCollabError] = useState('')

  // ✅ REFS: Tracking data for save operations (NOT in closure dependencies)
  const timer = useRef(null)
  const hasLoadedData = useRef(false)
  const pendingChanges = useRef({})  
  const noteRef = useRef(null)  

  // Sync noteRef with state so save function always has current data
  useEffect(() => {
    noteRef.current = note
  }, [note])

  const accessRole = (() => {
    if (socketRole) return socketRole
    if (!note || !user?.email) return 'viewer'

    const userId = String(user._id || '')
    const noteOwnerId = String(note.userId || '')
    if (userId && noteOwnerId && userId === noteOwnerId) return 'owner'

    const collaborator = (note.collaborators || []).find(
      (entry) => String(entry.email || '').toLowerCase().trim() === String(user.email || '').toLowerCase().trim()
    )

    if (collaborator?.role === 'editor') return 'editor'
    return 'viewer'
  })()

  // ✅ ISOLATED INITIAL LOAD: Only fetch once when note ID changes
  useEffect(() => {
    const loadInitialNote = async () => {
      if (!id || hasLoadedData.current) return
      try {
        const res = await api.notes.get(id, token)
        const loadedNote = res.note || res
        const aiMetadata = loadedNote.aiMetadata
          ? {
              ...loadedNote.aiMetadata,
              actionItems: normalizeActionItems(loadedNote.aiMetadata.actionItems || loadedNote.aiMetadata.action_items || []),
            }
          : loadedNote.aiMetadata
        const hydratedNote = aiMetadata ? { ...loadedNote, aiMetadata } : loadedNote
        
        setNote(hydratedNote)
        noteRef.current = hydratedNote
        pendingChanges.current = {}
        hasLoadedData.current = true
        setNoteExists(true) // Document located successfully
      } catch (err) {
        console.error('❌ Failed to load note:', err)
        setNoteExists(false) // ✅ Route parameters do not match any Mongo documents
      } finally {
        setIsInitialLoading(false)
      }
    }
    loadInitialNote()
  }, [id, token])

  useEffect(() => {
    if (!id || isInitialLoading || !noteRef.current || !token || !user?.email) return

    const socket = io(API_BASE)
    socketRef.current = socket

    socket.emit('join-note', {
      noteId: id,
      userEmail: user.email,
      token,
    })

    socket.on('collab-authorized', (session = {}) => {
      if (session?.role === 'viewer') setSocketRole('viewer')
      if (session?.role === 'editor') setSocketRole('editor')
      if (session?.role === 'owner') setSocketRole('owner')
      setCollabError('')
    })

    socket.on('collab-error', (event = {}) => {
      setCollabError(event.message || 'Realtime collaboration channel rejected this session.')
    })

    socket.on('note-updated', (updatedData = {}) => {
      setNote((prev) => {
        if (!prev) return prev

        const next = { ...prev }
        let hasUpdate = false

        if (updatedData.title !== undefined && !pendingChanges.current.title) {
          next.title = updatedData.title
          hasUpdate = true
        }

        if (updatedData.content !== undefined && !pendingChanges.current.content) {
          next.content = updatedData.content
          hasUpdate = true
        }

        if (hasUpdate) {
          noteRef.current = next
          return next
        }

        return prev
      })
    })

    return () => {
      socket.off('collab-authorized')
      socket.off('collab-error')
      socket.off('note-updated')
      socket.disconnect()
      setSocketRole(null)
      if (socketRef.current === socket) {
        socketRef.current = null
      }
    }
  }, [id, isInitialLoading, token, user])

  // Cleanup timer on unmount
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  // ✅ SAVE: NO dependencies on note! Uses ref instead
  const save = useCallback(async () => {
    if (!noteRef.current || isInitialLoading) {
      console.log('⏭️ Skipping save: no note or still loading')
      return false
    }

    const currentNote = noteRef.current
    const hasChanges = Object.keys(pendingChanges.current).length > 0

    if (!hasChanges) {
      console.log('⏭️ Skipping save: no changes pending')
      return true
    }

    setSaving(true)
    try {
      const latestNote = noteRef.current
      const payload = {
        title: latestNote.title || 'Untitled Note',
        content: latestNote.content || '',
        tags: latestNote.tags || [],
      }
      console.log('💾 Saving payload:', payload)
      const res = await api.notes.update(currentNote._id, token, payload)

      const serverNote = res.note || res
      const mergedNote = {
        ...latestNote,
        ...serverNote,
        title: latestNote.title ?? serverNote.title,
        content: latestNote.content ?? serverNote.content,
        tags: latestNote.tags ?? serverNote.tags,
      }
      setNote(mergedNote)
      noteRef.current = mergedNote
      pendingChanges.current = {}
      console.log('✅ Save successful')
      return true
    } catch (err) {
      console.error('❌ Save failed:', err)
      return false
    } finally {
      setSaving(false)
    }
  }, [token, isInitialLoading])

  // ✅ STABLE DEBOUNCE
  const scheduleSave = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      console.log('⏱️ Debounce timer fired, calling save...')
      save()
    }, 1500)
  }, [save])

  // ✅ CONTROLLED INPUT MULTIPLEXER
  const handleChange = useCallback((field, value) => {
    if (accessRole === 'viewer') return

    console.log(`📝 Local change: ${field} = "${value.substring ? value.substring(0, 30) : value}..."`)

    const currentNote = noteRef.current
    if (!currentNote) return

    const updated = { ...currentNote, [field]: value }
    noteRef.current = updated
    setNote(updated)
    
    pendingChanges.current[field] = true

    if (field === 'title' || field === 'content') {
      socketRef.current?.emit('edit-note', {
        noteId: id,
        content: field === 'content' ? value : updated.content,
        title: field === 'title' ? value : updated.title,
        userEmail: user?.email,
      })
    }

    scheduleSave()
  }, [accessRole, id, scheduleSave, user])

  const handleManualSave = useCallback(async () => {
    if (accessRole === 'viewer') return
    const ok = await save()
    if (ok) navigate('/dashboard')
  }, [accessRole, save, navigate])

  const onTagEnter = useCallback((e) => {
    if (accessRole === 'viewer') return
    if (e.key !== 'Enter') return
    e.preventDefault()
    const clean = tagInput.trim()
    if (!clean || !noteRef.current) return
    if ((noteRef.current.tags || []).includes(clean)) {
      setTagInput('')
      return
    }
    handleChange('tags', [...(noteRef.current.tags || []), clean])
    setTagInput('')
  }, [accessRole, tagInput, handleChange])

  const removeTag = useCallback((tag) => {
    if (accessRole === 'viewer') return
    if (!noteRef.current) return
    handleChange('tags', (noteRef.current.tags || []).filter((t) => t !== tag))
  }, [accessRole, handleChange])

  // ✅ AI ENGINE PIPELINE
  const generateAI = useCallback(async () => {
    if (accessRole === 'viewer') return
    if (!noteRef.current || !id) return
    setAiLoading(true)
    try {
      console.log('🤖 Requesting AI summary for note:', id)
      const res = await api.notes.generateSummary(id, token)
      
      const metadata = res.aiMetadata || res.note?.aiMetadata || {
        summary: res.summary || '',
        actionItems: normalizeActionItems(res.actionItems || res.action_items || []),
        suggested_title: res.suggestedTitle || res.suggested_title || '',
      }
      
      const normalizedMetadata = {
        summary: metadata.summary || '',
        actionItems: normalizeActionItems(metadata.actionItems || metadata.action_items || []),
        suggestedTitle: metadata.suggestedTitle || metadata.suggested_title || '',
      }
      setNote((prev) => prev ? { ...prev, aiMetadata: normalizedMetadata } : prev)
      if (noteRef.current) {
        noteRef.current.aiMetadata = normalizedMetadata
      }
    } catch (err) {
      console.error('❌ AI generation failed:', err)
    } finally {
      setAiLoading(false)
    }
  }, [accessRole, id, token])

  const toggleVisibility = useCallback(async () => {
    if (accessRole === 'viewer') return
    if (!noteRef.current) return
    const next = !noteRef.current.isPublic
    try {
      const res = await api.shared.toggleVisibility(noteRef.current._id, token, { isPublic: next })
      setNote((prev) => prev ? { ...prev, isPublic: next, shareId: res.shareId || prev.shareId } : prev)
      if (noteRef.current) {
        noteRef.current.isPublic = next
        noteRef.current.shareId = res.shareId || noteRef.current.shareId
      }
    } catch (err) {
      console.error('❌ Visibility toggle failed:', err)
    }
  }, [accessRole, token])

  const toggleArchive = useCallback(async () => {
    if (accessRole === 'viewer') return
    if (!noteRef.current) return
    try {
      const res = await api.notes.update(noteRef.current._id, token, { isArchived: !noteRef.current.isArchived })
      const serverNote = res.note || res
      setNote((prev) => prev ? { ...prev, isArchived: serverNote.isArchived } : prev)
      if (noteRef.current) {
        noteRef.current.isArchived = serverNote.isArchived
      }
    } catch (err) {
      console.error('❌ Archive toggle failed:', err)
    }
  }, [accessRole, token])

  const deleteCurrentNote = useCallback(async () => {
    const currentNote = noteRef.current
    if (accessRole !== 'owner' || !currentNote) return

    const title = currentNote.title || 'Untitled Note'
    if (!window.confirm(`Permanently delete "${title}"? This cannot be undone.`)) return

    setDeletingNote(true)
    try {
      await api.notes.remove(currentNote._id, token)
      navigate('/dashboard')
    } catch (error) {
      showError(error.body?.message || error.message || 'Unable to delete this note.')
    } finally {
      setDeletingNote(false)
    }
  }, [accessRole, navigate, showError, token])

  const copyShareLink = useCallback(async () => {
    if (!noteRef.current?.shareId) return
    const url = getShareUrl(noteRef.current.shareId)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch (err) {
      console.error('❌ Copy failed:', err)
    }
  }, [])

  const applySuggestedTitle = useCallback(() => {
    if (accessRole === 'viewer') return
    if (!noteRef.current) return
    const suggested = noteRef.current?.aiMetadata?.suggested_title || noteRef.current?.aiMetadata?.suggestedTitle
    if (!suggested) return
    handleChange('title', suggested)
  }, [accessRole, handleChange])

  const toggleActionItem = useCallback(async (index) => {
    if (accessRole === 'viewer') return
    if (!noteRef.current?.aiMetadata) return

    const currentItems = normalizeActionItems(noteRef.current.aiMetadata.actionItems || noteRef.current.aiMetadata.action_items || [])
    const nextItems = currentItems.map((item, itemIndex) => (
      itemIndex === index ? { ...item, isCompleted: !item.isCompleted } : item
    ))

    const nextMetadata = {
      summary: noteRef.current.aiMetadata.summary || '',
      actionItems: nextItems,
      suggestedTitle: noteRef.current.aiMetadata.suggestedTitle || noteRef.current.aiMetadata.suggested_title || '',
    }

    setNote((prev) => prev ? { ...prev, aiMetadata: nextMetadata } : prev)
    noteRef.current.aiMetadata = nextMetadata

    try {
      const res = await api.notes.update(noteRef.current._id, token, { aiMetadata: nextMetadata })
      const savedNote = res.note || res
      const savedMetadata = savedNote.aiMetadata ? {
        ...savedNote.aiMetadata,
        actionItems: normalizeActionItems(savedNote.aiMetadata.actionItems || savedNote.aiMetadata.action_items || []),
      } : nextMetadata
      setNote((prev) => prev ? { ...prev, aiMetadata: savedMetadata } : prev)
      noteRef.current.aiMetadata = savedMetadata
    } catch (error) {
      console.error('❌ Failed to persist action item state:', error)
    }
  }, [accessRole, token])

  const inviteCollaborator = useCallback(async () => {
    if (accessRole !== 'owner' || !noteRef.current) return

    const email = inviteEmail.trim().toLowerCase()
    if (!email) {
      showError('Please enter a collaborator email address.')
      return
    }

    setInviteLoading(true)
    try {
      const res = await api.notes.invite(noteRef.current._id, token, { email, role: inviteRole })
      const updatedNote = res.note || res
      setNote((prev) => (prev ? { ...prev, collaborators: updatedNote.collaborators || [] } : prev))
      if (noteRef.current) {
        noteRef.current.collaborators = updatedNote.collaborators || []
      }

      // ✅ Reset form state completely
      setInviteEmail('')
      setInviteRole('editor')

      // Surface server-side email delivery result
      if (res?.emailError) {
        const msg = res.emailErrorMessage || 'Collaborator added but email delivery failed.'
        showError(`❌ Invitation saved but email failed: ${msg}`)
        setInviteMessage(msg)
      } else {
        const providerId = res?.emailDeliveryId ? ` (id: ${res.emailDeliveryId})` : ''
        showSuccess(`✅ Invitation sent to ${email} as ${inviteRole}. They can accept with any Co-Mind account.${providerId}`)
        setInviteMessage('Invitation sent')
      }
    } catch (error) {
      const errorMsg = error?.body?.message || error?.message || 'Failed to send invitation'
      showError(`❌ Invitation failed: ${errorMsg}`)
      setInviteMessage(errorMsg)
    } finally {
      setInviteLoading(false)
    }
  }, [accessRole, inviteEmail, inviteRole, token, showSuccess, showError])

  // ✅ CRITICAL ERROR BOUNDARY GATEWAY SHUNT
  if (!noteExists) {
    return <NotFound />
  }

  // Standby placeholder during network synchronization
  if (isInitialLoading || !note) {
    return (
      <div className="mx-auto w-full max-w-7xl rounded-3xl border border-white/40 bg-white/70 p-12 text-center text-slate-700 backdrop-blur-md">
        <div className="space-y-3">
          <div className="h-8 w-32 animate-pulse rounded bg-slate-200/70 mx-auto" />
          <div className="h-4 w-24 animate-pulse rounded bg-slate-200/70 mx-auto" />
        </div>
      </div>
    )
  }

  const aiActionItems = normalizeActionItems(note?.aiMetadata?.actionItems || note?.aiMetadata?.action_items || [])
  const canEdit = accessRole === 'owner' || accessRole === 'editor'
  const collaborators = note?.collaborators || []

  return (
    <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-6 xl:grid-cols-[1.75fr_1fr]">
      <ToastContainer toasts={toasts} onRemove={removeToast} />
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-white/40 bg-white/70 p-6 backdrop-blur-md md:p-8"
      >
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/dashboard')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/50 bg-white/70 px-3 py-2 text-sm text-slate-700 transition hover:bg-white"
            >
              <ArrowLeft size={16} strokeWidth={1.75} />
              Back
            </button>
            <button
              onClick={toggleArchive}
              className="inline-flex items-center gap-2 rounded-xl border border-white/50 bg-white/70 px-3 py-2 text-sm text-slate-700 transition hover:bg-white"
            >
              {note.isArchived ? <ArchiveRestore size={16} strokeWidth={1.75} /> : <Archive size={16} strokeWidth={1.75} />}
              {note.isArchived ? 'Restore' : 'Archive'}
            </button>
            {accessRole === 'owner' && (
              <button
                onClick={deleteCurrentNote}
                disabled={deletingNote}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Trash2 size={16} strokeWidth={1.75} />
                {deletingNote ? 'Deleting...' : 'Delete'}
              </button>
            )}
          </div>

          {canEdit && (
            <button
              onClick={handleManualSave}
              disabled={saving || isInitialLoading}
              className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save now'}
            </button>
          )}
        </header>

        {collabError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
            {collabError}
          </div>
        )}

        <div className="space-y-4">
          <input
            className="w-full border-0 bg-transparent text-4xl font-black tracking-tight text-slate-900 outline-none placeholder:text-slate-400"
            value={note.title || ''}
            onChange={(e) => handleChange('title', e.target.value)}
            readOnly={!canEdit}
            placeholder="Untitled Note"
          />

          <div className="rounded-2xl border border-white/50 bg-white/70 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              <Tag size={14} strokeWidth={1.75} />
              Tags
            </div>

            <div className="mb-2 flex flex-wrap gap-2">
              {(note.tags || []).map((tag) => (
                <button
                  key={tag}
                  onClick={() => removeTag(tag)}
                  disabled={!canEdit}
                  className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700"
                >
                  {tag} ×
                </button>
              ))}
            </div>

            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={onTagEnter}
              readOnly={!canEdit}
              placeholder="Type a tag and press Enter"
              className="w-full rounded-xl border border-slate-200/70 bg-slate-50/60 px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-sky-300"
            />
          </div>

          <div className="relative">
            <textarea
              className="min-h-[56vh] w-full resize-y rounded-2xl border border-white/50 bg-white/75 p-5 text-[15px] leading-7 text-slate-700 outline-none focus:ring-2 focus:ring-sky-300"
              value={note.content || ''}
              onChange={(e) => handleChange('content', e.target.value)}
              readOnly={!canEdit}
              placeholder="Start writing your thoughts..."
            />

            <div className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs text-slate-500">
              <span className={`h-2 w-2 rounded-full ${saving ? 'animate-pulse bg-sky-500' : 'bg-emerald-500'}`} />
              {!canEdit ? 'Read-Only Access' : saving ? 'Auto-saving...' : 'Synced'}
            </div>
          </div>
        </div>
      </motion.section>

      <motion.aside
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        className="h-fit space-y-4 rounded-3xl border border-white/40 bg-white/70 p-5 backdrop-blur-md"
      >
        <section className="rounded-2xl border border-white/50 bg-white/70 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Visibility Status</h3>

          <button
            onClick={toggleVisibility}
            disabled={!canEdit}
            className="mb-3 flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-700"
          >
            <span className="inline-flex items-center gap-2">
              {note.isPublic ? <Globe size={15} strokeWidth={1.75} className="text-emerald-600" /> : <Lock size={15} strokeWidth={1.75} className="text-slate-500" />}
              {note.isPublic ? 'Public Share Page' : 'Private'}
            </span>
            <span className={`h-5 w-10 rounded-full p-0.5 transition ${note.isPublic ? 'bg-emerald-500' : 'bg-slate-300'}`}>
              <span className={`block h-4 w-4 rounded-full bg-white transition ${note.isPublic ? 'translate-x-5' : 'translate-x-0'}`} />
            </span>
          </button>

          {note.isPublic && (
            <div className="space-y-2">
              <input
                readOnly
                value={note.shareId ? getShareUrl(note.shareId) : ''}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
              />
              <button
                onClick={copyShareLink}
                className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100"
              >
                <Copy size={13} strokeWidth={1.75} />
                {copied ? 'Copied!' : 'Copy Link'}
              </button>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-white/50 bg-white/70 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Users size={16} strokeWidth={1.75} className="text-sky-600" />
            Document Access Control
          </div>

          {accessRole === 'owner' ? (
            <div className="space-y-2">
              <input
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Collaborator email..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-sky-300"
              />

              <div className="flex items-center gap-2">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 outline-none"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>

                <button
                  onClick={inviteCollaborator}
                  disabled={inviteLoading}
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-60"
                >
                  <UserPlus size={14} strokeWidth={1.75} />
                  {inviteLoading ? 'Inviting...' : 'Invite'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Only the note owner can manage collaborator permissions.</p>
          )}

          {inviteMessage && (
            <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-700">
              {inviteMessage}
            </div>
          )}

          <div className="mt-3 space-y-2">
            {collaborators.length === 0 ? (
              <p className="text-xs text-slate-500">No collaborators added yet.</p>
            ) : (
              collaborators.map((collaborator) => (
                <div
                  key={collaborator.email}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <span className="text-xs text-slate-700">{collaborator.email}</span>
                  <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-700">
                    {collaborator.role}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-white/50 bg-white/70 p-4">
          <button
            onClick={generateAI}
            disabled={aiLoading || !canEdit}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-70"
          >
            <Sparkles size={15} strokeWidth={1.75} />
            Ask AI Companion to Summarize
          </button>

          {aiLoading && (
            <div className="mt-4 space-y-3">
              <div className="h-6 animate-pulse rounded bg-slate-200/70" />
              <div className="h-4 animate-pulse rounded bg-slate-200/70" />
              <div className="h-4 animate-pulse rounded bg-slate-200/70" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200/70" />
            </div>
          )}
        </section>

        {!aiLoading && note.aiMetadata && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">Suggested Title</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {note.aiMetadata.suggested_title || note.aiMetadata.suggestedTitle || 'No suggestion yet'}
              </p>
              <button
                onClick={applySuggestedTitle}
                disabled={!canEdit}
                className="mt-3 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
              >
                Use this title
              </button>
            </div>

            <div className="rounded-2xl border border-white/50 bg-white/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Summary</p>
              <p className="mt-2 text-sm leading-6 text-slate-700">{note.aiMetadata.summary || 'No summary generated yet.'}</p>
            </div>

            <div className="rounded-2xl border border-white/50 bg-white/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Action Items</p>
              {aiActionItems.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No extracted action items.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {aiActionItems.map((item, idx) => (
                    <li key={`${idx}-${item.text}`} className="flex items-start gap-2 text-sm text-slate-700">
                      <button
                        onClick={() => toggleActionItem(idx)}
                        disabled={!canEdit}
                        className="mt-0.5"
                      >
                        <CheckSquare size={16} strokeWidth={1.75} className={item.isCompleted ? 'text-sky-600' : 'text-slate-400'} />
                      </button>
                      <span className={item.isCompleted ? 'line-through text-slate-400' : ''}>{item.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </motion.aside>
    </div>
  )
}

export default NoteEditor