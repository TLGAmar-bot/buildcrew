import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  Link2,
  LogOut,
  ShieldCheck,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '../lib/errors'
import { queryKeys, useProjectInvites } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import { copyText, formatShortDate, inviteLink, pluralize, relativeTime } from '../lib/utils'
import { ROLE_LABELS } from '../lib/workflow'
import type { Project, ProjectInvite, ProjectMember, ProjectRole } from '../types'
import { Avatar, Button, ConfirmDialog, Select, Spinner } from './ui'

export function ProjectMembers({
  project,
  members,
  currentUserId,
  myRole,
}: {
  project: Project
  members: ProjectMember[]
  currentUserId: string
  myRole: ProjectRole
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const isAdmin = myRole === 'owner' || myRole === 'admin'
  const isOwner = myRole === 'owner'

  const invitesQuery = useProjectInvites(project.id, isAdmin)
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member')
  const [expiresDays, setExpiresDays] = useState(7)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<ProjectMember | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)

  const activeInvites = useMemo(
    () =>
      (invitesQuery.data ?? []).filter(
        (invite) => !invite.revoked_at && new Date(invite.expires_at).getTime() > Date.now(),
      ),
    [invitesQuery.data],
  )

  const createInvite = async () => {
    if (creating) return
    setCreating(true)
    try {
      await callRpc<ProjectInvite>('create_invite', {
        p_project_id: project.id,
        p_role: inviteRole,
        p_expires_in_days: expiresDays,
      })
      await qc.invalidateQueries({ queryKey: queryKeys.projectInvites(project.id) })
      toast.success('Invite link created — copy it and send it to your teammate')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCreating(false)
    }
  }

  const copyInvite = async (invite: ProjectInvite) => {
    try {
      await copyText(inviteLink(invite.token))
      setCopiedId(invite.id)
      toast.success('Invite link copied')
      window.setTimeout(() => setCopiedId((id) => (id === invite.id ? null : id)), 2000)
    } catch {
      toast.error('Couldn’t copy automatically. Select and copy the link manually.')
    }
  }

  const revokeInvite = async (invite: ProjectInvite) => {
    if (busyId) return
    setBusyId(invite.id)
    try {
      await callRpc('revoke_invite', { p_invite_id: invite.id })
      await qc.invalidateQueries({ queryKey: queryKeys.projectInvites(project.id) })
      toast.success('Invite link revoked')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const changeRole = async (member: ProjectMember, role: 'admin' | 'member') => {
    if (busyId) return
    setBusyId(member.user_id)
    try {
      await callRpc('set_member_role', {
        p_project_id: project.id,
        p_user_id: member.user_id,
        p_role: role,
      })
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      toast.success(`${member.profile?.display_name ?? 'Member'} is now ${role === 'admin' ? 'an admin' : 'a member'}`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const removeMember = async () => {
    if (!removeTarget || busyId) return
    setBusyId(removeTarget.user_id)
    try {
      await callRpc('remove_project_member', {
        p_project_id: project.id,
        p_user_id: removeTarget.user_id,
      })
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      toast.success(`${removeTarget.profile?.display_name ?? 'Member'} was removed from the project`)
      setRemoveTarget(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const leaveProject = async () => {
    if (busyId) return
    setBusyId('leave')
    try {
      await callRpc('leave_project', { p_project_id: project.id })
      toast.success(`You left ${project.name}`)
      setLeaveOpen(false)
      await qc.invalidateQueries({ queryKey: queryKeys.workspace })
      qc.removeQueries({ queryKey: queryKeys.projectInvites(project.id) })
      navigate('/projects', { replace: true })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const canRemove = (member: ProjectMember) => {
    if (member.user_id === currentUserId) return false
    if (member.role === 'owner') return false
    if (isOwner) return true
    if (myRole === 'admin') return member.role === 'member'
    return false
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h2 className="text-[15px] font-extrabold text-ink">Project crew</h2>
              <p className="mt-0.5 text-xs font-medium text-muted">
                {pluralize(members.length, 'member')} · roles control who can invite, manage, and confirm
              </p>
            </div>
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Users className="size-4" />
            </span>
          </div>

          {members.length === 1 && (
            <div className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-amber-700" />
              <p className="text-[13px] leading-relaxed text-amber-900">
                <strong className="font-bold">Confirmation needs a second person.</strong> Tasks can be created and
                submitted now, but someone else needs to join before any task can be confirmed as done.
              </p>
            </div>
          )}

          <ul className="divide-y divide-line/70">
            {members.map((member) => {
              const name = member.profile?.display_name ?? 'Former member'
              const own = member.user_id === currentUserId
              const busy = busyId === member.user_id
              return (
                <li key={member.user_id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <Avatar name={name} color={member.profile?.avatar_color} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                      <span className="truncate">{name}</span>
                      {own && (
                        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-extrabold text-brand-700">
                          You
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-muted">
                      Joined {formatShortDate(member.joined_at)} · {ROLE_LABELS[member.role]}
                    </p>
                  </div>

                  {isOwner && member.role !== 'owner' ? (
                    <Select
                      aria-label={`Role for ${name}`}
                      value={member.role}
                      onChange={(e) => void changeRole(member, e.target.value as 'admin' | 'member')}
                      disabled={busy}
                      wrapperClassName="w-28"
                      className="h-9 rounded-lg text-xs font-bold"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </Select>
                  ) : (
                    <span
                      className={
                        member.role === 'owner'
                          ? 'rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700'
                          : member.role === 'admin'
                            ? 'rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700'
                            : 'rounded-full border border-line bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-stone-600'
                      }
                    >
                      {ROLE_LABELS[member.role]}
                    </span>
                  )}

                  {canRemove(member) && (
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(member)}
                      disabled={busy}
                      className="flex size-9 items-center justify-center rounded-xl text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      aria-label={`Remove ${name} from project`}
                      title="Remove from project"
                    >
                      {busy ? <Spinner className="size-4" /> : <UserMinus className="size-4" />}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>

          {!isOwner && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-stone-50/60 px-5 py-4">
              <p className="text-xs leading-relaxed text-muted">
                Leaving removes your access and unassigns your tasks. Your past messages stay in the project.
              </p>
              <Button variant="secondary" size="sm" onClick={() => setLeaveOpen(true)}>
                <LogOut className="size-3.5" /> Leave project
              </Button>
            </div>
          )}
        </section>
      </div>

      <div className="space-y-6">
        {isAdmin ? (
          <section className="rounded-2xl border border-line bg-white shadow-card">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[15px] font-extrabold text-ink">Invite teammates</h2>
                <p className="mt-0.5 text-xs font-medium text-muted">
                  Create a link and share it however you like — no email setup needed.
                </p>
              </div>
              <span className="flex size-9 items-center justify-center rounded-xl bg-accent-100 text-accent-600">
                <UserPlus className="size-4" />
              </span>
            </div>

            <div className="space-y-4 px-5 py-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="invite-role" className="text-[12px] font-semibold text-ink">
                    Role
                  </label>
                  <Select
                    id="invite-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'member' | 'admin')}
                    className="mt-1.5 h-10"
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="invite-expiry" className="text-[12px] font-semibold text-ink">
                    Expires
                  </label>
                  <Select
                    id="invite-expiry"
                    value={String(expiresDays)}
                    onChange={(e) => setExpiresDays(Number(e.target.value))}
                    className="mt-1.5 h-10"
                  >
                    <option value="1">In 1 day</option>
                    <option value="3">In 3 days</option>
                    <option value="7">In 7 days</option>
                    <option value="14">In 14 days</option>
                    <option value="30">In 30 days</option>
                  </Select>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {inviteRole === 'admin'
                  ? 'Admins can invite people, create channels, edit project settings, and confirm tasks in reviewer mode.'
                  : 'Members can create and work on tasks, comment, chat, and confirm in any-teammate mode.'}
              </p>
              <Button className="w-full" onClick={() => void createInvite()} loading={creating}>
                {creating ? (
                  'Creating link…'
                ) : (
                  <>
                    <Link2 className="size-4" /> Create invite link
                  </>
                )}
              </Button>
            </div>

            <div className="border-t border-line px-5 py-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[12px] font-bold uppercase tracking-[0.08em] text-stone-400">Active links</h3>
                {activeInvites.length > 0 && (
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-500">
                    {activeInvites.length}
                  </span>
                )}
              </div>
              {invitesQuery.isLoading ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-muted">
                  <Spinner className="size-3.5" /> Loading invites…
                </div>
              ) : invitesQuery.isError ? (
                <p className="mt-3 text-xs text-muted">
                  Invites couldn’t be loaded.{' '}
                  <button
                    type="button"
                    onClick={() => void invitesQuery.refetch()}
                    className="font-bold text-brand-600 hover:underline"
                  >
                    Try again
                  </button>
                </p>
              ) : activeInvites.length === 0 ? (
                <p className="mt-2.5 text-xs leading-relaxed text-muted">
                  No active invite links. Create one above and copy it from here.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {activeInvites.map((invite) => {
                    const link = inviteLink(invite.token)
                    const copied = copiedId === invite.id
                    return (
                      <li key={invite.id} className="rounded-2xl border border-line bg-stone-50/70 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[12px] font-bold text-ink">
                              Join as {ROLE_LABELS[invite.role].toLowerCase()}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-muted">
                              Expires {relativeTime(invite.expires_at)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              size="sm"
                              variant={copied ? 'success' : 'secondary'}
                              onClick={() => void copyInvite(invite)}
                              aria-label="Copy invite link"
                            >
                              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                              {copied ? 'Copied' : 'Copy'}
                            </Button>
                            <button
                              type="button"
                              onClick={() => void revokeInvite(invite)}
                              disabled={busyId === invite.id}
                              className="flex size-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                              aria-label="Revoke invite link"
                              title="Revoke link"
                            >
                              {busyId === invite.id ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
                            </button>
                          </div>
                        </div>
                        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-line bg-white px-2.5 py-2">
                          <Link2 className="size-3.5 shrink-0 text-stone-400" />
                          <input
                            readOnly
                            value={link}
                            aria-label="Invite link URL"
                            onFocus={(e) => e.currentTarget.select()}
                            className="min-w-0 flex-1 truncate bg-transparent text-[11px] font-medium text-stone-500 outline-none"
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-line bg-white p-5 shadow-card">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <ShieldCheck className="size-4" />
            </span>
            <h2 className="mt-3 text-[15px] font-extrabold text-ink">Your role: {ROLE_LABELS[myRole]}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              You can create tasks, work on your assignments, confirm tasks when the project allows it, and chat with
              everyone here. Ask a project owner or admin if you need to invite someone.
            </p>
          </section>
        )}

        <section className="rounded-2xl border border-line bg-white p-5 shadow-card">
          <h2 className="text-[15px] font-extrabold text-ink">How roles work</h2>
          <ul className="mt-3 space-y-3 text-[13px] leading-relaxed text-muted">
            <li className="flex gap-2.5">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" />
              <span>
                <strong className="font-bold text-ink">Owner</strong> — full control, including roles, settings, and
                deleting the project.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-sky-500" />
              <span>
                <strong className="font-bold text-ink">Admin</strong> — invites people, manages channels and settings,
                and can confirm tasks in reviewer mode.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-stone-400" />
              <span>
                <strong className="font-bold text-ink">Member</strong> — creates and works on tasks, comments, chats,
                and confirms when the project is set to any-teammate.
              </span>
            </li>
          </ul>
        </section>
      </div>

      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => void removeMember()}
        title="Remove this teammate?"
        description={
          <>
            <strong className="font-bold text-ink">
              {removeTarget?.profile?.display_name ?? 'This member'}
            </strong>{' '}
            will lose access to {project.name}. Their assigned tasks and review duties will be cleared and moved back
            to To do where needed. Their past messages stay visible.
          </>
        }
        confirmLabel="Remove member"
        loading={!!removeTarget && busyId === removeTarget.user_id}
      />

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        onConfirm={() => void leaveProject()}
        title={`Leave ${project.name}?`}
        description="You’ll lose access to this project’s tasks, channels, and chat history. Any tasks assigned to you or waiting for your review will be unassigned."
        confirmLabel="Leave project"
        loading={busyId === 'leave'}
      />
    </div>
  )
}
