import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '../lib/errors'
import { queryKeys } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import { cn } from '../lib/utils'
import { canManageAssignees, PRIORITIES, PRIORITY_META } from '../lib/workflow'
import type { Project, ProjectMember, Task, TaskPriority } from '../types'
import { Button, Field, Input, Modal, Select, Textarea } from './ui'

export function TaskFormModal({
  open,
  onClose,
  project,
  members,
  currentUserId,
  task,
  defaultStatusHint,
}: {
  open: boolean
  onClose: () => void
  project: Project
  members: ProjectMember[]
  currentUserId: string
  task?: Task | null
  defaultStatusHint?: string
}) {
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [reviewerId, setReviewerId] = useState('')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [dueDate, setDueDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const projectMembers = useMemo(
    () =>
      members
        .filter((m) => m.project_id === project.id)
        .slice()
        .sort((a, b) => (a.profile?.display_name ?? '').localeCompare(b.profile?.display_name ?? '')),
    [members, project.id],
  )

  const canAssign = !task || canManageAssignees(task, members, currentUserId)
  const lockedDone = task?.status === 'done'
  const assigneeChanged = !!task && (assigneeId || null) !== task.assignee_id
  const willResetReview =
    !!task && assigneeChanged && (task.status === 'submitted' || task.status === 'in_progress')

  useEffect(() => {
    if (!open) return
    setTitle(task?.title ?? '')
    setDescription(task?.description ?? '')
    setAssigneeId(task?.assignee_id ?? '')
    setReviewerId(task?.reviewer_id ?? '')
    setPriority(task?.priority ?? 'medium')
    setDueDate(task?.due_date ?? '')
    setError(null)
    setSaving(false)
  }, [open, task])

  const handleAssigneeChange = (value: string) => {
    setAssigneeId(value)
    if (value && reviewerId === value) setReviewerId('')
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setError(null)
    if (!title.trim()) {
      setError('Give the task a clear title.')
      return
    }
    if (reviewerId && reviewerId === assigneeId) {
      setError('The reviewer must be someone other than the assignee.')
      return
    }
    setSaving(true)
    try {
      if (task) {
        await callRpc<Task>('update_task', {
          p_task_id: task.id,
          p_title: title.trim(),
          p_description: description.trim(),
          p_assignee_id: assigneeId || null,
          p_reviewer_id: reviewerId || null,
          p_priority: priority,
          p_due_date: dueDate || null,
        })
        if (willResetReview) {
          toast.success('Task reassigned and moved back to To do')
        } else {
          toast.success('Task updated')
        }
        await qc.invalidateQueries({ queryKey: queryKeys.taskEvents(task.id) })
      } else {
        await callRpc<Task>('create_task', {
          p_project_id: project.id,
          p_title: title.trim(),
          p_description: description.trim(),
          p_assignee_id: assigneeId || null,
          p_reviewer_id: reviewerId || null,
          p_priority: priority,
          p_due_date: dueDate || null,
        })
        toast.success(assigneeId && assigneeId !== currentUserId ? 'Task created and assigned' : 'Task created')
      }
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const reviewerCandidates = projectMembers.filter((m) => m.user_id !== assigneeId)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? 'Edit task' : 'Create a task'}
      description={
        task
          ? 'Update the details. Workflow changes like submitting and confirming happen from the task panel.'
          : `Add a task to ${project.name}${defaultStatusHint ? ` · starts in To do` : ''}.`
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={saving}>
            {task ? 'Save changes' : 'Create task'}
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
          >
            {error}
          </div>
        )}

        <Field label="Task title" htmlFor="task-title">
          <Input
            id="task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Design the sign-up screen"
            maxLength={160}
            required
          />
        </Field>

        <Field label="Description" htmlFor="task-description" optional>
          <Textarea
            id="task-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add context, acceptance criteria, or links your teammate needs."
            maxLength={5000}
            className="min-h-24"
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Assignee"
            htmlFor="task-assignee"
            hint={
              !canAssign && task
                ? 'Only the task creator or a project admin can reassign.'
                : lockedDone
                  ? 'Reopen this task to change who is assigned.'
                  : 'The person doing the work.'
            }
          >
            <Select
              id="task-assignee"
              value={assigneeId}
              onChange={(e) => handleAssigneeChange(e.target.value)}
              disabled={!canAssign || lockedDone}
            >
              <option value="">Unassigned</option>
              {projectMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.profile?.display_name ?? 'Former member'}
                  {m.user_id === currentUserId ? ' (you)' : ''}
                </option>
              ))}
            </Select>
          </Field>

          {project.confirm_mode === 'reviewer' ? (
            <Field
              label="Reviewer"
              htmlFor="task-reviewer"
              hint={
                !canAssign && task
                  ? 'Only the task creator or a project admin can change the reviewer.'
                  : lockedDone
                    ? 'Reopen this task to change the reviewer.'
                    : 'Leave blank and project owners/admins can confirm.'
              }
            >
              <Select
                id="task-reviewer"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                disabled={!canAssign || lockedDone}
              >
                <option value="">Owners & admins can confirm</option>
                {reviewerCandidates.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.profile?.display_name ?? 'Former member'}
                    {m.user_id === currentUserId ? ' (you)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="flex flex-col justify-end">
              <div className="flex items-start gap-2.5 rounded-xl border border-line bg-stone-50 px-3.5 py-3 text-xs leading-relaxed text-muted">
                <Info className="mt-0.5 size-4 shrink-0 text-stone-400" />
                <span>Any project member other than the assignee can confirm tasks in this project.</span>
              </div>
            </div>
          )}
        </div>

        {willResetReview && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-amber-900">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>
              Changing the assignee cancels any pending or in-progress work and moves this task back to{' '}
              <strong>To do</strong> for the new assignee.
            </span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priority">
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Priority">
              {PRIORITIES.map((p) => {
                const meta = PRIORITY_META[p]
                const selected = priority === p
                return (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPriority(p)}
                    className={cn(
                      'flex h-11 items-center justify-center gap-1.5 rounded-xl border px-1.5 text-xs font-bold transition',
                      selected
                        ? 'border-ink bg-ink text-white shadow-sm'
                        : 'border-line bg-white text-stone-500 hover:border-stone-300 hover:bg-stone-50',
                    )}
                  >
                    <span
                      className={cn('size-1.5 rounded-full', selected ? 'bg-white' : meta.dot)}
                      aria-hidden="true"
                    />
                    {meta.label}
                  </button>
                )
              })}
            </div>
          </Field>

          <Field label="Due date" htmlFor="task-due" optional>
            <Input
              id="task-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="h-11"
            />
          </Field>
        </div>
      </form>
    </Modal>
  )
}
