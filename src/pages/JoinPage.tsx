import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Link2,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errors'
import { queryKeys } from '../lib/queries'
import { callRpc } from '../lib/supabase'
import { relativeTime } from '../lib/utils'
import { ROLE_LABELS } from '../lib/workflow'
import type { InvitePreview } from '../types'
import { Avatar, Button, Logo, PageLoader, Spinner } from '../components/ui'
import { ProjectMark } from '../components/ProjectMark'

function JoinShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-paper">
      <div className="bg-dot-grid-dark pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -left-32 -top-40 size-[420px] rounded-full bg-brand-300/25 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-28 size-[420px] rounded-full bg-accent-300/25 blur-3xl"
        aria-hidden="true"
      />
      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" aria-label="BuildCrew home" className="rounded-xl">
          <Logo size={34} theme="light" />
        </Link>
      </header>
      <main className="relative z-10 flex flex-1 items-center justify-center px-5 pb-16 sm:px-8">
        <div className="w-full max-w-[480px]">{children}</div>
      </main>
      <p className="relative z-10 pb-6 text-center text-[11px] font-medium text-stone-400">
        BuildCrew · Plan clearly, confirm together.
      </p>
    </div>
  )
}

function normalizePreview(data: InvitePreview[] | InvitePreview | null): InvitePreview | null {
  if (!data) return null
  if (Array.isArray(data)) return data[0] ?? null
  return data
}

export function JoinPage() {
  const { token } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user, loading: authLoading, signOut } = useAuth()

  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const requestRef = useRef(0)

  const invitePath = `/join/${token ?? ''}`

  useEffect(() => {
    if (authLoading) return
    if (!token || !user) {
      setLoading(false)
      return
    }
    const requestId = ++requestRef.current
    setLoading(true)
    setError(null)
    setPreview(null)
    callRpc<InvitePreview[] | InvitePreview>('get_invite_preview', { p_token: token })
      .then((data) => {
        if (requestRef.current !== requestId) return
        const row = normalizePreview(data)
        if (!row) throw new Error('This invite link is invalid, expired, or has been revoked.')
        setPreview(row)
      })
      .catch((err) => {
        if (requestRef.current !== requestId) return
        setError(errorMessage(err, 'This invite link is invalid, expired, or has been revoked.'))
      })
      .finally(() => {
        if (requestRef.current === requestId) setLoading(false)
      })
    return () => {
      requestRef.current += 1
    }
  }, [token, user, authLoading])

  const acceptInvite = async () => {
    if (!token || joining) return
    setJoinError(null)
    setJoining(true)
    try {
      const projectId = await callRpc<string>('accept_invite', { p_token: token })
      toast.success(
        preview?.already_member ? 'You’re already part of this project' : `You joined ${preview?.project_name ?? 'the project'}!`,
      )
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.workspace }),
        qc.invalidateQueries({ queryKey: queryKeys.channels }),
        qc.invalidateQueries({ queryKey: queryKeys.dmThreads }),
        qc.invalidateQueries({ queryKey: queryKeys.unreadSummary }),
        qc.invalidateQueries({ queryKey: queryKeys.notifications }),
      ])
      navigate(`/projects/${projectId}`, { replace: true })
    } catch (err) {
      setJoinError(errorMessage(err))
      setJoining(false)
    }
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      setSignedOut(true)
      setPreview(null)
      setError(null)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (authLoading) return <PageLoader label="Checking your invite…" />

  // Not signed in (or chose to switch accounts): ask them to sign in / sign up first.
  if (!user || signedOut) {
    const nextQuery = encodeURIComponent(invitePath)
    return (
      <JoinShell>
        <div className="animate-fade-up rounded-3xl border border-line bg-white p-6 shadow-float sm:p-8">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <UserPlus className="size-7" />
          </div>
          <p className="mt-5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">
            You’ve been invited
          </p>
          <h1 className="mt-1.5 text-balance text-[28px] font-extrabold leading-[1.12] tracking-[-0.035em] text-ink">
            Join your crew on BuildCrew
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Someone invited you to collaborate on a project. Sign in or create a free account, then you’ll be able to
            accept the invite and jump straight into the project.
          </p>

          <div className="mt-6 space-y-2.5">
            <Link to={`/login?next=${nextQuery}`} className="block">
              <Button size="lg" className="w-full">
                Sign in to accept <ArrowRight className="size-4" />
              </Button>
            </Link>
            <Link to={`/signup?next=${nextQuery}`} className="block">
              <Button size="lg" variant="secondary" className="w-full">
                Create an account
              </Button>
            </Link>
          </div>

          <div className="mt-6 flex items-start gap-2.5 rounded-2xl bg-stone-50 px-4 py-3.5 text-xs leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <span>Invite links are private. Only share the link with people you want in your project.</span>
          </div>
        </div>
      </JoinShell>
    )
  }

  if (loading) {
    return (
      <JoinShell>
        <div className="flex flex-col items-center justify-center rounded-3xl border border-line bg-white px-6 py-16 text-center shadow-float">
          <Spinner className="size-5 text-brand-600" />
          <p className="mt-3 text-sm font-medium text-muted">Checking your invite link…</p>
        </div>
      </JoinShell>
    )
  }

  if (error || !preview) {
    return (
      <JoinShell>
        <div className="animate-fade-up rounded-3xl border border-line bg-white p-6 text-center shadow-float sm:p-8">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Link2 className="size-7" />
          </div>
          <h1 className="mt-5 text-balance text-[26px] font-extrabold leading-[1.15] tracking-[-0.03em] text-ink">
            This invite link isn’t working
          </h1>
          <p className="mx-auto mt-2.5 max-w-sm text-sm leading-relaxed text-muted">
            {error ?? 'This invite link is invalid, expired, or has been revoked.'}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-stone-400">
            Ask a project owner or admin to send you a fresh link.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link to="/projects">
              <Button variant="secondary" className="w-full">
                Go to my projects
              </Button>
            </Link>
            <Button variant="ghost" onClick={() => void handleSignOut()}>
              Use a different account
            </Button>
          </div>
          <p className="mt-4 text-[11px] font-medium text-stone-400">
            Signed in as {user.email}
          </p>
        </div>
      </JoinShell>
    )
  }

  const roleLabel = ROLE_LABELS[preview.role]

  return (
    <JoinShell>
      <div className="animate-fade-up overflow-hidden rounded-3xl border border-line bg-white shadow-float">
        <div
          className="relative overflow-hidden px-6 pb-6 pt-7 sm:px-8"
          style={{
            background: `linear-gradient(135deg, ${preview.project_color}1f, transparent 78%)`,
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <ProjectMark name={preview.project_name} color={preview.project_color} size="xl" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/80 px-3 py-1.5 text-[11px] font-bold text-stone-600 shadow-sm backdrop-blur">
              <Clock className="size-3.5 text-stone-400" />
              Expires {relativeTime(preview.expires_at)}
            </span>
          </div>
          <p className="mt-5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">
            Project invitation
          </p>
          <h1 className="mt-1.5 text-balance text-[28px] font-extrabold leading-[1.12] tracking-[-0.035em] text-ink sm:text-[32px]">
            Join {preview.project_name}
          </h1>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-relaxed text-muted">
            <Avatar name={preview.inviter_name} color="#5140ec" size="xs" />
            <span>
              <strong className="font-bold text-ink">{preview.inviter_name}</strong> invited you to join as{' '}
              {roleLabel === 'Admin' ? 'an' : 'a'} <strong className="font-bold text-ink">{roleLabel.toLowerCase()}</strong>.
            </span>
          </p>
        </div>

        <div className="border-t border-line px-6 py-6 sm:px-8">
          {joinError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
            >
              {joinError}
            </div>
          )}

          {preview.already_member ? (
            <>
              <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                <p className="text-[13px] leading-relaxed text-emerald-900">
                  You’re already a member of <strong className="font-bold">{preview.project_name}</strong>. You can open
                  the project right away.
                </p>
              </div>
              <Button size="lg" className="mt-5 w-full" onClick={() => void acceptInvite()} loading={joining}>
                Open {preview.project_name} <ArrowRight className="size-4" />
              </Button>
            </>
          ) : (
            <>
              <div className="space-y-3 rounded-2xl border border-line bg-stone-50/70 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-brand-600 shadow-sm">
                    <Users className="size-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-bold text-ink">Work together in one place</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      See the project board, pick up assigned tasks, confirm finished work, and chat in project
                      channels.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-600 shadow-sm">
                    <CheckCircle2 className="size-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-bold text-ink">Your work, clearly tracked</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      Every finished task is confirmed by a teammate before it’s marked done — never by the person who
                      did the work.
                    </p>
                  </div>
                </div>
              </div>

              <Button size="lg" className="mt-5 w-full" onClick={() => void acceptInvite()} loading={joining}>
                {joining ? 'Joining project…' : `Join ${preview.project_name}`}
                {!joining && <ArrowRight className="size-4" />}
              </Button>
            </>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-stone-400">
            <span className="truncate">Signed in as {user.email}</span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="font-bold text-stone-500 underline-offset-2 transition hover:text-ink hover:underline"
            >
              Not you? Switch account
            </button>
          </div>
        </div>
      </div>
    </JoinShell>
  )
}
