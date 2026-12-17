import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Eye,
  ListTodo,
  MessageSquare,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useProfile, useWorkspace } from '../lib/queries'
import { errorMessage } from '../lib/errors'
import {
  cn,
  dueToneClass,
  firstName,
  formatLongDate,
  getDueInfo,
  pluralize,
  relativeTime,
} from '../lib/utils'
import {
  canConfirmTask,
  membershipFor,
  PRIORITY_META,
  STATUS_META,
} from '../lib/workflow'
import type { Project, Task } from '../types'
import { Avatar, Badge, Button, EmptyState, PageLoader } from '../components/ui'
import { ProjectMark } from '../components/ProjectMark'
import { ProjectFormModal } from '../components/ProjectFormModal'

const priorityWeight: Record<Task['priority'], number> = { urgent: 0, high: 1, medium: 2, low: 3 }

function sortByUrgency(a: Task, b: Task) {
  if (a.due_date && b.due_date) {
    const byDate = a.due_date.localeCompare(b.due_date)
    if (byDate !== 0) return byDate
  } else if (a.due_date) {
    return -1
  } else if (b.due_date) {
    return 1
  }
  return priorityWeight[a.priority] - priorityWeight[b.priority]
}

function StatCard({
  label,
  value,
  note,
  icon,
  iconClass,
}: {
  label: string
  value: number
  note: string
  icon: React.ReactNode
  iconClass: string
}) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone-400">{label}</p>
        <span className={cn('flex size-9 items-center justify-center rounded-xl', iconClass)}>{icon}</span>
      </div>
      <p className="mt-2 text-[32px] font-extrabold leading-none tracking-[-0.04em] text-ink">{value}</p>
      <p className="mt-2 text-xs font-medium leading-relaxed text-muted">{note}</p>
    </div>
  )
}

function TaskRow({
  task,
  project,
  peopleLabel,
  dueToneOverride,
}: {
  task: Task
  project: Project | undefined
  peopleLabel?: string
  dueToneOverride?: boolean
}) {
  const due = getDueInfo(task.due_date)
  const status = STATUS_META[task.status]
  const priority = PRIORITY_META[task.priority]
  return (
    <Link
      to={`/projects/${task.project_id}?task=${task.id}`}
      className="group flex items-center gap-3.5 rounded-xl px-3 py-3 transition hover:bg-stone-50 sm:gap-4"
    >
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', status.soft)}>
        <span className={cn('size-2.5 rounded-full', status.dot)} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-bold text-ink group-hover:text-brand-700">{task.title}</span>
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', priority.badge)}>
            {priority.label}
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-muted">
          {project && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[3px]" style={{ backgroundColor: project.color }} />
              {project.name}
            </span>
          )}
          <span className={cn('inline-flex items-center gap-1', status.soft, 'bg-transparent px-0')}>
            <span className={cn('size-1.5 rounded-full', status.dot)} />
            {status.label}
          </span>
          {peopleLabel && <span>{peopleLabel}</span>}
        </span>
      </span>
      {due && (
        <span
          className={cn(
            'hidden shrink-0 items-center gap-1.5 text-xs font-semibold sm:inline-flex',
            dueToneOverride ? dueToneClass(due.tone) : 'text-stone-500',
          )}
        >
          <CalendarClock className="size-3.5" />
          {due.label}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-stone-500" />
    </Link>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const workspaceQuery = useWorkspace()
  const profileQuery = useProfile(user?.id)
  const [newProjectOpen, setNewProjectOpen] = useState(false)

  const data = workspaceQuery.data
  const profile = profileQuery.data ?? (user ? data?.profiles[user.id] : null) ?? null
  const displayName = profile?.display_name ?? user?.email?.split('@')[0] ?? 'there'

  const derived = useMemo(() => {
    if (!data || !user) return null
    const { projects, members, tasks, profiles } = data
    const projectMap = new Map(projects.map((p) => [p.id, p]))
    const myTasks = tasks.filter((t) => t.assignee_id === user.id)
    const activeMine = myTasks.filter((t) => t.status !== 'done').sort(sortByUrgency)
    const awaitingReview = tasks
      .filter((t) => {
        const project = projectMap.get(t.project_id)
        return t.status === 'submitted' && project && canConfirmTask(t, project, members, user.id)
      })
      .sort((a, b) => (a.submitted_at ?? '').localeCompare(b.submitted_at ?? ''))
    const recentlyDone = myTasks
      .filter((t) => t.status === 'done')
      .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
    const dueSoon = activeMine.filter((t) => {
      const info = getDueInfo(t.due_date)
      return info && info.tone !== 'normal'
    })
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    const doneThisWeek = myTasks.filter(
      (t) => t.status === 'done' && t.completed_at && new Date(t.completed_at).getTime() >= weekAgo,
    )
    const projectStats = projects.map((project) => {
      const pTasks = tasks.filter((t) => t.project_id === project.id)
      const pMembers = members.filter((m) => m.project_id === project.id)
      const done = pTasks.filter((t) => t.status === 'done').length
      const total = pTasks.length
      const role = membershipFor(members, project.id, user.id)?.role ?? 'member'
      return {
        project,
        total,
        done,
        open: total - done,
        percent: total === 0 ? 0 : Math.round((done / total) * 100),
        members: pMembers,
        role,
      }
    })
    return {
      projectMap,
      activeMine,
      awaitingReview,
      recentlyDone,
      dueSoonCount: dueSoon.length,
      doneThisWeekCount: doneThisWeek.length,
      projectStats,
      profiles,
    }
  }, [data, user])

  if (workspaceQuery.isLoading) return <PageLoader label="Loading your work…" />

  if (workspaceQuery.isError) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-xl font-extrabold text-ink">We couldn’t load your workspace</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {errorMessage(workspaceQuery.error, 'Check your connection and try again.')}
        </p>
        <Button className="mt-5" onClick={() => void workspaceQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (!data || !derived || !user) return null

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const { projects } = data
  const { activeMine, awaitingReview, recentlyDone, projectStats } = derived
  const hasProjects = projects.length > 0
  const waitingReviewCount = awaitingReview.length

  return (
    <div className="animate-fade-up space-y-7">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">My Work</p>
          <h1 className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[34px]">
            {greeting}, {firstName(displayName)}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {formatLongDate(new Date())}
            {hasProjects
              ? ` · ${pluralize(activeMine.length, 'active task')} assigned to you${waitingReviewCount > 0 ? `, ${waitingReviewCount} waiting for your review` : ''}.`
              : ' · Let’s get your first project off the ground.'}
          </p>
        </div>
        {hasProjects && (
          <Button onClick={() => setNewProjectOpen(true)}>
            <Plus className="size-4" /> New project
          </Button>
        )}
      </header>

      {!hasProjects ? (
        <>
          <section className="relative overflow-hidden rounded-[28px] bg-sidebar px-6 py-9 text-white shadow-float sm:px-10 sm:py-12">
            <div className="bg-dot-grid pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
            <div
              className="pointer-events-none absolute -right-24 -top-28 size-[360px] rounded-full bg-brand-600/45 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-32 left-1/3 size-[300px] rounded-full bg-accent-500/15 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative z-10 max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-bold text-white/75">
                <Sparkles className="size-3.5 text-accent-400" /> Your workspace is ready
              </span>
              <h2 className="mt-5 text-balance text-[30px] font-extrabold leading-[1.08] tracking-[-0.04em] sm:text-[40px]">
                Turn “we should build that” into shipped work.
              </h2>
              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-white/65">
                Create a project, invite your crew, hand out tasks, and confirm finished work together. Every project
                also gets channels and direct messages so decisions don’t get lost.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button
                  size="lg"
                  className="bg-white text-ink shadow-none hover:bg-stone-100"
                  onClick={() => setNewProjectOpen(true)}
                >
                  <Plus className="size-4" /> Create your first project
                </Button>
              </div>
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Plan the work',
                body: 'Organize projects on a simple board and list. Set owners, reviewers, priorities, and due dates.',
                icon: <ListTodo className="size-5" />,
                tone: 'bg-brand-50 text-brand-600',
              },
              {
                step: '02',
                title: 'Confirm together',
                body: 'Assignees submit finished tasks. A teammate — never the assignee — confirms or requests changes.',
                icon: <CircleCheck className="size-5" />,
                tone: 'bg-emerald-50 text-emerald-700',
              },
              {
                step: '03',
                title: 'Talk it through',
                body: 'Project channels, task comments, and direct messages keep every conversation in context.',
                icon: <MessageSquare className="size-5" />,
                tone: 'bg-sky-50 text-sky-700',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-line bg-white p-5 shadow-card">
                <div className="flex items-center justify-between">
                  <span className={cn('flex size-10 items-center justify-center rounded-xl', item.tone)}>
                    {item.icon}
                  </span>
                  <span className="text-[11px] font-extrabold tracking-[0.14em] text-stone-300">{item.step}</span>
                </div>
                <h3 className="mt-4 text-[15px] font-extrabold text-ink">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{item.body}</p>
              </div>
            ))}
          </section>
        </>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="Work summary">
            <StatCard
              label="Assigned to me"
              value={activeMine.length}
              note={activeMine.length === 0 ? 'You’re all clear for now' : 'Active tasks in your queue'}
              icon={<ClipboardList className="size-[18px]" />}
              iconClass="bg-brand-50 text-brand-600"
            />
            <StatCard
              label="Waiting for review"
              value={waitingReviewCount}
              note={
                waitingReviewCount === 0
                  ? 'No confirmations needed from you'
                  : 'Finished work you can confirm'
              }
              icon={<Eye className="size-[18px]" />}
              iconClass="bg-amber-50 text-amber-700"
            />
            <StatCard
              label="Due soon"
              value={derived.dueSoonCount}
              note={
                derived.dueSoonCount === 0
                  ? 'Nothing overdue or due in 3 days'
                  : 'Overdue or due within three days'
              }
              icon={<CalendarClock className="size-[18px]" />}
              iconClass="bg-rose-50 text-rose-600"
            />
            <StatCard
              label="Done this week"
              value={derived.doneThisWeekCount}
              note="Tasks you finished and got confirmed"
              icon={<CircleCheck className="size-[18px]" />}
              iconClass="bg-emerald-50 text-emerald-700"
            />
          </section>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="space-y-6">
              <section className="rounded-2xl border border-line bg-white shadow-card">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div>
                    <h2 className="text-[15px] font-extrabold text-ink">Assigned to you</h2>
                    <p className="mt-0.5 text-xs font-medium text-muted">
                      Active tasks across all of your projects
                    </p>
                  </div>
                  <Badge className="border-line bg-stone-50 text-stone-600">{activeMine.length}</Badge>
                </div>
                {activeMine.length === 0 ? (
                  <EmptyState
                    compact
                    className="m-4 border-0 bg-transparent"
                    icon={<ClipboardList className="size-5" />}
                    title="Nothing assigned to you right now"
                    description="When a teammate assigns you a task, it will show up here ready to start."
                  />
                ) : (
                  <div className="divide-y divide-line/60 p-2">
                    {activeMine.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        project={derived.projectMap.get(task.project_id)}
                        dueToneOverride
                      />
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-amber-200/80 bg-white shadow-card">
                <div className="flex items-center justify-between gap-3 border-b border-amber-100 px-5 py-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
                      Waiting for your review
                      {waitingReviewCount > 0 && (
                        <span className="flex size-5 items-center justify-center rounded-full bg-amber-400 text-[10px] font-extrabold text-amber-950">
                          {waitingReviewCount}
                        </span>
                      )}
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-muted">
                      Teammates submitted these as done — confirm or send them back
                    </p>
                  </div>
                </div>
                {awaitingReview.length === 0 ? (
                  <EmptyState
                    compact
                    className="m-4 border-0 bg-transparent"
                    icon={<CircleCheck className="size-5" />}
                    title="No reviews waiting on you"
                    description="Submitted tasks you’re allowed to confirm will appear here."
                  />
                ) : (
                  <div className="divide-y divide-amber-100/70 p-2">
                    {awaitingReview.map((task) => {
                      const assignee = task.assignee_id ? derived.profiles[task.assignee_id] : null
                      return (
                        <Link
                          key={task.id}
                          to={`/projects/${task.project_id}?task=${task.id}`}
                          className="group flex items-center gap-3.5 rounded-xl px-3 py-3 transition hover:bg-amber-50/60"
                        >
                          <Avatar
                            name={assignee?.display_name}
                            color={assignee?.avatar_color}
                            size="sm"
                            title={assignee?.display_name}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-ink group-hover:text-brand-700">
                              {task.title}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-medium text-muted">
                              <span>
                                {assignee?.display_name ?? 'Former member'}
                                {task.submitted_at ? ` · submitted ${relativeTime(task.submitted_at)}` : ''}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="size-2 rounded-[3px]"
                                  style={{ backgroundColor: derived.projectMap.get(task.project_id)?.color }}
                                />
                                {derived.projectMap.get(task.project_id)?.name}
                              </span>
                            </span>
                          </span>
                          <span className="hidden shrink-0 items-center gap-1.5 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-white transition group-hover:bg-brand-600 sm:inline-flex">
                            Review <ArrowUpRight className="size-3.5" />
                          </span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>

            <div className="space-y-6">
              <section className="rounded-2xl border border-line bg-white shadow-card">
                <div className="flex items-center justify-between border-b border-line px-5 py-4">
                  <h2 className="text-[15px] font-extrabold text-ink">Your projects</h2>
                  <Link
                    to="/projects"
                    className="text-xs font-bold text-brand-600 transition hover:text-brand-700"
                  >
                    View all
                  </Link>
                </div>
                <div className="space-y-1 p-2">
                  {projectStats.map(({ project, total, done, open, percent, members, role }) => (
                    <Link
                      key={project.id}
                      to={`/projects/${project.id}`}
                      className="group block rounded-xl px-3 py-3 transition hover:bg-stone-50"
                    >
                      <div className="flex items-center gap-3">
                        <ProjectMark name={project.name} color={project.color} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold text-ink group-hover:text-brand-700">
                              {project.name}
                            </p>
                            {role !== 'member' && (
                              <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-stone-500">
                                {role}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs font-medium text-muted">
                            {total === 0
                              ? 'No tasks yet'
                              : `${done} of ${pluralize(total, 'task')} confirmed · ${open} open`}
                          </p>
                        </div>
                        <div className="hidden -space-x-1.5 sm:flex">
                          {members.slice(0, 3).map((m) => (
                            <Avatar
                              key={m.user_id}
                              name={m.profile?.display_name}
                              color={m.profile?.avatar_color}
                              size="xs"
                            />
                          ))}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center gap-3 pl-[52px]">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${percent}%`, backgroundColor: project.color }}
                          />
                        </div>
                        <span className="w-9 text-right text-[11px] font-bold text-stone-400">{percent}%</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-line bg-white shadow-card">
                <div className="flex items-center justify-between border-b border-line px-5 py-4">
                  <h2 className="text-[15px] font-extrabold text-ink">Recently confirmed</h2>
                  <CircleCheck className="size-4 text-emerald-500" />
                </div>
                {recentlyDone.length === 0 ? (
                  <div className="px-5 py-7 text-center">
                    <p className="text-sm font-bold text-ink">No confirmed tasks yet</p>
                    <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted">
                      Finish a task, submit it for review, and it will appear here once a teammate confirms it.
                    </p>
                  </div>
                ) : (
                  <div className="p-2">
                    {recentlyDone.slice(0, 5).map((task) => {
                      const project = derived.projectMap.get(task.project_id)
                      return (
                        <Link
                          key={task.id}
                          to={`/projects/${task.project_id}?task=${task.id}`}
                          className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-stone-50"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                            <CircleCheck className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-bold text-ink group-hover:text-brand-700">
                              {task.title}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] font-medium text-muted">
                              {project?.name ?? 'Project'}
                              {task.completed_at ? ` · ${relativeTime(task.completed_at)}` : ''}
                            </span>
                          </span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </section>

              <div className="flex items-center justify-between rounded-2xl border border-dashed border-stone-300 bg-white/50 px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <Users className="size-4" />
                  </span>
                  <p className="text-xs font-medium leading-relaxed text-muted">
                    {pluralize(data.projects.length, 'project')} · {pluralize(data.members.length, 'teammate')} in your
                    workspace
                  </p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <ProjectFormModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onSaved={(project) => navigate(`/projects/${project.id}`)}
      />
    </div>
  )
}
