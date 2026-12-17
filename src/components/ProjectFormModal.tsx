import { useEffect, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '../lib/errors'
import { queryKeys } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import { cn, PROJECT_COLORS } from '../lib/utils'
import { CONFIRM_MODE_LABELS } from '../lib/workflow'
import type { ConfirmMode, Project } from '../types'
import { Button, Field, Input, Modal, Textarea } from './ui'

export function ProjectFormModal({
  open,
  onClose,
  project,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  project?: Project | null
  onSaved?: (project: Project) => void
}) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState(PROJECT_COLORS[0])
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>('reviewer')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(project?.name ?? '')
    setDescription(project?.description ?? '')
    setColor(project?.color ?? PROJECT_COLORS[0])
    setConfirmMode(project?.confirm_mode ?? 'reviewer')
    setError(null)
    setSaving(false)
  }, [open, project])

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setError(null)
    if (!name.trim()) {
      setError('Give your project a name.')
      return
    }
    setSaving(true)
    try {
      let saved: Project
      if (project) {
        saved = await callRpc<Project>('update_project', {
          p_project_id: project.id,
          p_name: name.trim(),
          p_description: description.trim(),
          p_color: color,
          p_confirm_mode: confirmMode,
        })
        toast.success('Project updated')
      } else {
        saved = await callRpc<Project>('create_project', {
          p_name: name.trim(),
          p_description: description.trim(),
          p_color: color,
          p_confirm_mode: confirmMode,
        })
        toast.success('Project created — invite your crew next')
      }
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      onSaved?.(saved)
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
      onClose={onClose}
      title={project ? 'Project settings' : 'Create a new project'}
      description={
        project
          ? 'Update how this project looks and how finished tasks get confirmed.'
          : 'Give your crew a home for the work. You can invite people right after.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={saving}>
            {project ? 'Save changes' : 'Create project'}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={onSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
          >
            {error}
          </div>
        )}

        <Field label="Project name" htmlFor="project-name">
          <Input
            id="project-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Mobile app launch"
            maxLength={80}
            required
          />
        </Field>

        <Field label="Short description" htmlFor="project-description" optional>
          <Textarea
            id="project-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What are you building, and what does success look like?"
            maxLength={500}
            className="min-h-20"
          />
        </Field>

        <Field label="Project color" hint="Used for the project icon and mentions across the app.">
          <div className="flex flex-wrap gap-2.5 pt-1">
            {PROJECT_COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setColor(swatch)}
                aria-label={`Choose color ${swatch}`}
                aria-pressed={color === swatch}
                className={cn(
                  'flex size-9 items-center justify-center rounded-full text-white transition-transform hover:scale-105',
                  color === swatch && 'ring-2 ring-ink ring-offset-2',
                )}
                style={{ backgroundColor: swatch }}
              >
                {color === swatch && <Check className="size-4" strokeWidth={3} />}
              </button>
            ))}
          </div>
        </Field>

        <fieldset>
          <legend className="text-[13px] font-semibold text-ink">How should completed tasks be confirmed?</legend>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            In both modes the assignee submits their work, and a different person confirms it. You can change this later.
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Task confirmation mode">
            {(['reviewer', 'any_member'] as ConfirmMode[]).map((mode) => {
              const meta = CONFIRM_MODE_LABELS[mode]
              const selected = confirmMode === mode
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setConfirmMode(mode)}
                  className={cn(
                    'rounded-2xl border p-4 text-left transition',
                    selected
                      ? 'border-brand-400 bg-brand-50/70 shadow-[0_0_0_3px_rgba(107,90,246,0.08)]'
                      : 'border-line bg-white hover:border-stone-300 hover:bg-stone-50',
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{meta.title}</span>
                    <span
                      className={cn(
                        'flex size-5 items-center justify-center rounded-full border-2 transition',
                        selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white',
                      )}
                    >
                      {selected && <Check className="size-3" strokeWidth={3.5} />}
                    </span>
                  </span>
                  <span className="mt-1.5 block text-xs leading-relaxed text-muted">{meta.description}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
