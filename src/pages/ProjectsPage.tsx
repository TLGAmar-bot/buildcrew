import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ClipboardCheck,
  FolderPlus,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useWorkspace } from '../lib/queries'
import { errorMessage } from '../lib/errors'
import { pluralize } from '../lib/utils'
import { CONFIRM_MODE_LABELS, membershipFor, ROLE_LABELS } from '../lib/workflow'
import type { Project } from '../types'
import { Avatar, Badge, Button, EmptyState, Input, PageLoader } from '../components/ui'
import { ProjectMark } from '../components/ProjectMark'
import { ProjectFormModal } from '../components/ProjectFormModal'

export function ProjectsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const workspaceQuery = useWorkspace()
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)

  const cards = useMemo(() => {
    if (!workspaceQuery.data || !user) return []
    const { projects, members, tasks } = workspaceQuery.data
    return projects.map((project) => {
      const pTasks = tasks.filter((t) => t.project_id === project.id)
      const done = pTasks.filter((t) => t.status === 'done').length
      const pMembers = members.filter((m) => m.project_id === project.id)
      const role = membershipFor(members, project.id, user.id)?.role ?? 'member'
      return {
        project,
        total: pTasks.length,
        done,
        open: pTasks.length - done,
        percent: pTasks.length === 0 ? 0 : Math.round((done / pTasks.length) * 100),
        members: pMembers,
        role,
      }
    })
  }, [workspaceQuery.data, user])

  if (workspaceQuery.isLoading) return <PageLoader label="Loading projects…" />

  if (workspaceQuery.isError) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-xl font-extrabold text-ink">We couldn’t load your projects</h1>
        <p className="mt-2 text-sm text-muted">{errorMessage(workspaceQuery.error)}</p>
        <Button className="mt-5" onClick={() => void workspaceQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  const query = search.trim().toLowerCase()
  const visible = query ? cards.filter((c) => c.project.name.toLowerCase().includes(query)) : cards
  const totalOpen = cards.reduce((sum, c) => sum + c.open, 0)

  return (
    <div className="animate-fade-up space-y-7">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">Projects</p>
          <h1 className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[34px]">
            Everything your crew is building
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {cards.length === 0
              ? 'Create a project to start organizing tasks and conversations.'
              : `${pluralize(cards.length, 'project')} · ${pluralize(totalOpen, 'open task')} across your workspace.`}
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" /> New project
        </Button>
      </header>

      {cards.length === 0 ? (
        <EmptyState
          className="border-stone-300 bg-white py-16 sm:py-20"
          icon={<FolderPlus className="size-6" />}
          title="No projects yet"
          description="Start with something you’re building — an app, a launch, a client project, or even a personal goal. You can invite teammates as soon as it exists."
          action={
            <Button size="lg" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" /> Create your first project
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects…"
                aria-label="Search projects"
                className="h-10 bg-white pl-10"
              />
            </div>
            <p className="text-xs font-semibold text-stone-400">
              {query ? `${visible.length} of ${cards.length} shown` : 'Sorted by newest first'}
            </p>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={<Search className="size-5" />}
              title="No matching projects"
              description={`Nothing matches “${search.trim()}”. Try a different search.`}
              action={
                <Button variant="secondary" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" aria-label="Projects">
              {visible.map(({ project, total, done, open, percent, members, role }) => {
                const isAdmin = role === 'owner' || role === 'admin'
                return (
                  <article
                    key={project.id}
                    className="group relative flex flex-col overflow-hidden rounded-3xl border border-line bg-white p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-pop sm:p-6"
                  >
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-[0.07]"
                      style={{ background: `linear-gradient(135deg, ${project.color}, transparent 75%)` }}
                      aria-hidden="true"
                    />
                    <div className="relative flex items-start justify-between gap-3">
                      <ProjectMark name={project.name} color={project.color} size="lg" />
                      <div className="flex items-center gap-1.5">
                        <Badge
                          className={
                            role === 'owner'
                              ? 'border-brand-200 bg-brand-50 text-brand-700'
                              : role === 'admin'
                                ? 'border-sky-200 bg-sky-50 text-sky-700'
                                : 'border-line bg-stone-50 text-stone-600'
                          }
                        >
                          {ROLE_LABELS[role]}
                        </Badge>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setEditing(project)}
                            className="flex size-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-ink"
                            aria-label={`Edit ${project.name}`}
                            title="Project settings"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="relative mt-5 flex-1">
                      <Link
                        to={`/projects/${project.id}`}
                        className="text-[19px] font-extrabold leading-snug tracking-[-0.02em] text-ink outline-none transition group-hover:text-brand-700"
                      >
                        {project.name}
                      </Link>
                      <p className="mt-2 line-clamp-2 min-h-[2.6rem] text-sm leading-relaxed text-muted">
                        {project.description || 'No description yet. Open the project to add more context.'}
                      </p>
                    </div>

                    <div className="relative mt-5">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-muted">
                          {total === 0 ? 'No tasks yet' : `${done} of ${pluralize(total, 'task')} confirmed`}
                        </span>
                        <span className="font-extrabold text-ink">{percent}%</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${percent}%`, backgroundColor: project.color }}
                        />
                      </div>
                    </div>

                    <div className="relative mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="flex -space-x-2">
                          {members.slice(0, 3).map((m) => (
                            <Avatar
                              key={m.user_id}
                              name={m.profile?.display_name}
                              color={m.profile?.avatar_color}
                              size="sm"
                              className="size-7 text-[10px]"
                            />
                          ))}
                          {members.length > 3 && (
                            <span className="flex size-7 items-center justify-center rounded-full bg-stone-100 text-[10px] font-bold text-stone-500 ring-2 ring-white">
                              +{members.length - 3}
                            </span>
                          )}
                        </div>
                        <span className="hidden text-[11px] font-semibold text-muted xl:inline">
                          {pluralize(members.length, 'member')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/chat?project=${project.id}`}
                          className="flex size-9 items-center justify-center rounded-xl border border-line bg-white text-stone-500 transition hover:border-stone-300 hover:text-ink"
                          aria-label={`Open chat for ${project.name}`}
                          title="Project chat"
                        >
                          <MessageSquare className="size-4" />
                        </Link>
                        <Link
                          to={`/projects/${project.id}`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-3.5 text-[13px] font-bold text-white transition hover:bg-brand-600"
                        >
                          Open <ArrowRight className="size-3.5" />
                        </Link>
                      </div>
                    </div>

                    <div className="relative mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-stone-400">
                      <span className="inline-flex items-center gap-1.5">
                        <ClipboardCheck className="size-3.5" /> {pluralize(open, 'open task')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="size-3.5" /> {CONFIRM_MODE_LABELS[project.confirm_mode].short}
                      </span>
                    </div>
                  </article>
                )
              })}
            </section>
          )}
        </>
      )}

      <ProjectFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(project) => navigate(`/projects/${project.id}`)}
      />
      <ProjectFormModal
        open={!!editing}
        onClose={() => setEditing(null)}
        project={editing}
      />
    </div>
  )
}
