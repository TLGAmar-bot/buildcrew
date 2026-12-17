import type {
  ConfirmMode,
  Project,
  ProjectMember,
  ProjectRole,
  Task,
  TaskEventType,
  TaskPriority,
  TaskStatus,
} from '../types'

export const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'submitted', 'done']

export const STATUS_META: Record<TaskStatus, { label: string; hint: string; badge: string; dot: string; soft: string }> = {
  todo: {
    label: 'To do',
    hint: 'Ready to be picked up',
    badge: 'border-stone-200 bg-stone-100 text-stone-700',
    dot: 'bg-stone-400',
    soft: 'bg-stone-100 text-stone-600',
  },
  in_progress: {
    label: 'In progress',
    hint: 'Being worked on',
    badge: 'border-sky-200 bg-sky-50 text-sky-700',
    dot: 'bg-sky-500',
    soft: 'bg-sky-50 text-sky-700',
  },
  submitted: {
    label: 'In review',
    hint: 'Waiting for a teammate to confirm',
    badge: 'border-amber-200 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
    soft: 'bg-amber-50 text-amber-800',
  },
  done: {
    label: 'Done',
    hint: 'Confirmed complete',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500',
    soft: 'bg-emerald-50 text-emerald-700',
  },
}

export const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent']

export const PRIORITY_META: Record<TaskPriority, { label: string; badge: string; dot: string }> = {
  low: { label: 'Low', badge: 'border-stone-200 bg-white text-stone-500', dot: 'bg-stone-300' },
  medium: { label: 'Medium', badge: 'border-sky-200 bg-sky-50 text-sky-700', dot: 'bg-sky-500' },
  high: { label: 'High', badge: 'border-orange-200 bg-orange-50 text-orange-700', dot: 'bg-orange-500' },
  urgent: { label: 'Urgent', badge: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
}

export const ROLE_LABELS: Record<ProjectRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
}

export const CONFIRM_MODE_LABELS: Record<ConfirmMode, { title: string; short: string; description: string }> = {
  reviewer: {
    title: 'Reviewer confirms',
    short: 'Reviewer or admin confirms',
    description:
      'The assignee submits the task. The chosen reviewer, or any project owner/admin (never the assignee), confirms or sends it back.',
  },
  any_member: {
    title: 'Any teammate confirms',
    short: 'Any teammate can confirm',
    description:
      'The assignee submits the task. Any other member of this project can confirm it as done or send it back.',
  },
}

export const EVENT_LABELS: Record<TaskEventType, string> = {
  created: 'created this task',
  assigned: 'updated the assignment',
  started: 'started working on it',
  submitted: 'submitted it for review',
  confirmed: 'confirmed it as done',
  rejected: 'requested changes',
  reopened: 'reopened the task',
}

export function membershipFor(
  members: ProjectMember[],
  projectId: string,
  userId: string | null | undefined,
): ProjectMember | undefined {
  if (!userId) return undefined
  return members.find((m) => m.project_id === projectId && m.user_id === userId)
}

export function isProjectAdmin(members: ProjectMember[], projectId: string, userId: string | null | undefined) {
  const role = membershipFor(members, projectId, userId)?.role
  return role === 'owner' || role === 'admin'
}

export function canManageAssignees(
  task: Task,
  members: ProjectMember[],
  userId: string | null | undefined,
) {
  if (!userId) return false
  const member = membershipFor(members, task.project_id, userId)
  if (!member) return false
  return member.role === 'owner' || member.role === 'admin' || task.created_by === userId
}

export function canEditTask(task: Task, members: ProjectMember[], userId: string | null | undefined) {
  if (!userId) return false
  const member = membershipFor(members, task.project_id, userId)
  if (!member) return false
  return member.role === 'owner' || member.role === 'admin' || task.created_by === userId || task.assignee_id === userId
}

export function canDeleteTask(task: Task, members: ProjectMember[], userId: string | null | undefined) {
  if (!userId) return false
  const member = membershipFor(members, task.project_id, userId)
  if (!member) return false
  return member.role === 'owner' || member.role === 'admin' || task.created_by === userId
}

/**
 * Mirrors the database rule in private.can_confirm_task.
 * The assignee can never confirm their own task.
 */
export function canConfirmTask(
  task: Task,
  project: Pick<Project, 'id' | 'confirm_mode'>,
  members: ProjectMember[],
  userId: string | null | undefined,
) {
  if (!userId || !task.assignee_id) return false
  if (task.assignee_id === userId) return false
  const member = membershipFor(members, project.id, userId)
  if (!member) return false
  if (project.confirm_mode === 'any_member') return true
  return member.role === 'owner' || member.role === 'admin' || task.reviewer_id === userId
}

export function canReopenTask(
  task: Task,
  members: ProjectMember[],
  userId: string | null | undefined,
) {
  if (!userId || task.status !== 'done') return false
  return isProjectAdmin(members, task.project_id, userId) || task.confirmed_by === userId
}

export function canStartTask(task: Task, members: ProjectMember[], userId: string | null | undefined) {
  if (!userId) return false
  if (!task.assignee_id) return false
  return (
    task.assignee_id === userId ||
    task.created_by === userId ||
    isProjectAdmin(members, task.project_id, userId)
  )
}

/** Returns the member IDs who can currently confirm a submitted task. */
export function possibleConfirmers(
  task: Task,
  project: Pick<Project, 'id' | 'confirm_mode'>,
  members: ProjectMember[],
  actorId?: string | null,
) {
  if (!task.assignee_id) return []
  return members
    .filter((m) => {
      if (m.project_id !== project.id) return false
      if (m.user_id === task.assignee_id) return false
      if (actorId && m.user_id === actorId) return false
      if (project.confirm_mode === 'any_member') return true
      return m.role === 'owner' || m.role === 'admin' || m.user_id === task.reviewer_id
    })
    .map((m) => m.user_id)
}
