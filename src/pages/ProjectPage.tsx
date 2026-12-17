import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Columns3,
  List,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errors'
import { queryKeys, useWorkspace } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import { cn, dueToneClass, getDueInfo, pluralize, relativeTime } from '../lib/utils'
import {
  CONFIRM_MODE_LABELS,
  canConfirmTask,
  membershipFor,
  PRIORITY_META,
  ROLE_LABELS,
  STATUS_META,
  TASK_STATUSES,
} from '../lib/workflow'
import type { Project, ProjectMember, ProjectRole, Task, TaskStatus } from '../types'
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  PageLoader,
  Select,
} from '../components/ui'
import { ProjectMark } from '../components/ProjectMark'
import { ProjectFormModal } from '../components/ProjectFormModal'
import { ProjectMembers } from '../components/ProjectMembers'
import { TaskFormModal } from '../components/TaskFormModal'
import { TaskDrawer } from '../components/TaskDrawer'

type ProjectView = 'board' | 'list' | 'members' | 'settings'

const VIEW_TABS: Array<{ id: ProjectView; label: string; icon: typeof Columns3 }> = [
  { id: 'board', label: 'Board', icon: Columns3 },
  { id: 'list', label: 'List', icon: List },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings2 },
]

const priorityWeight: Record<Task['priority'], number> = { urgent: 0, high: 1, medium: 2, low: 3 }
const statusWeight: Record<TaskStatus, number> = { todo: 0, in_progress: 1, submitted: 2, done: 3 }

function sortTasks(a: Task, b: Task) {
  const byStatus = statusWeight[a.status] - statusWeight[b.status]
  if (byStatus !== 0) return byStatus
  if (a.due_date && b.due_date) {
    const byDate = a.due_date.localeCompare(b.due_date)
    if (byDate !== 0) return byDate
  } else if (a.due_date) {
    return -1
  } else if (b.due_date) {
    return 1
  }
  const byPriority = priorityWeight[a.priority] - priorityWeight[b.priority]
  if (byPriority !== 0) return byPriority
  return b.created_at.localeCompare(a.created_at)
}

function deriveView(params: URLSearchParams): ProjectView {
  const view = params.get('view')
  if (view === 'board' || view === 'list' || view === 'members' || view === 'settings') return view
  if (params.get('tab') === 'members') return 'members'
  return 'board'
}

function resolveView(params: URLSearchParams, allowed: ProjectView[]): ProjectView {
  const view = deriveView(params)
  return allowed.includes(view) ? view : 'board'
}

// ---------------------------------------------------------------------------
// Task card (board)
// ---------------------------------------------------------------------------

function TaskCard({
  task,
  members,
  project,
  profiles,
  onOpen,
}: {
  task: Task
  members: ProjectMember[]
  project: Project
  profiles: Record<string, { display_name: string; avatar_color: string }>
  onOpen: () => void
}) {
  const due = getDueInfo(task.due_date)
  const priority = PRIORITY_META[task.priority]
  const assignee = task.assignee_id
    ? (members.find((m) => m.user_id === task.assignee_id)?.profile ?? profiles[task.assignee_id] ?? null)
    : null
  const reviewer = task.reviewer_id
    ? (members.find((m) => m.user_id === task.reviewer_id)?.profile ?? profiles[task.reviewer_id] ?? null)
    : null

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group block w-full rounded-2xl border bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(27,25,23,0.04)] transition duration-150 hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-card',
        task.status === 'submitted' ? 'border-amber-200' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', priority.badge)}>
          {priority.label}
        </span>
        {due && (
          <span className={cn('inline-flex items-center gap-1 text-[11px] font-semibold', dueToneClass(due.tone))}>
            <CalendarClock className="size-3" />
            {due.label}
          </span>
        )}
      </div>
      <p className="mt-2.5 text-[14px] font-bold leading-snug tracking-[-0.01em] text-ink group-hover:text-brand-700">
        {task.title}
      </p>
      {task.description && (
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{task.description}</p>
      )}

      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
        {assignee ? (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={assignee.display_name} color={assignee.avatar_color} size="xs" />
            <span className="truncate text-[11px] font-semibold text-stone-600">{assignee.display_name}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-400">
            <UserRound className="size-3.5" /> Unassigned
          </span>
        )}
        {task.status === 'done' && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-emerald-600">
            <CheckCircle2 className="size-3.5" /> Confirmed
          </span>
        )}
        {task.status === 'submitted' && (
          <span
            className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-amber-700"
            title={
              project.confirm_mode === 'reviewer'
                ? reviewer
                  ? `Reviewer: ${reviewer.display_name}`
                  : 'Waiting on a project owner or admin'
                : 'Waiting on any teammate'
            }
          >
            <ShieldCheck className="size-3.5" />
            {project.confirm_mode === 'reviewer' && reviewer ? reviewer.display_name.split(' ')[0] : 'Needs review'}
          </span>
        )}
      </div>
    </button>
  )
}

// ---------------------------------------------------------------------------
// Project settings tab
// ---------------------------------------------------------------------------

function ProjectSettings({
  project,
  myRole,
  onEdit,
}: {
  project: Project
  myRole: ProjectRole
  onEdit: () => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const isOwner = myRole === 'owner'
  const mode = CONFIRM_MODE_LABELS[project.confirm_mode]

  const handleDelete = async () => {
    if (deleting) return
    setDeleting(true)
    try {
      await callRpc('delete_project', { p_project_id: project.id })
      toast.success(`${project.name} was deleted`)
      qc.removeQueries({ queryKey: queryKeys.projectInvites(project.id) })
      qc.removeQueries({ queryKey: queryKeys.channels })
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      navigate('/projects', { replace: true })
    } catch (err) {
      toast.error(errorMessage(err))
      setDeleting(false)
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h2 className="text-[15px] font-extrabold text-ink">Project details</h2>
              <p className="mt-0.5 text-xs font-medium text-muted">
                How this project appears to everyone on the crew.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={onEdit}>
              <Pencil className="size-3.5" /> Edit project
            </Button>
          </div>
          <div className="space-y-5 px-5 py-5">
            <div className="flex items-start gap-4">
              <ProjectMark name={project.name} color={project.color} size="lg" />
              <div className="min-w-0">
                <p className="text-lg font-extrabold tracking-[-0.02em] text-ink">{project.name}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {project.description || 'No description has been added yet.'}
                </p>
              </div>
            </div>
            <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Your role</dt>
                <dd className="mt-1 text-sm font-bold text-ink">{ROLE_LABELS[myRole]}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Created</dt>
                <dd className="mt-1 text-sm font-bold text-ink">{relativeTime(project.created_at)}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-400">Project color</dt>
                <dd className="mt-1 flex items-center gap-2 text-sm font-bold text-ink">
                  <span className="size-3.5 rounded-full" style={{ backgroundColor: project.color }} />
                  {project.color.toUpperCase()}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-white shadow-card">
          <div className="border-b border-line px-5 py-4">
            <h2 className="text-[15px] font-extrabold text-ink">Task confirmation</h2>
            <p className="mt-0.5 text-xs font-medium text-muted">
              One rule always applies: the assignee can never confirm their own task.
            </p>
          </div>
          <div className="px-5 py-5">
            <div className="flex items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 px-4 py-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 shadow-sm">
                <ShieldCheck className="size-4" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-ink">{mode.title}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{mode.description}</p>
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  {project.confirm_mode === 'reviewer'
                    ? 'If no reviewer is chosen on a task, project owners and admins can confirm it (as long as they are not the assignee).'
                    : 'Every submitted task needs at least one other project member before it can be confirmed as done.'}
                </p>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted">
              Want to change how confirmation works? Select <strong className="font-bold text-ink">Edit project</strong>{' '}
              above and pick a different option. The change applies to future confirmations immediately.
            </p>
          </div>
        </section>
      </div>

      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-white p-5 shadow-card">
          <span className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <ShieldCheck className="size-4" />
          </span>
          <h2 className="mt-3 text-[15px] font-extrabold text-ink">Working as {ROLE_LABELS[myRole].toLowerCase()}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {isOwner
              ? 'As the owner you can manage project settings, roles, invite links, and delete the project. You can’t leave the project or be removed — ownership stays with you.'
              : myRole === 'admin'
                ? 'As an admin you can edit project settings, invite teammates, manage channels, remove members, and confirm tasks in reviewer mode.'
                : 'As a member you can create and work on tasks, comment, chat, and confirm tasks when the project allows any teammate to confirm.'}
          </p>
        </section>

        <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-card">
          <span className="flex size-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <Trash2 className="size-4" />
          </span>
          <h2 className="mt-3 text-[15px] font-extrabold text-ink">Danger zone</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {isOwner
              ? 'Deleting this project permanently removes its tasks, activity, channels, messages, and invites for everyone.'
              : 'Only the project owner can delete this project.'}
          </p>
          <Button
            variant="danger"
            className="mt-4"
            disabled={!isOwner}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-4" /> Delete project
          </Button>
        </section>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
        title={`Delete ${project.name}?`}
        description="This permanently removes the project, every task and its history, all channels and messages, and active invite links. This can’t be undone."
        confirmLabel="Delete project forever"
        loading={deleting}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ProjectPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const workspaceQuery = useWorkspace()

  const [search, setSearch] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [editProjectOpen, setEditProjectOpen] = useState(false)

  const data = workspaceQuery.data
  const project = data?.projects.find((p) => p.id === projectId) ?? null
  const members = useMemo(
    () => (data && projectId ? data.members.filter((m) => m.project_id === projectId) : []),
    [data, projectId],
  )
  const myMembership = projectId && user ? membershipFor(data?.members ?? [], projectId, user.id) : undefined
  const myRole: ProjectRole | null = myMembership?.role ?? null
  const isAdmin = myRole === 'owner' || myRole === 'admin'

  const allowedViews: ProjectView[] = isAdmin
    ? ['board', 'list', 'members', 'settings']
    : ['board', 'list', 'members']
  const view = resolveView(params, allowedViews)
  const activeTaskParam = params.get('task')

  const projectTasks = useMemo(
    () => (data && project ? data.tasks.filter((t) => t.project_id === project.id) : []),
    [data, project],
  )
  const openTask = activeTaskParam ? (projectTasks.find((t) => t.id === activeTaskParam) ?? null) : null

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase()
    return projectTasks
      .filter((task) => {
        if (assigneeFilter === 'unassigned' && task.assignee_id) return false
        if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && task.assignee_id !== assigneeFilter) {
          return false
        }
        if (query && !task.title.toLowerCase().includes(query) && !task.description.toLowerCase().includes(query)) {
          return false
        }
        return true
      })
      .sort(sortTasks)
  }, [projectTasks, search, assigneeFilter])

  const updateParams = (mutate: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(params)
    mutate(next)
    setParams(next, { replace })
  }

  const selectView = (nextView: ProjectView) => {
    updateParams((next) => {
      next.set('view', nextView)
      next.delete('tab')
      // Keep the task drawer closed on members/settings.
      if (nextView !== 'board' && nextView !== 'list') next.delete('task')
    })
  }

  const openTaskPanel = (taskId: string) => {
    updateParams((next) => next.set('task', taskId))
  }

  const closeTaskPanel = () => {
    updateParams((next) => next.delete('task'))
  }

  if (workspaceQuery.isLoading) return <PageLoader label="Loading project…" />

  if (workspaceQuery.isError) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-xl font-extrabold text-ink">We couldn’t load this project</h1>
        <p className="mt-2 text-sm text-muted">{errorMessage(workspaceQuery.error)}</p>
        <Button className="mt-5" onClick={() => void workspaceQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (!project || !user || !data || !myRole) {
    return (
      <div className="mx-auto max-w-lg animate-fade-up py-16 text-center sm:py-24">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
          <Users className="size-7" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold tracking-[-0.03em] text-ink">Project not available</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          This project doesn’t exist, or you’re no longer a member of its crew. Ask a project admin for a fresh invite
          link if you should have access.
        </p>
        <Link to="/projects" className="mt-6 inline-block">
          <Button>
            <ArrowLeft className="size-4" /> Back to projects
          </Button>
        </Link>
      </div>
    )
  }

  const modeInfo = CONFIRM_MODE_LABELS[project.confirm_mode]
  const counts = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, projectTasks.filter((t) => t.status === status).length]),
  ) as Record<TaskStatus, number>
  const doneCount = counts.done
  const percent = projectTasks.length === 0 ? 0 : Math.round((doneCount / projectTasks.length) * 100)
  const waitingOnMe = projectTasks.filter(
    (t) => t.status === 'submitted' && canConfirmTask(t, project, data.members, user.id),
  ).length
  const visibleTasks = view === 'list' && statusFilter !== 'all'
    ? filteredTasks.filter((t) => t.status === statusFilter)
    : filteredTasks

  return (
    <div className="animate-fade-up space-y-6">
      {/* Breadcrumb + header */}
      <div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted transition hover:text-ink"
        >
          <ArrowLeft className="size-4" /> All projects
        </Link>

        <header className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <ProjectMark name={project.name} color={project.color} size="xl" className="hidden sm:inline-flex" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-balance text-[26px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[32px]">
                  {project.name}
                </h1>
                <Badge
                  className={
                    myRole === 'owner'
                      ? 'border-brand-200 bg-brand-50 text-brand-700'
                      : myRole === 'admin'
                        ? 'border-sky-200 bg-sky-50 text-sky-700'
                        : 'border-line bg-white text-stone-600'
                  }
                >
                  {ROLE_LABELS[myRole]}
                </Badge>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                {project.description || 'No description yet — add one from project settings.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-stone-500">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-3.5 text-stone-400" /> {pluralize(members.length, 'member')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-stone-400" /> {modeInfo.short}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> {doneCount} of{' '}
                  {pluralize(projectTasks.length, 'task')} confirmed
                </span>
                {projectTasks.length > 0 && (
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1.5 w-20 overflow-hidden rounded-full bg-stone-200">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${percent}%`, backgroundColor: project.color }}
                      />
                    </span>
                    {percent}%
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link to={`/chat?project=${project.id}`}>
              <Button variant="secondary">
                <MessageSquare className="size-4" /> Project chat
              </Button>
            </Link>
            {isAdmin && (
              <Button variant="secondary" onClick={() => selectView('members')}>
                <UserPlus className="size-4" /> Invite
              </Button>
            )}
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> New task
            </Button>
          </div>
        </header>
      </div>

      {/* Tabs */}
      <div className="flex flex-col gap-3 border-b border-line sm:flex-row sm:items-end sm:justify-between">
        <div className="scrollbar-none -mb-px flex gap-1 overflow-x-auto" role="tablist" aria-label="Project views">
          {VIEW_TABS.map((tab) => {
            if (tab.id === 'settings' && !isAdmin) return null
            const Icon = tab.icon
            const active = view === tab.id
            const badge =
              tab.id === 'members'
                ? members.length
                : tab.id === 'board' || tab.id === 'list'
                  ? projectTasks.length
                  : null
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectView(tab.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-bold transition sm:px-4',
                  active
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-ink',
                )}
              >
                <Icon className="size-4" />
                {tab.label}
                {badge !== null && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-extrabold',
                      active ? 'bg-brand-50 text-brand-700' : 'bg-stone-100 text-stone-500',
                    )}
                  >
                    {badge}
                  </span>
                )}
                {tab.id === 'board' && waitingOnMe > 0 && (
                  <span
                    className="size-2 rounded-full bg-amber-400"
                    title={`${waitingOnMe} waiting for your review`}
                  />
                )}
              </button>
            )
          })}
        </div>
        {(view === 'board' || view === 'list') && (
          <div className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks…"
                aria-label="Search tasks"
                className="h-9 bg-white pl-9 text-[13px] sm:w-52"
              />
            </div>
            <Select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              aria-label="Filter by assignee"
              wrapperClassName="sm:w-44"
              className="h-9 rounded-lg text-[13px]"
            >
              <option value="all">Everyone</option>
              <option value="unassigned">Unassigned</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.profile?.display_name ?? 'Former member'}
                  {m.user_id === user.id ? ' (you)' : ''}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Views */}
      {view === 'board' && (
        <div className="space-y-4">
          {waitingOnMe > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-[13px] font-semibold text-amber-900">
                {waitingOnMe === 1
                  ? '1 submitted task is waiting for your confirmation.'
                  : `${waitingOnMe} submitted tasks are waiting for your confirmation.`}
              </p>
              <Button
                size="sm"
                variant="secondary"
                className="border-amber-200 bg-white text-amber-900 hover:bg-amber-100"
                onClick={() => {
                  setStatusFilter('submitted')
                  selectView('list')
                }}
              >
                Review in list <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}

          {projectTasks.length === 0 ? (
            <EmptyState
              className="border-stone-300 bg-white py-14"
              icon={<CheckCircle2 className="size-6" />}
              title="No tasks in this project yet"
              description="Break the work into clear, assignable steps. Each task moves from To do → In progress → In review → Done once a teammate confirms it."
              action={
                <Button size="lg" onClick={() => setCreateOpen(true)}>
                  <Plus className="size-4" /> Create the first task
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
              {TASK_STATUSES.map((status) => {
                const meta = STATUS_META[status]
                const columnTasks = filteredTasks.filter((t) => t.status === status)
                return (
                  <section
                    key={status}
                    aria-label={`${meta.label} column`}
                    className="flex min-w-0 flex-col rounded-3xl border border-line bg-paper-dark/50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2 px-1.5 py-2">
                      <div className="flex items-center gap-2">
                        <span className={cn('size-2.5 rounded-full', meta.dot)} />
                        <h2 className="text-[13px] font-extrabold text-ink">{meta.label}</h2>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-stone-500 shadow-sm">
                          {columnTasks.length}
                        </span>
                      </div>
                      {status === 'todo' && (
                        <button
                          type="button"
                          onClick={() => setCreateOpen(true)}
                          className="flex size-7 items-center justify-center rounded-lg text-stone-500 transition hover:bg-white hover:text-ink"
                          aria-label="Add a task"
                          title="Add a task"
                        >
                          <Plus className="size-4" />
                        </button>
                      )}
                    </div>
                    <p className="px-1.5 pb-2 text-[11px] font-medium text-stone-400">{meta.hint}</p>

                    <div className="flex flex-1 flex-col gap-2.5">
                      {columnTasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          members={members}
                          project={project}
                          profiles={data.profiles}
                          onOpen={() => openTaskPanel(task.id)}
                        />
                      ))}
                      {columnTasks.length === 0 && (
                        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-stone-300/80 px-3 py-8 text-center">
                          <p className="text-xs font-medium leading-relaxed text-stone-400">
                            {projectTasks.length === 0
                              ? 'Tasks you add will appear here.'
                              : status === 'todo'
                                ? 'Nothing queued up.'
                                : status === 'in_progress'
                                  ? 'No work in progress.'
                                  : status === 'submitted'
                                    ? 'Nothing waiting for review.'
                                    : 'Confirmed work lands here.'}
                          </p>
                        </div>
                      )}
                    </div>
                  </section>
                )
              })}
            </div>
          )}
        </div>
      )}

      {view === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['all', ...TASK_STATUSES] as Array<TaskStatus | 'all'>).map((status) => {
              const active = statusFilter === status
              const label = status === 'all' ? 'All tasks' : STATUS_META[status].label
              const count = status === 'all' ? projectTasks.length : counts[status]
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition',
                    active
                      ? 'border-ink bg-ink text-white'
                      : 'border-line bg-white text-stone-600 hover:border-stone-300 hover:text-ink',
                  )}
                >
                  {label}
                  <span className={cn('text-[10px] font-extrabold', active ? 'text-white/60' : 'text-stone-400')}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          {visibleTasks.length === 0 ? (
            <EmptyState
              icon={<List className="size-5" />}
              title={projectTasks.length === 0 ? 'No tasks yet' : 'No tasks match these filters'}
              description={
                projectTasks.length === 0
                  ? 'Create a task to see it listed here with its owner, priority, and due date.'
                  : 'Try clearing the search, assignee filter, or status filter.'
              }
              action={
                projectTasks.length === 0 ? (
                  <Button onClick={() => setCreateOpen(true)}>
                    <Plus className="size-4" /> New task
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch('')
                      setAssigneeFilter('all')
                      setStatusFilter('all')
                    }}
                  >
                    <X className="size-4" /> Clear filters
                  </Button>
                )
              }
            />
          ) : (
            <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-card" aria-label="Task list">
              <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.8fr)] gap-4 border-b border-line bg-stone-50/70 px-5 py-3 text-[11px] font-extrabold uppercase tracking-[0.08em] text-stone-400 lg:grid">
                <span>Task</span>
                <span>Status</span>
                <span>Priority</span>
                <span>Assignee</span>
                <span>Due date</span>
              </div>
              <ul className="divide-y divide-line/70">
                {visibleTasks.map((task) => {
                  const status = STATUS_META[task.status]
                  const priority = PRIORITY_META[task.priority]
                  const due = getDueInfo(task.due_date)
                  const assignee = task.assignee_id
                    ? (members.find((m) => m.user_id === task.assignee_id)?.profile ??
                      data.profiles[task.assignee_id] ??
                      null)
                    : null
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => openTaskPanel(task.id)}
                        className="group grid w-full grid-cols-1 items-center gap-3 px-5 py-4 text-left transition hover:bg-stone-50/80 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.8fr)] lg:gap-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink group-hover:text-brand-700">
                            {task.title}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 lg:hidden">
                            <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', status.badge)}>
                              {status.label}
                            </span>
                            <span className="text-[11px] font-medium text-stone-400">
                              {assignee ? assignee.display_name : 'Unassigned'}
                              {task.due_date && due ? ` · ${due.label}` : ''}
                            </span>
                          </div>
                          {task.description && (
                            <p className="mt-1 hidden truncate text-xs text-muted lg:block">{task.description}</p>
                          )}
                        </div>
                        <div className="hidden lg:block">
                          <Badge className={status.badge}>
                            <span className={cn('size-1.5 rounded-full', status.dot)} />
                            {status.label}
                          </Badge>
                        </div>
                        <div className="hidden lg:block">
                          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', priority.badge)}>
                            {priority.label}
                          </span>
                        </div>
                        <div className="hidden min-w-0 lg:flex lg:items-center lg:gap-2">
                          {assignee ? (
                            <>
                              <Avatar name={assignee.display_name} color={assignee.avatar_color} size="xs" />
                              <span className="truncate text-xs font-semibold text-stone-600">
                                {assignee.display_name}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs font-medium text-stone-400">Unassigned</span>
                          )}
                        </div>
                        <div className="hidden lg:block">
                          {due ? (
                            <span className={cn('text-xs font-semibold', dueToneClass(due.tone))}>{due.label}</span>
                          ) : (
                            <span className="text-xs font-medium text-stone-400">—</span>
                          )}
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      {view === 'members' && (
        <ProjectMembers project={project} members={members} currentUserId={user.id} myRole={myRole} />
      )}

      {view === 'settings' && isAdmin && (
        <ProjectSettings project={project} myRole={myRole} onEdit={() => setEditProjectOpen(true)} />
      )}

      {/* Modals & drawers */}
      <TaskFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        project={project}
        members={data.members}
        currentUserId={user.id}
        defaultStatusHint="todo"
      />
      <TaskFormModal
        open={!!editingTask}
        onClose={() => setEditingTask(null)}
        project={project}
        members={data.members}
        currentUserId={user.id}
        task={editingTask}
      />
      <TaskDrawer
        task={openTask}
        project={project}
        members={data.members}
        profiles={data.profiles}
        onClose={closeTaskPanel}
        onEdit={(task) => setEditingTask(task)}
      />
      <ProjectFormModal
        open={editProjectOpen}
        onClose={() => setEditProjectOpen(false)}
        project={project}
      />
    </div>
  )
}
