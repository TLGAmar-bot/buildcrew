import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArrowLeft,
  AtSign,
  ExternalLink,
  Hash,
  LockKeyhole,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errors'
import {
  appendMessageToCache,
  flattenMessagePages,
  queryKeys,
  removeMessageFromCache,
  unreadMaps,
  updateMessageInCache,
  useChannelMessages,
  useChannels,
  useDmMessages,
  useDmThreads,
  useUnreadSummary,
  useWorkspace,
  type DmThreadWithProfiles,
} from '../lib/queries'
import { callRpc, supabase } from '../lib/supabase'
import {
  cn,
  formatDayLabel,
  formatTime,
  relativeTime,
} from '../lib/utils'
import { isProjectAdmin } from '../lib/workflow'
import type {
  Channel,
  ChannelMessage,
  ChannelWithProject,
  DirectMessage,
  DmThread,
  Profile,
  Project,
} from '../types'
import {
  Avatar,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageLoader,
  Select,
  Spinner,
  Textarea,
} from '../components/ui'
import { ProjectMark } from '../components/ProjectMark'
import { useOnlineStatus } from '../components/PWAStatus'

// ---------------------------------------------------------------------------
// Shared types & helpers
// ---------------------------------------------------------------------------

type ChatMessage = {
  id: string
  authorId: string
  body: string
  createdAt: string
  editedAt: string | null
  deletedAt: string | null
}

type Person = { display_name: string; avatar_color: string }

function toChatMessage(message: ChannelMessage | DirectMessage): ChatMessage {
  if ('channel_id' in message) {
    return {
      id: message.id,
      authorId: message.author_id,
      body: message.body,
      createdAt: message.created_at,
      editedAt: message.edited_at,
      deletedAt: message.deleted_at,
    }
  }
  return {
    id: message.id,
    authorId: message.sender_id,
    body: message.body,
    createdAt: message.created_at,
    editedAt: message.edited_at,
    deletedAt: message.deleted_at,
  }
}

function dayKey(iso: string) {
  return new Date(iso).toDateString()
}

const iconButtonClass =
  'flex size-9 shrink-0 items-center justify-center rounded-xl text-stone-500 transition hover:bg-stone-100 hover:text-ink disabled:opacity-40'

// ---------------------------------------------------------------------------
// Message list (renders bubbles, editing, delete confirmation)
// ---------------------------------------------------------------------------

function MessageList({
  messages,
  currentUserId,
  resolveAuthor,
  onEditMessage,
  onDeleteMessage,
  loadOlder,
}: {
  messages: ChatMessage[]
  currentUserId: string
  resolveAuthor: (userId: string) => Person | null
  onEditMessage: (message: ChatMessage, body: string) => Promise<void>
  onDeleteMessage: (message: ChatMessage) => Promise<void>
  loadOlder?: ReactNode
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editBody, setEditBody] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null)
  const [deleting, setDeleting] = useState(false)

  const startEditing = (message: ChatMessage) => {
    setEditingId(message.id)
    setEditBody(message.body)
  }

  const cancelEditing = () => {
    if (savingEdit) return
    setEditingId(null)
    setEditBody('')
  }

  const saveEdit = async (message: ChatMessage) => {
    const body = editBody.trim()
    if (!body) {
      toast.error('Message cannot be empty.')
      return
    }
    if (savingEdit) return
    setSavingEdit(true)
    try {
      await onEditMessage(message, body)
      setEditingId(null)
      setEditBody('')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSavingEdit(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await onDeleteMessage(deleteTarget)
      setDeleteTarget(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      {loadOlder}
      <ul className="space-y-0">
        {messages.map((message, index) => {
          const previous = messages[index - 1]
          const dayChanged = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt)
          const gap = previous ? new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() : 0
          const sameRun = !!previous && !dayChanged && previous.authorId === message.authorId && gap < 5 * 60 * 1000
          const showHeader = !sameRun
          const own = message.authorId === currentUserId
          const deleted = !!message.deletedAt
          const editing = editingId === message.id
          const author = resolveAuthor(message.authorId)
          const authorName = author?.display_name ?? 'Former member'

          return (
            <Fragment key={message.id}>
              {dayChanged && (
                <li className="my-5 flex items-center gap-3 first:mt-1" aria-hidden="true">
                  <span className="h-px flex-1 bg-line" />
                  <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-bold text-stone-500">
                    {formatDayLabel(message.createdAt)}
                  </span>
                  <span className="h-px flex-1 bg-line" />
                </li>
              )}
              <li className={cn(showHeader ? 'mt-4' : 'mt-1')}>
                <div className={cn('flex items-start gap-2.5 sm:gap-3', own && 'flex-row-reverse')}>
                  {showHeader ? (
                    <Avatar
                      name={own ? 'You' : authorName}
                      color={own ? '#5140ec' : (author?.avatar_color ?? '#a8a29e')}
                      size="sm"
                      className="mt-5 ring-0"
                    />
                  ) : (
                    <span className="size-8 shrink-0" aria-hidden="true" />
                  )}

                  <div
                    className={cn(
                      'flex min-w-0 max-w-[86%] flex-col sm:max-w-[78%]',
                      own ? 'items-end' : 'items-start',
                    )}
                  >
                    {showHeader && (
                      <div className={cn('mb-1 flex items-baseline gap-2 px-1', own && 'flex-row-reverse')}>
                        <span className="text-[12px] font-bold text-ink">{own ? 'You' : authorName}</span>
                        <span className="text-[10px] font-medium text-stone-400">
                          {formatTime(message.createdAt)}
                        </span>
                      </div>
                    )}

                    {editing ? (
                      <div className="w-full min-w-[250px] max-w-full rounded-2xl border border-brand-200 bg-white p-2.5 shadow-sm sm:min-w-[340px]">
                        <textarea
                          value={editBody}
                          onChange={(e) => setEditBody(e.target.value)}
                          rows={3}
                          maxLength={4000}
                          autoFocus
                          aria-label="Edit message"
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              cancelEditing()
                            }
                            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                              event.preventDefault()
                              void saveEdit(message)
                            }
                          }}
                          className="w-full resize-none rounded-xl border border-line bg-white px-3 py-2 text-sm leading-relaxed text-ink focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                        />
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-medium text-stone-400">Esc to cancel</span>
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={cancelEditing}
                              disabled={savingEdit}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => void saveEdit(message)}
                              loading={savingEdit}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : deleted ? (
                      <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 px-3.5 py-2 text-[12px] italic text-stone-400">
                        This message was deleted.
                      </div>
                    ) : (
                      <div className="group flex items-center gap-1">
                        {own && (
                          <div className="flex items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => startEditing(message)}
                              className="flex size-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-ink"
                              aria-label="Edit message"
                              title="Edit message"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(message)}
                              className="flex size-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Delete message"
                              title="Delete message"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        )}
                        <div
                          className={cn(
                            'min-w-0 whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-left text-sm leading-relaxed',
                            own
                              ? 'rounded-tr-md bg-brand-600 text-white shadow-[0_8px_18px_-12px_rgba(81,64,236,0.9)]'
                              : 'rounded-tl-md bg-stone-100 text-ink',
                          )}
                        >
                          {message.body}
                          {message.editedAt && (
                            <span
                              className={cn(
                                'ml-2 inline-block align-baseline text-[10px] font-medium',
                                own ? 'text-white/60' : 'text-stone-400',
                              )}
                            >
                              (edited)
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            </Fragment>
          )
        })}
      </ul>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
        title="Delete this message?"
        description="It will be replaced with a “deleted” placeholder for everyone in the conversation. This can’t be undone."
        confirmLabel="Delete message"
        loading={deleting}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

function Composer({
  placeholder,
  onSend,
  hint,
}: {
  placeholder: string
  onSend: (body: string) => Promise<void>
  hint?: string
}) {
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const online = useOnlineStatus()

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 144)}px`
  }, [body])

  const submit = async () => {
    const text = body.trim()
    if (!text || sending || !online) return
    if (text.length > 4000) {
      toast.error('Message is too long (maximum 4000 characters).')
      return
    }
    setSending(true)
    try {
      await onSend(text)
      setBody('')
      requestAnimationFrame(() => textareaRef.current?.focus())
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <div className="shrink-0 border-t border-line bg-white px-3 py-3 sm:px-5">
      {!online && (
        <p className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          You’re offline. Reconnect to send messages.
        </p>
      )}
      <form onSubmit={onSubmit}>
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-stone-50/70 p-1.5 transition focus-within:border-brand-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
          <textarea
            ref={textareaRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={4000}
            disabled={!online || sending}
            placeholder={online ? placeholder : 'Reconnect to send a message'}
            aria-label={placeholder}
            className="max-h-36 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2.5 text-sm leading-relaxed text-ink outline-none placeholder:text-stone-400 disabled:cursor-not-allowed"
          />
          <Button
            type="submit"
            size="icon"
            className="size-10 rounded-xl"
            disabled={!online || !body.trim()}
            loading={sending}
            aria-label="Send message"
          >
            {!sending && <Send className="size-4" />}
          </Button>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3 px-1 text-[10px] font-medium text-stone-400">
          <span className="truncate">{hint ?? 'Enter to send · Shift + Enter for a new line'}</span>
          {body.length > 3600 && <span className="shrink-0">{body.length}/4000</span>}
        </div>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Scroll + read-state helpers
// ---------------------------------------------------------------------------

function useStickyScroll(dependency: number) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  useEffect(() => {
    const el = scrollRef.current
    if (!el || !stickRef.current) return
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [dependency])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 150
  }

  return { scrollRef, stickRef, onScroll }
}

function ThreadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
        <MessageCircle className="size-5" />
      </div>
      <p className="mt-3 text-sm font-bold text-ink">We couldn’t load this conversation</p>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">{message}</p>
      <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

function ThreadEmpty({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-card">
        <MessageCircle className="size-6" />
      </div>
      <p className="mt-4 text-base font-extrabold text-ink">{title}</p>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
    </div>
  )
}

function LoadOlderButton({
  hasOlder,
  loading,
  onClick,
}: {
  hasOlder: boolean
  loading: boolean
  onClick: () => void
}) {
  if (!hasOlder) return null
  return (
    <div className="mb-4 flex justify-center">
      <Button size="sm" variant="secondary" onClick={onClick} loading={loading}>
        {!loading && <MessageCircle className="size-3.5" />}
        {loading ? 'Loading earlier messages…' : 'Load earlier messages'}
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Channel thread
// ---------------------------------------------------------------------------

function ChannelThread({
  channel,
  currentUserId,
  profileMap,
  isAdmin,
  onBack,
  onEditChannel,
  onArchiveChannel,
}: {
  channel: ChannelWithProject
  currentUserId: string
  profileMap: Record<string, Profile>
  isAdmin: boolean
  onBack: () => void
  onEditChannel: (channel: ChannelWithProject) => void
  onArchiveChannel: (channel: ChannelWithProject) => void
}) {
  const qc = useQueryClient()
  const channelId = channel.id
  const cacheKey = queryKeys.channelMessages(channelId)
  const query = useChannelMessages(channelId)
  const messages = useMemo(
    () => flattenMessagePages(query.data?.pages).map(toChatMessage),
    [query.data],
  )
  const { scrollRef, stickRef, onScroll } = useStickyScroll(messages.length)

  // Live inserts / edits / deletes for the open channel.
  useEffect(() => {
    const realtime = supabase
      .channel(`chat-channel-${channelId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'channel_messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          appendMessageToCache<ChannelMessage>(qc, cacheKey, payload.new as ChannelMessage)
          void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'channel_messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          updateMessageInCache<ChannelMessage>(qc, cacheKey, payload.new as ChannelMessage)
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'channel_messages', filter: `channel_id=eq.${channelId}` },
        (payload) => {
          const old = payload.old as Partial<ChannelMessage>
          if (old?.id) removeMessageFromCache(qc, cacheKey, old.id)
          else void qc.invalidateQueries({ queryKey: cacheKey })
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(realtime)
    }
  }, [channelId, cacheKey, qc])

  // Mark the channel as read whenever the visible message set changes, and
  // when the tab regains focus.
  useEffect(() => {
    let cancelled = false
    const mark = async () => {
      try {
        await callRpc('mark_channel_read', { p_channel_id: channelId })
        if (!cancelled) void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
      } catch {
        // Read receipts are best-effort; never block the conversation on them.
      }
    }
    void mark()
    const onFocus = () => {
      if (document.visibilityState === 'visible') void mark()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [channelId, messages.length, qc])

  const handleSend = async (text: string) => {
    stickRef.current = true
    const message = await callRpc<ChannelMessage>('send_channel_message', {
      p_channel_id: channelId,
      p_body: text,
    })
    if (query.data) appendMessageToCache<ChannelMessage>(qc, cacheKey, message)
    else void query.refetch()
  }

  const handleEditMessage = async (message: ChatMessage, body: string) => {
    const updated = await callRpc<ChannelMessage>('edit_channel_message', {
      p_message_id: message.id,
      p_body: body,
    })
    updateMessageInCache<ChannelMessage>(qc, cacheKey, updated)
  }

  const handleDeleteMessage = async (message: ChatMessage) => {
    await callRpc('delete_channel_message', { p_message_id: message.id })
    updateMessageInCache<ChannelMessage>(qc, cacheKey, {
      id: message.id,
      body: '',
      deleted_at: new Date().toISOString(),
      edited_at: null,
    })
  }

  const loadOlder = async () => {
    const el = scrollRef.current
    const before = el?.scrollHeight ?? 0
    try {
      await query.fetchNextPage()
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - before
      })
    } catch (err) {
      toast.error(errorMessage(err, 'We couldn’t load earlier messages.'))
    }
  }

  const projectName = channel.project?.name ?? 'Project'
  const projectColor = channel.project?.color ?? '#6b5af6'

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-line bg-white px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button type="button" onClick={onBack} className={cn(iconButtonClass, '-ml-1 lg:hidden')} aria-label="Back to conversations">
            <ArrowLeft className="size-5" />
          </button>
          <ProjectMark name={projectName} color={projectColor} size="sm" className="hidden sm:inline-flex" />
          <div className="min-w-0">
            <h2 className="flex min-w-0 items-center gap-0.5 text-[15px] font-extrabold text-ink">
              <Hash className="size-4 shrink-0 text-stone-400" />
              <span className="truncate">{channel.name}</span>
            </h2>
            <p className="truncate text-[11px] font-medium text-muted">
              {projectName}
              {channel.topic ? ` · ${channel.topic}` : ' · Project channel'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Link
            to={`/projects/${channel.project_id}`}
            className={iconButtonClass}
            aria-label="Open project"
            title="Open project"
          >
            <ExternalLink className="size-4" />
          </Link>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => onEditChannel(channel)}
                className={iconButtonClass}
                aria-label="Edit channel"
                title="Edit channel"
              >
                <Pencil className="size-4" />
              </button>
              {!channel.is_default && (
                <button
                  type="button"
                  onClick={() => onArchiveChannel(channel)}
                  className={cn(iconButtonClass, 'hover:bg-rose-50 hover:text-rose-600')}
                  aria-label="Archive channel"
                  title="Archive channel"
                >
                  <Archive className="size-4" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col bg-paper/50">
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6"
        >
          {query.isLoading ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted">
              <Spinner /> Loading messages…
            </div>
          ) : query.isError ? (
            <ThreadError
              message={errorMessage(query.error, 'Check your connection and try again.')}
              onRetry={() => void query.refetch()}
            />
          ) : messages.length === 0 ? (
            <ThreadEmpty
              title={`Welcome to #${channel.name}`}
              description={
                channel.topic
                  ? `${channel.topic} — this is the start of the channel. Say hello or share an update.`
                  : `This is the start of #${channel.name} in ${projectName}. Say hello or share an update with your crew.`
              }
            />
          ) : (
            <MessageList
              messages={messages}
              currentUserId={currentUserId}
              resolveAuthor={(id) => profileMap[id] ?? null}
              onEditMessage={handleEditMessage}
              onDeleteMessage={handleDeleteMessage}
              loadOlder={
                <LoadOlderButton
                  hasOlder={!!query.hasNextPage}
                  loading={query.isFetchingNextPage}
                  onClick={() => void loadOlder()}
                />
              }
            />
          )}
        </div>
        <Composer
          key={channelId}
          placeholder={`Message #${channel.name}`}
          hint={`Everyone in ${projectName} can see this channel · Enter to send`}
          onSend={handleSend}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Direct message thread
// ---------------------------------------------------------------------------

function DmThreadView({
  thread,
  currentUserId,
  onBack,
}: {
  thread: DmThreadWithProfiles
  currentUserId: string
  onBack: () => void
}) {
  const qc = useQueryClient()
  const threadId = thread.id
  const cacheKey = queryKeys.dmMessages(threadId)
  const query = useDmMessages(threadId)
  const messages = useMemo(
    () => flattenMessagePages(query.data?.pages).map(toChatMessage),
    [query.data],
  )
  const { scrollRef, stickRef, onScroll } = useStickyScroll(messages.length)

  const otherProfile = thread.user_a === currentUserId ? thread.user_b_profile : thread.user_a_profile
  const otherName = otherProfile?.display_name ?? 'Former teammate'
  const otherColor = otherProfile?.avatar_color ?? '#a8a29e'

  const resolveAuthor = (id: string): Person | null => {
    if (id === thread.user_a && thread.user_a_profile) return thread.user_a_profile
    if (id === thread.user_b && thread.user_b_profile) return thread.user_b_profile
    return null
  }

  useEffect(() => {
    const realtime = supabase
      .channel(`chat-dm-${threadId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `thread_id=eq.${threadId}` },
        (payload) => {
          appendMessageToCache<DirectMessage>(qc, cacheKey, payload.new as DirectMessage)
          void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
          void qc.invalidateQueries({ queryKey: queryKeys.dmThreads })
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `thread_id=eq.${threadId}` },
        (payload) => {
          updateMessageInCache<DirectMessage>(qc, cacheKey, payload.new as DirectMessage)
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'direct_messages', filter: `thread_id=eq.${threadId}` },
        (payload) => {
          const old = payload.old as Partial<DirectMessage>
          if (old?.id) removeMessageFromCache(qc, cacheKey, old.id)
          else void qc.invalidateQueries({ queryKey: cacheKey })
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(realtime)
    }
  }, [threadId, cacheKey, qc])

  useEffect(() => {
    let cancelled = false
    const mark = async () => {
      try {
        await callRpc('mark_dm_read', { p_thread_id: threadId })
        if (!cancelled) void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
      } catch {
        // Best-effort read receipt.
      }
    }
    void mark()
    const onFocus = () => {
      if (document.visibilityState === 'visible') void mark()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [threadId, messages.length, qc])

  const handleSend = async (text: string) => {
    stickRef.current = true
    const message = await callRpc<DirectMessage>('send_direct_message', {
      p_thread_id: threadId,
      p_body: text,
    })
    if (query.data) appendMessageToCache<DirectMessage>(qc, cacheKey, message)
    else void query.refetch()
    void qc.invalidateQueries({ queryKey: queryKeys.dmThreads })
  }

  const handleEditMessage = async (message: ChatMessage, body: string) => {
    const updated = await callRpc<DirectMessage>('edit_direct_message', {
      p_message_id: message.id,
      p_body: body,
    })
    updateMessageInCache<DirectMessage>(qc, cacheKey, updated)
  }

  const handleDeleteMessage = async (message: ChatMessage) => {
    await callRpc('delete_direct_message', { p_message_id: message.id })
    updateMessageInCache<DirectMessage>(qc, cacheKey, {
      id: message.id,
      body: '',
      deleted_at: new Date().toISOString(),
      edited_at: null,
    })
  }

  const loadOlder = async () => {
    const el = scrollRef.current
    const before = el?.scrollHeight ?? 0
    try {
      await query.fetchNextPage()
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - before
      })
    } catch (err) {
      toast.error(errorMessage(err, 'We couldn’t load earlier messages.'))
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-line bg-white px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button type="button" onClick={onBack} className={cn(iconButtonClass, '-ml-1 lg:hidden')} aria-label="Back to conversations">
            <ArrowLeft className="size-5" />
          </button>
          <Avatar name={otherName} color={otherColor} size="sm" className="ring-0" />
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-extrabold text-ink">{otherName}</h2>
            <p className="truncate text-[11px] font-medium text-muted">Direct message · only you two can see this</p>
          </div>
        </div>
        <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-line bg-stone-50 px-2.5 py-1 text-[10px] font-bold text-stone-500 sm:inline-flex">
          <LockKeyhole className="size-3" /> Private
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col bg-paper/50">
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6"
        >
          {query.isLoading ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted">
              <Spinner /> Loading messages…
            </div>
          ) : query.isError ? (
            <ThreadError
              message={errorMessage(query.error, 'Check your connection and try again.')}
              onRetry={() => void query.refetch()}
            />
          ) : messages.length === 0 ? (
            <ThreadEmpty
              title={`Start chatting with ${otherName}`}
              description="Direct messages are private between the two of you. Say hello or follow up on something from your projects."
            />
          ) : (
            <MessageList
              messages={messages}
              currentUserId={currentUserId}
              resolveAuthor={resolveAuthor}
              onEditMessage={handleEditMessage}
              onDeleteMessage={handleDeleteMessage}
              loadOlder={
                <LoadOlderButton
                  hasOlder={!!query.hasNextPage}
                  loading={query.isFetchingNextPage}
                  onClick={() => void loadOlder()}
                />
              }
            />
          )}
        </div>
        <Composer
          key={threadId}
          placeholder={`Message ${otherName}`}
          hint="Direct messages are private · Enter to send"
          onSend={handleSend}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// New DM modal
// ---------------------------------------------------------------------------

type Teammate = {
  id: string
  display_name: string
  avatar_color: string
  sharedProjects: string[]
}

function NewDmModal({
  open,
  onClose,
  teammates,
  onPick,
}: {
  open: boolean
  onClose: () => void
  teammates: Teammate[]
  onPick: (userId: string) => Promise<void>
}) {
  const [search, setSearch] = useState('')
  const [startingId, setStartingId] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setSearch('')
      setStartingId(null)
    }
  }, [open])

  const query = search.trim().toLowerCase()
  const visible = query
    ? teammates.filter(
        (t) =>
          t.display_name.toLowerCase().includes(query) ||
          t.sharedProjects.some((p) => p.toLowerCase().includes(query)),
      )
    : teammates

  const pick = async (id: string) => {
    if (startingId) return
    setStartingId(id)
    try {
      await onPick(id)
      onClose()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setStartingId(null)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!startingId) onClose()
      }}
      title="New direct message"
      description="Pick a teammate you share a project with. DMs are only visible to the two of you."
      size="sm"
    >
      {teammates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 px-4 py-8 text-center">
          <Users className="mx-auto size-6 text-stone-400" />
          <p className="mt-3 text-sm font-bold text-ink">No teammates yet</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Invite someone to one of your projects first. You’ll be able to DM them once they’ve joined.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {teammates.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search teammates…"
                aria-label="Search teammates"
                className="h-10 pl-9"
              />
            </div>
          )}
          {visible.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No teammates match “{search.trim()}”.</p>
          ) : (
            <ul className="scrollbar-slim -mx-1 max-h-80 space-y-1 overflow-y-auto overscroll-contain px-1">
              {visible.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    onClick={() => void pick(person.id)}
                    disabled={!!startingId}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-brand-50/70 disabled:opacity-60"
                  >
                    <Avatar name={person.display_name} color={person.avatar_color} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink">{person.display_name}</span>
                      <span className="block truncate text-[11px] font-medium text-muted">
                        {person.sharedProjects.length > 0
                          ? `Shared: ${person.sharedProjects.join(', ')}`
                          : 'Teammate'}
                      </span>
                    </span>
                    {startingId === person.id ? (
                      <Spinner className="size-4 text-brand-600" />
                    ) : (
                      <AtSign className="size-4 text-stone-300" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Channel create / edit modal
// ---------------------------------------------------------------------------

function ChannelFormModal({
  open,
  onClose,
  channel,
  adminProjects,
  initialProjectId,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  channel: ChannelWithProject | null
  adminProjects: Project[]
  initialProjectId: string | null
  onSaved: (channel: Channel) => void
}) {
  const qc = useQueryClient()
  const [projectId, setProjectId] = useState('')
  const [name, setName] = useState('')
  const [topic, setTopic] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const fallbackProject = adminProjects[0]?.id ?? ''
    const preferred =
      initialProjectId && adminProjects.some((p) => p.id === initialProjectId)
        ? initialProjectId
        : fallbackProject
    setProjectId(channel?.project_id ?? preferred)
    setName(channel?.name ?? '')
    setTopic(channel?.topic ?? '')
    setError(null)
    setSaving(false)
  }, [open, channel, adminProjects, initialProjectId])

  const editing = !!channel

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setError(null)
    if (!editing && !projectId) {
      setError('Choose a project for this channel.')
      return
    }
    if (!name.trim()) {
      setError('Give the channel a name, like “design-review”.')
      return
    }
    setSaving(true)
    try {
      let saved: Channel
      if (editing && channel) {
        saved = await callRpc<Channel>('update_channel', {
          p_channel_id: channel.id,
          p_name: channel.is_default ? channel.name : name.trim(),
          p_topic: topic.trim(),
        })
        toast.success('Channel updated')
      } else {
        saved = await callRpc<Channel>('create_channel', {
          p_project_id: projectId,
          p_name: name.trim(),
          p_topic: topic.trim(),
        })
        toast.success(`#${saved.name} created`)
      }
      await qc.invalidateQueries({ queryKey: queryKeys.channels })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose()
      }}
      title={editing ? `Edit #${channel?.name ?? ''}` : 'Create a channel'}
      description={
        editing
          ? 'Update the channel name or topic. Everyone in the project can see it.'
          : 'Channels are shared by everyone in a project. Names are lowercase with dashes.'
      }
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="channel-form" loading={saving}>
            {editing ? 'Save changes' : 'Create channel'}
          </Button>
        </>
      }
    >
      <form id="channel-form" onSubmit={onSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
          >
            {error}
          </div>
        )}

        {!editing && (
          <Field label="Project" htmlFor="channel-project">
            <Select
              id="channel-project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              disabled={saving}
            >
              {adminProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field
          label="Channel name"
          htmlFor="channel-name"
          hint={
            editing && channel?.is_default
              ? 'The default channel can’t be renamed, but you can update its topic.'
              : 'People will see it as #channel-name. Letters, numbers, and dashes work best.'
          }
        >
          <div className="relative">
            <Hash className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
            <Input
              id="channel-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. design-review"
              maxLength={40}
              disabled={(editing && channel?.is_default) || saving}
              className="pl-9"
              required={!editing}
            />
          </div>
        </Field>

        <Field label="Topic" htmlFor="channel-topic" optional hint="A short line about what belongs in this channel.">
          <Textarea
            id="channel-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="What is this channel for?"
            maxLength={160}
            className="min-h-20"
            disabled={saving}
          />
        </Field>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Chat page
// ---------------------------------------------------------------------------

export function ChatPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()

  const workspaceQuery = useWorkspace()
  const channelsQuery = useChannels()
  const dmThreadsQuery = useDmThreads()
  const unreadQuery = useUnreadSummary()

  const [search, setSearch] = useState('')
  const [newDmOpen, setNewDmOpen] = useState(false)
  const [channelModal, setChannelModal] = useState<{ mode: 'create' | 'edit'; channel: ChannelWithProject | null } | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<ChannelWithProject | null>(null)
  const [archiving, setArchiving] = useState(false)

  const channelId = params.get('channel')
  const dmId = params.get('dm')
  const projectParam = params.get('project')

  const workspace = workspaceQuery.data
  const projects = workspace?.projects ?? []
  const channels = channelsQuery.data ?? []
  const threads = dmThreadsQuery.data ?? []

  const activeDm = dmId ? (threads.find((t) => t.id === dmId) ?? null) : null
  const activeChannel = !activeDm && channelId ? (channels.find((c) => c.id === channelId) ?? null) : null
  const activeKey = activeDm ? `dm:${activeDm.id}` : activeChannel ? `channel:${activeChannel.id}` : null

  // `?project=` links (e.g. from a project) open that project's default channel.
  useEffect(() => {
    if (channelId || dmId || !projectParam || !channelsQuery.data) return
    const projectChannels = channelsQuery.data.filter((c) => c.project_id === projectParam)
    if (projectChannels.length === 0) return
    const preferred = projectChannels.find((c) => c.is_default) ?? projectChannels[0]
    setParams(new URLSearchParams({ channel: preferred.id }), { replace: true })
  }, [channelId, dmId, projectParam, channelsQuery.data, setParams])

  const unread = unreadMaps(unreadQuery.data)

  const profileMap = workspace?.profiles ?? {}

  const dmOther = (thread: DmThreadWithProfiles) => {
    if (!user) return { id: '', display_name: 'Teammate', avatar_color: '#a8a29e' }
    const id = thread.user_a === user.id ? thread.user_b : thread.user_a
    const profile = thread.user_a === user.id ? thread.user_b_profile : thread.user_a_profile
    return {
      id,
      display_name: profile?.display_name ?? 'Former teammate',
      avatar_color: profile?.avatar_color ?? '#a8a29e',
    }
  }

  const adminProjects = useMemo(() => {
    if (!workspace || !user) return []
    return workspace.projects.filter((project) => isProjectAdmin(workspace.members, project.id, user.id))
  }, [workspace, user])

  const teammates = useMemo<Teammate[]>(() => {
    if (!workspace || !user) return []
    const projectMap = new Map(workspace.projects.map((p) => [p.id, p]))
    const map = new Map<string, Teammate>()
    for (const member of workspace.members) {
      if (member.user_id === user.id) continue
      const profile = member.profile ?? workspace.profiles[member.user_id]
      if (!profile) continue
      const project = projectMap.get(member.project_id)
      const existing =
        map.get(member.user_id) ??
        ({
          id: member.user_id,
          display_name: profile.display_name,
          avatar_color: profile.avatar_color,
          sharedProjects: [],
        } satisfies Teammate)
      if (project && !existing.sharedProjects.includes(project.name)) existing.sharedProjects.push(project.name)
      map.set(member.user_id, existing)
    }
    return [...map.values()].sort((a, b) => a.display_name.localeCompare(b.display_name))
  }, [workspace, user])

  const openChannel = (id: string) => {
    setParams(new URLSearchParams({ channel: id }))
  }

  const openDm = (id: string) => {
    setParams(new URLSearchParams({ dm: id }))
  }

  const backToList = () => {
    setParams(new URLSearchParams())
  }

  const handleStartDm = async (otherUserId: string) => {
    const thread = await callRpc<DmThread>('start_dm', { p_other_user_id: otherUserId })
    await qc.invalidateQueries({ queryKey: queryKeys.dmThreads })
    openDm(thread.id)
  }

  const handleArchive = async () => {
    if (!archiveTarget || archiving) return
    setArchiving(true)
    try {
      await callRpc('archive_channel', { p_channel_id: archiveTarget.id })
      toast.success(`#${archiveTarget.name} was archived`)
      await qc.invalidateQueries({ queryKey: queryKeys.channels })
      if (activeChannel?.id === archiveTarget.id) setParams(new URLSearchParams())
      setArchiveTarget(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setArchiving(false)
    }
  }

  const handleChannelSaved = (saved: Channel) => {
    if (channelModal?.mode === 'create') openChannel(saved.id)
  }

  if (workspaceQuery.isLoading) return <PageLoader label="Opening chat…" />

  if (workspaceQuery.isError) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-xl font-extrabold text-ink">We couldn’t open chat</h1>
        <p className="mt-2 text-sm text-muted">{errorMessage(workspaceQuery.error)}</p>
        <Button className="mt-5" onClick={() => void workspaceQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (!workspace || !user) return null

  const filter = search.trim().toLowerCase()
  const visibleDms = threads.filter((thread) => {
    if (!filter) return true
    return dmOther(thread).display_name.toLowerCase().includes(filter)
  })
  const channelGroups = projects
    .map((project) => ({
      project,
      channels: channels.filter((channel) => {
        if (channel.project_id !== project.id) return false
        if (!filter) return true
        return (
          channel.name.toLowerCase().includes(filter) ||
          channel.topic.toLowerCase().includes(filter) ||
          project.name.toLowerCase().includes(filter)
        )
      }),
    }))
    .filter((group) => group.channels.length > 0)
  const nothingMatches = filter && visibleDms.length === 0 && channelGroups.length === 0

  const initialChannelProject =
    activeChannel?.project_id ??
    (projectParam && adminProjects.some((p) => p.id === projectParam) ? projectParam : null)

  return (
    <div className="animate-fade-up">
      <div className="flex h-[calc(100svh_-_200px_-_env(safe-area-inset-bottom,0px))] min-h-[500px] overflow-hidden rounded-3xl border border-line bg-white shadow-card lg:h-[calc(100svh_-_144px)]">
        {/* Conversation list */}
        <aside
          className={cn(
            'h-full min-h-0 w-full flex-col lg:flex lg:w-[320px] lg:shrink-0 lg:border-r lg:border-line xl:w-[352px]',
            activeKey ? 'hidden' : 'flex',
          )}
          aria-label="Conversations"
        >
          <div className="shrink-0 border-b border-line px-4 pb-3.5 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-[22px] font-extrabold leading-tight tracking-[-0.035em] text-ink">Chat</h1>
                <p className="mt-0.5 text-[11px] font-medium text-muted">Project channels & direct messages</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewDmOpen(true)}
                  className="flex size-9 items-center justify-center rounded-xl border border-line bg-white text-stone-600 shadow-[0_1px_2px_rgba(27,25,23,0.04)] transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
                  aria-label="New direct message"
                  title="New direct message"
                >
                  <MessageSquarePlus className="size-[18px]" />
                </button>
                {adminProjects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setChannelModal({ mode: 'create', channel: null })}
                    className="flex size-9 items-center justify-center rounded-xl border border-line bg-white text-stone-600 shadow-[0_1px_2px_rgba(27,25,23,0.04)] transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
                    aria-label="New channel"
                    title="New channel"
                  >
                    <Plus className="size-[18px]" />
                  </button>
                )}
              </div>
            </div>

            <div className="relative mt-3.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a channel or person…"
                aria-label="Find a conversation"
                className="h-10 rounded-xl bg-stone-50/70 pl-9 text-[13px]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-4">
            {nothingMatches ? (
              <div className="px-4 py-10 text-center">
                <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
                  <Search className="size-5" />
                </div>
                <p className="mt-3 text-sm font-bold text-ink">No conversations found</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Nothing matches “{search.trim()}”. Try a channel name, project, or teammate.
                </p>
                <Button size="sm" variant="secondary" className="mt-4" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              </div>
            ) : (
              <>
                {/* Direct messages */}
                <section aria-label="Direct messages">
                  <div className="flex items-center justify-between px-2 pb-1.5">
                    <h2 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-stone-400">
                      Direct messages
                    </h2>
                    {threads.length > 0 && (
                      <span className="text-[10px] font-bold text-stone-300">{threads.length}</span>
                    )}
                  </div>
                  {dmThreadsQuery.isLoading ? (
                    <div className="space-y-2 px-2 py-1.5">
                      {[0, 1].map((i) => (
                        <div key={i} className="flex items-center gap-3">
                          <div className="size-8 animate-pulse rounded-full bg-stone-100" />
                          <div className="h-3.5 flex-1 animate-pulse rounded bg-stone-100" />
                        </div>
                      ))}
                    </div>
                  ) : dmThreadsQuery.isError ? (
                    <p className="px-2 py-2 text-xs text-muted">
                      Direct messages couldn’t be loaded.{' '}
                      <button
                        type="button"
                        onClick={() => void dmThreadsQuery.refetch()}
                        className="font-bold text-brand-600 hover:underline"
                      >
                        Retry
                      </button>
                    </p>
                  ) : visibleDms.length === 0 ? (
                    <p className="px-2 py-1.5 text-xs leading-relaxed text-muted">
                      {threads.length === 0
                        ? 'No direct messages yet. Start one with a teammate.'
                        : 'No direct messages match your search.'}
                    </p>
                  ) : (
                    <div className="space-y-0.5">
                      {visibleDms.map((thread) => {
                        const other = dmOther(thread)
                        const active = activeDm?.id === thread.id
                        const count = unread.dms[thread.id] ?? 0
                        return (
                          <button
                            key={thread.id}
                            type="button"
                            onClick={() => openDm(thread.id)}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition',
                              active ? 'bg-brand-50' : 'hover:bg-stone-50',
                            )}
                          >
                            <Avatar name={other.display_name} color={other.avatar_color} size="sm" className="ring-0" />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-baseline justify-between gap-2">
                                <span
                                  className={cn(
                                    'truncate text-[13px] font-bold',
                                    active ? 'text-brand-800' : 'text-ink',
                                  )}
                                >
                                  {other.display_name}
                                </span>
                                <span className="shrink-0 text-[10px] font-medium text-stone-400">
                                  {relativeTime(thread.last_message_at)}
                                </span>
                              </span>
                              <span className="mt-0.5 flex items-center justify-between gap-2">
                                <span className="truncate text-[11px] font-medium text-muted">Direct message</span>
                                {count > 0 && (
                                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[10px] font-extrabold text-white">
                                    {count > 99 ? '99+' : count}
                                  </span>
                                )}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </section>

                {/* Project channels */}
                <section aria-label="Project channels" className="mt-6">
                  {channelsQuery.isLoading ? (
                    <div className="space-y-3 px-2">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2">
                          <div className="h-2.5 w-24 animate-pulse rounded bg-stone-100" />
                          <div className="h-8 animate-pulse rounded-xl bg-stone-100" />
                        </div>
                      ))}
                    </div>
                  ) : channelsQuery.isError ? (
                    <p className="px-2 text-xs text-muted">
                      Channels couldn’t be loaded.{' '}
                      <button
                        type="button"
                        onClick={() => void channelsQuery.refetch()}
                        className="font-bold text-brand-600 hover:underline"
                      >
                        Retry
                      </button>
                    </p>
                  ) : projects.length === 0 ? (
                    <div className="mx-1 rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 px-4 py-5 text-center">
                      <p className="text-xs font-semibold leading-relaxed text-muted">
                        Project channels appear here once you create or join a project.
                      </p>
                    </div>
                  ) : channelGroups.length === 0 ? (
                    <p className="px-2 text-xs leading-relaxed text-muted">
                      {filter ? 'No channels match your search.' : 'No channels yet.'}
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {channelGroups.map(({ project, channels: projectChannels }) => (
                        <div key={project.id}>
                          <Link
                            to={`/projects/${project.id}`}
                            className="flex items-center gap-2 rounded-lg px-2 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-stone-400 transition hover:text-ink"
                            title={`Open ${project.name}`}
                          >
                            <span
                              className="size-2.5 shrink-0 rounded-[3px]"
                              style={{ backgroundColor: project.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{project.name}</span>
                          </Link>
                          <div className="space-y-0.5">
                            {projectChannels.map((channel) => {
                              const active = activeChannel?.id === channel.id
                              const count = unread.channels[channel.id] ?? 0
                              return (
                                <button
                                  key={channel.id}
                                  type="button"
                                  onClick={() => openChannel(channel.id)}
                                  aria-current={active ? 'page' : undefined}
                                  className={cn(
                                    'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition',
                                    active ? 'bg-brand-50' : 'hover:bg-stone-50',
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'flex size-7 shrink-0 items-center justify-center rounded-lg',
                                      active ? 'bg-white text-brand-600 shadow-sm' : 'bg-stone-100 text-stone-500',
                                    )}
                                  >
                                    <Hash className="size-3.5" />
                                  </span>
                                  <span
                                    className={cn(
                                      'min-w-0 flex-1 truncate text-[13px] font-semibold',
                                      active ? 'font-bold text-brand-800' : 'text-stone-700',
                                    )}
                                  >
                                    {channel.name}
                                  </span>
                                  {channel.is_default && (
                                    <span className="hidden shrink-0 rounded-full bg-stone-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-stone-400 lg:inline">
                                      default
                                    </span>
                                  )}
                                  {count > 0 && (
                                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[10px] font-extrabold text-white">
                                      {count > 99 ? '99+' : count}
                                    </span>
                                  )}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </aside>

        {/* Active conversation / placeholder */}
        <main
          className={cn(
            'h-full min-h-0 min-w-0 flex-1 flex-col',
            activeKey ? 'flex' : 'hidden lg:flex',
          )}
        >
          {activeDm ? (
            <DmThreadView key={activeDm.id} thread={activeDm} currentUserId={user.id} onBack={backToList} />
          ) : activeChannel ? (
            <ChannelThread
              key={activeChannel.id}
              channel={activeChannel}
              currentUserId={user.id}
              profileMap={profileMap}
              isAdmin={isProjectAdmin(workspace.members, activeChannel.project_id, user.id)}
              onBack={backToList}
              onEditChannel={(channel) => setChannelModal({ mode: 'edit', channel })}
              onArchiveChannel={(channel) => setArchiveTarget(channel)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center bg-paper/50 px-6 text-center">
              <div className="flex size-16 items-center justify-center rounded-3xl bg-white text-brand-600 shadow-card">
                <MessageSquare className="size-7" />
              </div>
              <h2 className="mt-5 text-xl font-extrabold tracking-[-0.025em] text-ink">Pick up a conversation</h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
                Choose a project channel or a direct message from the list. New messages show up live for everyone in
                the conversation.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setNewDmOpen(true)}>
                  <MessageSquarePlus className="size-3.5" /> New message
                </Button>
                {adminProjects.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setChannelModal({ mode: 'create', channel: null })}
                  >
                    <Plus className="size-3.5" /> New channel
                  </Button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <NewDmModal
        open={newDmOpen}
        onClose={() => setNewDmOpen(false)}
        teammates={teammates}
        onPick={handleStartDm}
      />

      <ChannelFormModal
        open={!!channelModal}
        onClose={() => setChannelModal(null)}
        channel={channelModal?.mode === 'edit' ? channelModal.channel : null}
        adminProjects={adminProjects}
        initialProjectId={initialChannelProject}
        onSaved={handleChannelSaved}
      />

      <ConfirmDialog
        open={!!archiveTarget}
        onClose={() => {
          if (!archiving) setArchiveTarget(null)
        }}
        onConfirm={() => void handleArchive()}
        title={`Archive #${archiveTarget?.name ?? ''}?`}
        description={
          <>
            The channel becomes read-only and disappears from the conversation list. Its history stays in the
            database, and nobody can post new messages there. This can’t be undone from the app.
          </>
        }
        confirmLabel="Archive channel"
        loading={archiving}
      />
    </div>
  )
}
