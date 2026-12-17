import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  CalendarDays,
  CircleCheck,
  Clock,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errors'
import { queryKeys, useTaskComments, useTaskEvents } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import {
  cn,
  dueToneClass,
  firstName,
  formatDateTime,
  formatShortDate,
  getDueInfo,
  relativeTime,
} from '../lib/utils'
import {
  canConfirmTask,
  canDeleteTask,
  canEditTask,
  canReopenTask,
  canStartTask,
  EVENT_LABELS,
  isProjectAdmin,
  PRIORITY_META,
  STATUS_META,
} from '../lib/workflow'
import type { Profile, Project, ProjectMember, Task, TaskComment, TaskEvent, TaskEventType } from '../types'
import { Avatar, Button, ConfirmDialog, Spinner } from './ui'

const eventVisual: Record<TaskEventType, { icon: typeof Plus; tone: string }> = {
  created: { icon: Plus, tone: 'bg-stone-100 text-stone-600' },
  assigned: { icon: UserRound, tone: 'bg-brand-50 text-brand-600' },
  started: { icon: Play, tone: 'bg-sky-50 text-sky-700' },
  submitted: { icon: Send, tone: 'bg-amber-50 text-amber-700' },
  confirmed: { icon: CircleCheck, tone: 'bg-emerald-50 text-emerald-700' },
  rejected: { icon: RotateCcw, tone: 'bg-rose-50 text-rose-600' },
  reopened: { icon: RotateCcw, tone: 'bg-sky-50 text-sky-700' },
}

function ActionPanel({
  tone,
  icon,
  title,
  children,
}: {
  tone: 'brand' | 'amber' | 'emerald' | 'neutral' | 'rose'
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  const tones = {
    brand: 'border-brand-200 bg-brand-50/70',
    amber: 'border-amber-200 bg-amber-50/70',
    emerald: 'border-emerald-200 bg-emerald-50/70',
    neutral: 'border-line bg-stone-50',
    rose: 'border-rose-200 bg-rose-50/70',
  }
  const iconTones = {
    brand: 'bg-white text-brand-600',
    amber: 'bg-white text-amber-700',
    emerald: 'bg-white text-emerald-700',
    neutral: 'bg-white text-stone-500',
    rose: 'bg-white text-rose-600',
  }
  return (
    <section className={cn('rounded-2xl border p-4', tones[tone])}>
      <div className="flex items-start gap-3">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl shadow-sm', iconTones[tone])}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold text-ink">{title}</h3>
          <div className="mt-1 text-[13px] leading-relaxed text-muted">{children}</div>
        </div>
      </div>
    </section>
  )
}

export function TaskDrawer({
  task,
  project,
  members,
  profiles,
  onClose,
  onEdit,
}: {
  task: Task | null
  project: Project
  members: ProjectMember[]
  profiles: Record<string, Profile>
  onClose: () => void
  onEdit: (task: Task) => void
}) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const panelRef = useRef<HTMLElement>(null)
  const taskId = task?.id ?? null

  const eventsQuery = useTaskEvents(taskId)
  const commentsQuery = useTaskComments(taskId)

  const [actionMode, setActionMode] = useState<'submit' | 'reject' | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false)
  const [commentBody, setCommentBody] = useState('')
  const [commentError, setCommentError] = useState<string | null>(null)
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editCommentBody, setEditCommentBody] = useState('')
  const [commentBusy, setCommentBusy] = useState<string | null>(null)
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<TaskComment | null>(null)

  const projectMembers = useMemo(() => members.filter((m) => m.project_id === project.id), [members, project.id])

  const person = (id: string | null | undefined): Profile | null => {
    if (!id) return null
    return projectMembers.find((m) => m.user_id === id)?.profile ?? profiles[id] ?? null
  }

  // Reset transient UI state whenever a different task is opened.
  useEffect(() => {
    setActionMode(null)
    setActionNote('')
    setActionError(null)
    setActing(null)
    setConfirmDeleteTask(false)
    setCommentBody('')
    setCommentError(null)
    setEditingCommentId(null)
    setEditCommentBody('')
    setCommentBusy(null)
    setConfirmDeleteComment(null)
  }, [taskId])

  // Lock background scroll and move focus into the panel.
  useEffect(() => {
    if (!task) return
    const previousOverflow = document.body.style.overflow
    const previousFocus = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => panelRef.current?.focus(), 40)
    return () => {
      window.clearTimeout(timer)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus?.()
    }
  }, [task])

  useEffect(() => {
    if (!task) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirmDeleteTask && !confirmDeleteComment) {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [task, onClose, confirmDeleteTask, confirmDeleteComment])

  if (!task || !user) return null

  const status = STATUS_META[task.status]
  const priority = PRIORITY_META[task.priority]
  const due = getDueInfo(task.due_date)
  const assignee = person(task.assignee_id)
  const reviewer = person(task.reviewer_id)
  const creator = person(task.created_by)
  const confirmer = person(task.confirmed_by)
  const isAssignee = task.assignee_id === user.id
  const admin = isProjectAdmin(members, project.id, user.id)
  const canConfirm = task.status === 'submitted' && canConfirmTask(task, project, members, user.id)
  const canReopen = canReopenTask(task, members, user.id)
  const canEdit = canEditTask(task, members, user.id)
  const canDelete = canDeleteTask(task, members, user.id)
  const canStart = task.status === 'todo' && canStartTask(task, members, user.id)
  const canModerateComments = admin

  const refreshTask = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.workspace }),
      qc.invalidateQueries({ queryKey: queryKeys.taskEvents(task.id) }),
      qc.invalidateQueries({ queryKey: queryKeys.notifications }),
    ])
  }

  const runTaskAction = async (kind: string, action: () => Promise<unknown>, successMessage: string) => {
    if (acting) return
    setActing(kind)
    setActionError(null)
    try {
      await action()
      toast.success(successMessage)
      setActionMode(null)
      setActionNote('')
      await refreshTask()
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setActing(null)
    }
  }

  const handleStart = () =>
    runTaskAction('start', () => callRpc('start_task', { p_task_id: task.id }), 'Task started')

  const handleSubmit = () => {
    void runTaskAction(
      'submit',
      () => callRpc('submit_task', { p_task_id: task.id, p_note: actionNote.trim() }),
      'Submitted for review',
    )
  }

  const handleConfirm = () =>
    runTaskAction('confirm', () => callRpc('confirm_task', { p_task_id: task.id }), 'Task confirmed as done')

  const handleReject = () => {
    if (!actionNote.trim()) {
      setActionError('Tell the assignee what needs to change.')
      return
    }
    void runTaskAction(
      'reject',
      () => callRpc('reject_task', { p_task_id: task.id, p_note: actionNote.trim() }),
      'Feedback sent — task moved back to In progress',
    )
  }

  const handleReopen = () =>
    runTaskAction('reopen', () => callRpc('reopen_task', { p_task_id: task.id }), 'Task reopened')

  const handleDeleteTask = async () => {
    if (acting) return
    setActing('delete')
    try {
      await callRpc('delete_task', { p_task_id: task.id })
      toast.success('Task deleted')
      setConfirmDeleteTask(false)
      onClose()
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.workspace }),
        qc.invalidateQueries({ queryKey: ['task-events'] }),
        qc.invalidateQueries({ queryKey: ['task-comments'] }),
      ])
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setActing(null)
    }
  }

  const handleAddComment = async () => {
    const body = commentBody.trim()
    if (!body) {
      setCommentError('Write a comment first.')
      return
    }
    if (commentBusy) return
    setCommentBusy('add')
    setCommentError(null)
    try {
      await callRpc('add_task_comment', { p_task_id: task.id, p_body: body })
      setCommentBody('')
      await qc.invalidateQueries({ queryKey: queryKeys.taskComments(task.id) })
    } catch (err) {
      setCommentError(errorMessage(err))
    } finally {
      setCommentBusy(null)
    }
  }

  const handleEditComment = async (commentId: string) => {
    const body = editCommentBody.trim()
    if (!body) {
      toast.error('Comment cannot be empty.')
      return
    }
    if (commentBusy) return
    setCommentBusy(commentId)
    try {
      await callRpc('edit_task_comment', { p_comment_id: commentId, p_body: body })
      setEditingCommentId(null)
      setEditCommentBody('')
      await qc.invalidateQueries({ queryKey: queryKeys.taskComments(task.id) })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCommentBusy(null)
    }
  }

  const handleDeleteComment = async () => {
    if (!confirmDeleteComment || commentBusy) return
    const commentId = confirmDeleteComment.id
    setCommentBusy(commentId)
    try {
      await callRpc('delete_task_comment', { p_comment_id: commentId })
      setConfirmDeleteComment(null)
      await qc.invalidateQueries({ queryKey: queryKeys.taskComments(task.id) })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCommentBusy(null)
    }
  }

  const openNoteForm = (mode: 'submit' | 'reject') => {
    setActionMode(mode)
    setActionNote('')
    setActionError(null)
  }

  const renderActionPanel = () => {
    if (task.status === 'todo') {
      if (!task.assignee_id) {
        return (
          <ActionPanel tone="neutral" icon={<UserRound className="size-4" />} title="No one is assigned yet">
            {admin || task.created_by === user.id
              ? 'Use “Edit task” below to choose who should do this.'
              : 'Ask the task creator or a project admin to assign someone.'}
          </ActionPanel>
        )
      }
      if (canStart) {
        return (
          <ActionPanel tone="brand" icon={<Play className="size-4" />} title="Ready to get started?">
            <p>
              This task is assigned to {isAssignee ? 'you' : (assignee?.display_name ?? 'a teammate')}.{' '}
              {isAssignee
                ? 'Start it when you’re ready to begin.'
                : 'As the task creator or a project admin, you can start it on their behalf.'}
            </p>
            <Button className="mt-3" size="sm" onClick={handleStart} loading={acting === 'start'}>
              {acting !== 'start' && <Play className="size-3.5" />} Start task
            </Button>
          </ActionPanel>
        )
      }
      return (
        <ActionPanel tone="neutral" icon={<Clock className="size-4" />} title="Waiting to be started">
          Assigned to {assignee?.display_name ?? 'a teammate'}. It will move to In progress when they start work.
        </ActionPanel>
      )
    }

    if (task.status === 'in_progress') {
      if (isAssignee) {
        return (
          <ActionPanel tone="brand" icon={<Send className="size-4" />} title="Finished the work?">
            {actionMode === 'submit' ? (
              <div className="mt-2 space-y-3">
                <textarea
                  value={actionNote}
                  onChange={(e) => {
                    setActionNote(e.target.value)
                    if (actionError) setActionError(null)
                  }}
                  placeholder="Add a short note for your reviewer (optional)"
                  rows={3}
                  maxLength={1000}
                  className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-stone-400 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                />
                {actionError && <p className="text-xs font-semibold text-rose-600">{actionError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={handleSubmit} loading={acting === 'submit'}>
                    {acting !== 'submit' && <Send className="size-3.5" />} Submit for review
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setActionMode(null)
                      setActionError(null)
                    }}
                    disabled={acting === 'submit'}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p>Submit it for review when you’re done. A teammate will confirm it before it’s marked done.</p>
                <Button className="mt-3" size="sm" onClick={() => openNoteForm('submit')}>
                  <Send className="size-3.5" /> Submit for review
                </Button>
              </>
            )}
          </ActionPanel>
        )
      }
      return (
        <ActionPanel tone="neutral" icon={<Clock className="size-4" />} title="Work in progress">
          {task.assignee_id
            ? `${assignee?.display_name ?? 'The assignee'} is working on this. You’ll see it here when it’s submitted for review.`
            : 'This task has no assignee. A project admin can assign someone from “Edit task”.'}
        </ActionPanel>
      )
    }

    if (task.status === 'submitted') {
      if (canConfirm) {
        return (
          <ActionPanel tone="amber" icon={<ShieldCheck className="size-4" />} title="Ready for your confirmation">
            {actionMode === 'reject' ? (
              <div className="mt-2 space-y-3">
                <p>Tell {firstName(assignee?.display_name)} what needs to change. The task will move back to In progress.</p>
                <textarea
                  value={actionNote}
                  onChange={(e) => {
                    setActionNote(e.target.value)
                    if (actionError) setActionError(null)
                  }}
                  placeholder="What needs to change?"
                  rows={3}
                  maxLength={1000}
                  autoFocus
                  className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-stone-400 focus:border-rose-300 focus:outline-none focus:ring-4 focus:ring-rose-500/10"
                />
                {actionError && <p className="text-xs font-semibold text-rose-600">{actionError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="danger" onClick={handleReject} loading={acting === 'reject'}>
                    <RotateCcw className="size-3.5" /> Send back for changes
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setActionMode(null)
                      setActionError(null)
                    }}
                    disabled={acting === 'reject'}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p>
                  Check the work, then confirm it as done or send it back with feedback. Only someone other than the
                  assignee can confirm.
                </p>
                {actionError && <p className="mt-2 text-xs font-semibold text-rose-600">{actionError}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="success" onClick={handleConfirm} loading={acting === 'confirm'}>
                    {acting !== 'confirm' && <CircleCheck className="size-3.5" />} Confirm done
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openNoteForm('reject')}>
                    <RotateCcw className="size-3.5" /> Request changes
                  </Button>
                </div>
              </>
            )}
          </ActionPanel>
        )
      }
      if (isAssignee) {
        return (
          <ActionPanel tone="amber" icon={<Clock className="size-4" />} title="Waiting for a teammate to confirm">
            You submitted this {relativeTime(task.submitted_at)}. Someone else on the crew needs to confirm it — you
            can’t confirm your own task.
          </ActionPanel>
        )
      }
      const waitingOn =
        project.confirm_mode === 'reviewer'
          ? reviewer
            ? `${reviewer.display_name} (or a project owner/admin)`
            : 'a project owner or admin'
          : 'another teammate'
      return (
        <ActionPanel tone="amber" icon={<Clock className="size-4" />} title="Waiting for confirmation">
          {assignee?.display_name ?? 'The assignee'} submitted this {relativeTime(task.submitted_at)}. Waiting on{' '}
          {waitingOn} to confirm it.
        </ActionPanel>
      )
    }

    return (
      <ActionPanel tone="emerald" icon={<CircleCheck className="size-4" />} title="Confirmed complete">
        <p>
          {confirmer ? `${confirmer.display_name} confirmed this` : 'This task was confirmed'}
          {task.completed_at ? ` ${relativeTime(task.completed_at)}` : ''}.
          {task.completed_at ? ` (${formatDateTime(task.completed_at)})` : ''}
        </p>
        {canReopen && (
          <Button className="mt-3" size="sm" variant="secondary" onClick={handleReopen} loading={acting === 'reopen'}>
            {acting !== 'reopen' && <RotateCcw className="size-3.5" />} Reopen task
          </Button>
        )}
        {actionError && <p className="mt-2 text-xs font-semibold text-rose-600">{actionError}</p>}
      </ActionPanel>
    )
  }

  const events = eventsQuery.data ?? []
  const comments = commentsQuery.data ?? []

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 animate-overlay-in bg-ink/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Task details: ${task.title}`}
        tabIndex={-1}
        className="relative flex h-svh w-full max-w-[600px] animate-drawer-in flex-col bg-white shadow-float outline-none"
      >
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 text-sm font-bold text-ink">
            <span className="size-2.5 shrink-0 rounded-[4px]" style={{ backgroundColor: project.color }} />
            <span className="truncate">{project.name}</span>
            <span className="text-stone-300">/</span>
            <span className={cn('rounded-full border px-2.5 py-1 text-[11px] font-bold', status.badge)}>
              {status.label}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 flex size-9 shrink-0 items-center justify-center rounded-xl text-stone-400 transition hover:bg-stone-100 hover:text-ink"
            aria-label="Close task panel"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="scrollbar-slim flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pt-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('rounded-full border px-2.5 py-1 text-[11px] font-bold', priority.badge)}>
              {priority.label} priority
            </span>
            <span className="text-xs font-medium text-stone-400">
              Created {relativeTime(task.created_at)}
              {creator ? ` by ${creator.display_name}` : ''}
            </span>
          </div>
          <h2 className="mt-2.5 text-balance text-[24px] font-extrabold leading-[1.18] tracking-[-0.03em] text-ink">
            {task.title}
          </h2>

          <div className="mt-5 space-y-3">
            {renderActionPanel()}
            {(canEdit || canDelete) && (
              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <Button variant="secondary" size="sm" onClick={() => onEdit(task)}>
                    <Pencil className="size-3.5" /> Edit task
                  </Button>
                )}
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    onClick={() => setConfirmDeleteTask(true)}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                )}
              </div>
            )}
          </div>

          <section className="mt-7">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-stone-400">Description</h3>
            {task.description ? (
              <p className="mt-2.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-700">
                {task.description}
              </p>
            ) : (
              <p className="mt-2.5 text-sm italic text-stone-400">No description added yet.</p>
            )}
          </section>

          <section className="mt-7 rounded-2xl border border-line bg-stone-50/60 p-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Assignee</dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-ink">
                  {assignee ? (
                    <>
                      <Avatar name={assignee.display_name} color={assignee.avatar_color} size="xs" />
                      <span className="truncate">{assignee.display_name}</span>
                    </>
                  ) : (
                    <span className="text-stone-400">Unassigned</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">
                  {project.confirm_mode === 'reviewer' ? 'Reviewer' : 'Confirmation'}
                </dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-ink">
                  {project.confirm_mode === 'any_member' ? (
                    <>
                      <Users className="size-4 text-stone-400" />
                      <span>Any teammate</span>
                    </>
                  ) : reviewer ? (
                    <>
                      <Avatar name={reviewer.display_name} color={reviewer.avatar_color} size="xs" />
                      <span className="truncate">{reviewer.display_name}</span>
                    </>
                  ) : (
                    <span className="text-stone-500">Owners & admins</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Due date</dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-ink">
                  <CalendarDays className="size-4 text-stone-400" />
                  {task.due_date ? (
                    <span className={cn(due && dueToneClass(due.tone))}>
                      {formatShortDate(task.due_date)}
                      {due && ['overdue', 'today', 'soon'].includes(due.tone) ? ` · ${due.label}` : ''}
                    </span>
                  ) : (
                    <span className="font-medium text-stone-400">No due date</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Created by</dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-ink">
                  {creator ? (
                    <>
                      <Avatar name={creator.display_name} color={creator.avatar_color} size="xs" />
                      <span className="truncate">{creator.display_name}</span>
                    </>
                  ) : (
                    <span className="font-medium text-stone-400">Former member</span>
                  )}
                </dd>
              </div>
              {task.submitted_at && (
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Submitted</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-ink">{formatDateTime(task.submitted_at)}</dd>
                </div>
              )}
              {task.completed_at && (
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Confirmed</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-ink">{formatDateTime(task.completed_at)}</dd>
                </div>
              )}
            </dl>
          </section>

          <section className="mt-7">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-stone-400">Activity</h3>
            {eventsQuery.isLoading ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-muted">
                <Spinner className="size-3.5" /> Loading activity…
              </div>
            ) : eventsQuery.isError ? (
              <p className="mt-3 text-xs text-muted">Activity couldn’t be loaded.</p>
            ) : events.length === 0 ? (
              <p className="mt-3 text-xs text-muted">No activity recorded yet.</p>
            ) : (
              <ol className="mt-3 space-y-0">
                {events.map((event: TaskEvent, index) => {
                  const visual = eventVisual[event.event_type]
                  const Icon = visual.icon
                  const actor = person(event.actor_id)
                  const isLast = index === events.length - 1
                  return (
                    <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                      {!isLast && (
                        <span className="absolute left-[15px] top-8 h-[calc(100%-24px)] w-px bg-line" aria-hidden="true" />
                      )}
                      <span
                        className={cn(
                          'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full',
                          visual.tone,
                        )}
                      >
                        <Icon className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1 pt-1">
                        <p className="text-[13px] leading-snug text-stone-600">
                          <span className="font-bold text-ink">{actor?.display_name ?? 'Former member'}</span>{' '}
                          {EVENT_LABELS[event.event_type]}
                          {event.event_type === 'assigned' && event.note ? ` — ${event.note}` : ''}
                        </p>
                        {event.note && (event.event_type === 'submitted' || event.event_type === 'rejected') && (
                          <p
                            className={cn(
                              'mt-1.5 whitespace-pre-wrap break-words rounded-xl border px-3 py-2 text-[13px] leading-relaxed',
                              event.event_type === 'rejected'
                                ? 'border-rose-100 bg-rose-50/60 text-rose-900'
                                : 'border-line bg-stone-50 text-stone-700',
                            )}
                          >
                            {event.note}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] font-medium text-stone-400">
                          {formatDateTime(event.created_at)}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section className="mt-7 border-t border-line pt-6">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-stone-400">
                Comments{comments.filter((c) => !c.deleted_at).length > 0 ? ` · ${comments.filter((c) => !c.deleted_at).length}` : ''}
              </h3>
            </div>

            {commentsQuery.isLoading ? (
              <div className="mt-4 flex items-center gap-2 text-xs text-muted">
                <Spinner className="size-3.5" /> Loading comments…
              </div>
            ) : commentsQuery.isError ? (
              <p className="mt-4 text-xs text-muted">Comments couldn’t be loaded.</p>
            ) : comments.length === 0 ? (
              <p className="mt-4 text-sm text-muted">No comments yet. Start the conversation below.</p>
            ) : (
              <ul className="mt-4 space-y-4">
                {comments.map((comment) => {
                  const author = person(comment.author_id)
                  const own = comment.author_id === user.id
                  const isEditing = editingCommentId === comment.id
                  const isDeleted = !!comment.deleted_at
                  return (
                    <li key={comment.id} className="flex gap-3">
                      <Avatar
                        name={author?.display_name}
                        color={author?.avatar_color}
                        size="sm"
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[13px] font-bold text-ink">
                            {author?.display_name ?? 'Former member'}
                            {own ? ' (you)' : ''}
                          </span>
                          <span className="text-[11px] font-medium text-stone-400">
                            {relativeTime(comment.created_at)}
                            {comment.edited_at && !isDeleted ? ' · edited' : ''}
                          </span>
                          {!isDeleted && !isEditing && (own || canModerateComments) && (
                            <span className="ml-auto flex items-center gap-0.5">
                              {own && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCommentId(comment.id)
                                    setEditCommentBody(comment.body)
                                  }}
                                  className="flex size-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-ink"
                                  aria-label="Edit comment"
                                  title="Edit comment"
                                >
                                  <Pencil className="size-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteComment(comment)}
                                className="flex size-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
                                aria-label="Delete comment"
                                title="Delete comment"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </span>
                          )}
                        </div>
                        {isDeleted ? (
                          <p className="mt-1 text-[13px] italic text-stone-400">This comment was deleted.</p>
                        ) : isEditing ? (
                          <div className="mt-2 space-y-2">
                            <textarea
                              value={editCommentBody}
                              onChange={(e) => setEditCommentBody(e.target.value)}
                              rows={3}
                              maxLength={4000}
                              className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm leading-relaxed text-ink focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                            />
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                onClick={() => void handleEditComment(comment.id)}
                                loading={commentBusy === comment.id}
                              >
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setEditingCommentId(null)
                                  setEditCommentBody('')
                                }}
                                disabled={commentBusy === comment.id}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-stone-600">
                            {comment.body}
                          </p>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            <div className="mt-5">
              <textarea
                value={commentBody}
                onChange={(e) => {
                  setCommentBody(e.target.value)
                  if (commentError) setCommentError(null)
                }}
                placeholder="Write a comment…"
                rows={3}
                maxLength={4000}
                aria-label="Write a comment"
                className="w-full rounded-2xl border border-line bg-white px-3.5 py-3 text-sm leading-relaxed text-ink placeholder:text-stone-400 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              />
              {commentError && <p className="mt-1.5 text-xs font-semibold text-rose-600">{commentError}</p>}
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <p className="text-[11px] font-medium text-stone-400">
                  Everyone in {project.name} can see task comments.
                </p>
                <Button size="sm" onClick={() => void handleAddComment()} loading={commentBusy === 'add'}>
                  {commentBusy !== 'add' && <Send className="size-3.5" />} Comment
                </Button>
              </div>
            </div>
          </section>
        </div>
      </aside>

      <ConfirmDialog
        open={confirmDeleteTask}
        onClose={() => setConfirmDeleteTask(false)}
        onConfirm={() => void handleDeleteTask()}
        title="Delete this task?"
        description={
          <>
            <strong className="font-bold text-ink">{task.title}</strong> and its activity and comments will be
            permanently removed. This can’t be undone.
          </>
        }
        confirmLabel="Delete task"
        loading={acting === 'delete'}
      />
      <ConfirmDialog
        open={!!confirmDeleteComment}
        onClose={() => setConfirmDeleteComment(null)}
        onConfirm={() => void handleDeleteComment()}
        title="Delete this comment?"
        description="The comment will be replaced with a “deleted” placeholder. This can’t be undone."
        confirmLabel="Delete comment"
        loading={!!confirmDeleteComment && commentBusy === confirmDeleteComment.id}
      />
    </div>,
    document.body,
  )
}
