import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errors'
import { appUrl } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { Avatar, Button, Field, Input, Logo, Spinner } from '../components/ui'

export function safeNext(raw: string | null) {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/'
  return raw
}

function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-paper lg:grid lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar px-12 py-11 text-white lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="bg-dot-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -left-32 -top-32 size-[420px] rounded-full bg-brand-600/35 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-40 -right-24 size-[460px] rounded-full bg-accent-500/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <Logo size={36} />
        </div>

        <div className="relative z-10 my-10 max-w-[540px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white/75">
            <Sparkles className="size-3.5 text-accent-400" />
            Projects, tasks & chat for small crews
          </div>
          <h1 className="mt-6 text-balance text-[44px] font-extrabold leading-[1.04] tracking-[-0.045em] xl:text-[52px]">
            Build together.
            <br />
            Confirm the work.
            <br />
            <span className="text-accent-400">Ship it.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/60">
            One calm place for your crew to plan what’s next, hand out tasks, double-check finished work, and talk it
            through.
          </p>

          <div className="mt-9 rounded-[22px] border border-white/10 bg-white/[0.055] p-4 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.8)] backdrop-blur-sm">
            <div className="flex items-center justify-between px-1.5 pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/55">
                <span className="size-2 rounded-full bg-emerald-400" />
                Launch week board
              </div>
              <div className="flex -space-x-1.5">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#E0652B] text-[9px] font-bold ring-2 ring-sidebar">
                  MK
                </span>
                <span className="flex size-6 items-center justify-center rounded-full bg-[#0E8F84] text-[9px] font-bold ring-2 ring-sidebar">
                  JL
                </span>
                <span className="flex size-6 items-center justify-center rounded-full bg-[#4F3FF0] text-[9px] font-bold ring-2 ring-sidebar">
                  AS
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-sidebar-soft p-3.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/10 px-2 py-1 text-[10px] font-bold text-sky-300">
                  <span className="size-1.5 rounded-full bg-sky-400" /> In progress
                </span>
                <p className="mt-2.5 text-[13px] font-semibold leading-snug text-white/90">Polish the onboarding flow</p>
                <div className="mt-3 flex items-center justify-between text-[10px] text-white/40">
                  <span>Maya K.</span>
                  <span>Due Fri</span>
                </div>
              </div>
              <div className="rounded-2xl bg-sidebar-soft p-3.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-300">
                  <span className="size-1.5 rounded-full bg-amber-400" /> In review
                </span>
                <p className="mt-2.5 text-[13px] font-semibold leading-snug text-white/90">Set up the release checklist</p>
                <div className="mt-3 flex items-center justify-between text-[10px] text-white/40">
                  <span>Jordan L.</span>
                  <span>Review by Alex</span>
                </div>
              </div>
              <div className="col-span-2 flex items-center justify-between rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.08] px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-6 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-white/90">Write launch notes</p>
                    <p className="text-[10px] text-white/45">Confirmed by Alex · just now</p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-400/15 px-2 py-1 text-[10px] font-bold text-emerald-300">Done</span>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-white/45">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-white/60" /> Two-step task confirmation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MessageSquare className="size-4 text-white/60" /> Real-time team chat
          </span>
        </div>
      </aside>

      <main className="flex min-h-svh flex-col px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pt-6 sm:px-8 lg:px-12">
        <div className="lg:hidden">
          <Logo size={34} theme="light" />
        </div>
        <div className="flex flex-1 items-center justify-center py-8 sm:py-10">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>
        <p className="text-center text-[11px] font-medium text-stone-400">
          BuildCrew · Plan clearly, confirm together.
        </p>
      </main>
    </div>
  )
}

function PasswordInput({
  id,
  value,
  onChange,
  placeholder = 'At least 8 characters',
  autoComplete,
  name,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoComplete?: string
  name?: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="pr-11"
        required
        minLength={8}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-ink"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
    >
      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-rose-500" />
      {message}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

export function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const { user, loading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true })
  }, [user, loading, navigate, next])

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setSubmitting(true)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })
      if (signInError) throw signInError
      navigate(next, { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const signupHref = next !== '/' ? `/signup?next=${encodeURIComponent(next)}` : '/signup'

  return (
    <AuthShell>
      <div className="animate-fade-up">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
          Welcome back
        </span>
        <h2 className="mt-4 text-[32px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink">
          Sign in to your crew
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Pick up where you left off — your tasks and conversations are waiting.
        </p>

        <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
          <FormError message={error} />
          <Field label="Email address" htmlFor="login-email">
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="h-12 pl-10"
                required
              />
            </div>
          </Field>
          <Field
            label="Password"
            htmlFor="login-password"
            hint={undefined}
          >
            <div>
              <PasswordInput
                id="login-password"
                value={password}
                onChange={setPassword}
                placeholder="Your password"
                autoComplete="current-password"
              />
            </div>
          </Field>
          <div className="-mt-1 flex justify-end">
            <Link
              to={next !== '/' ? `/forgot-password?next=${encodeURIComponent(next)}` : '/forgot-password'}
              className="text-[13px] font-semibold text-brand-600 transition hover:text-brand-700"
            >
              Forgot password?
            </Link>
          </div>
          <Button type="submit" size="lg" className="h-12 w-full text-[15px]" loading={submitting}>
            Sign in
            {!submitting && <ArrowRight className="size-4" />}
          </Button>
        </form>

        <div className="mt-8 border-t border-line pt-6 text-center text-sm text-muted">
          New to BuildCrew?{' '}
          <Link to={signupHref} className="font-bold text-brand-600 transition hover:text-brand-700">
            Create an account
          </Link>
        </div>
      </div>
    </AuthShell>
  )
}

// ---------------------------------------------------------------------------
// Sign up
// ---------------------------------------------------------------------------

export function SignupPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const { user, loading } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsConfirmation, setNeedsConfirmation] = useState(false)

  useEffect(() => {
    if (!loading && user && !needsConfirmation) navigate(next, { replace: true })
  }, [user, loading, navigate, next, needsConfirmation])

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    const trimmedName = displayName.trim()
    if (trimmedName.length < 2) {
      setError('Tell your crew what to call you (at least 2 characters).')
      return
    }
    if (password.length < 8) {
      setError('Your password needs to be at least 8 characters long.')
      return
    }
    setSubmitting(true)
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: { display_name: trimmedName },
          emailRedirectTo: appUrl(),
        },
      })
      if (signUpError) throw signUpError
      if (data.session) {
        toast.success('Welcome to BuildCrew!')
        navigate(next, { replace: true })
      } else {
        setNeedsConfirmation(true)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const loginHref = next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login'

  if (needsConfirmation) {
    return (
      <AuthShell>
        <div className="animate-fade-up text-center sm:text-left">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 sm:mx-0">
            <Mail className="size-7" />
          </div>
          <h2 className="mt-5 text-[30px] font-extrabold leading-[1.12] tracking-[-0.035em] text-ink">
            Check your inbox
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            We sent a confirmation link to <span className="font-bold text-ink">{email.trim().toLowerCase()}</span>.
            Open it to activate your account, then sign in.
          </p>
          <div className="mt-7 space-y-3">
            <Link to={loginHref} className="block">
              <Button size="lg" className="w-full">
                Go to sign in
              </Button>
            </Link>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                setNeedsConfirmation(false)
                setSubmitting(false)
              }}
            >
              Use a different email
            </Button>
          </div>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell>
      <div className="animate-fade-up">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
          Start building together
        </span>
        <h2 className="mt-4 text-[32px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink">
          Create your account
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Set up your profile in seconds. You can create a project and invite your crew right after.
        </p>

        <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
          <FormError message={error} />
          <Field label="Your name" htmlFor="signup-name">
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                id="signup-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Alex Morgan"
                autoComplete="name"
                maxLength={60}
                className="h-12 pl-10"
                required
              />
            </div>
          </Field>
          <Field label="Email address" htmlFor="signup-email">
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <Input
                id="signup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="h-12 pl-10"
                required
              />
            </div>
          </Field>
          <Field label="Password" htmlFor="signup-password" hint="Use at least 8 characters.">
            <div>
              <PasswordInput
                id="signup-password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
              />
            </div>
          </Field>
          <Button type="submit" size="lg" className="h-12 w-full text-[15px]" loading={submitting}>
            Create my account
            {!submitting && <ArrowRight className="size-4" />}
          </Button>
        </form>

        <div className="mt-8 border-t border-line pt-6 text-center text-sm text-muted">
          Already have an account?{' '}
          <Link to={loginHref} className="font-bold text-brand-600 transition hover:text-brand-700">
            Sign in
          </Link>
        </div>
      </div>
    </AuthShell>
  )
}

// ---------------------------------------------------------------------------
// Forgot password
// ---------------------------------------------------------------------------

export function ForgotPasswordPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setSubmitting(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: appUrl('reset-password'),
      })
      if (resetError) throw resetError
      setSent(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const loginHref = next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login'

  return (
    <AuthShell>
      {sent ? (
        <div className="animate-fade-up">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="size-7" />
          </div>
          <h2 className="mt-5 text-[30px] font-extrabold leading-[1.12] tracking-[-0.035em] text-ink">
            Reset link sent
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            If an account exists for <span className="font-bold text-ink">{email.trim().toLowerCase()}</span>, you’ll
            receive an email with a link to choose a new password.
          </p>
          <Link to={loginHref} className="mt-7 block">
            <Button size="lg" className="w-full">
              <ArrowLeft className="size-4" /> Back to sign in
            </Button>
          </Link>
        </div>
      ) : (
        <div className="animate-fade-up">
          <Link
            to={loginHref}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted transition hover:text-ink"
          >
            <ArrowLeft className="size-4" /> Back to sign in
          </Link>
          <h2 className="mt-5 text-[32px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink">
            Forgot your password?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Enter the email you use for BuildCrew and we’ll send you a link to set a new password.
          </p>
          <form onSubmit={onSubmit} className="mt-7 space-y-5">
            <FormError message={error} />
            <Field label="Email address" htmlFor="forgot-email">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
                <Input
                  id="forgot-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="h-12 pl-10"
                  required
                />
              </div>
            </Field>
            <Button type="submit" size="lg" className="h-12 w-full" loading={submitting}>
              Send reset link
            </Button>
          </form>
        </div>
      )}
    </AuthShell>
  )
}

// ---------------------------------------------------------------------------
// Reset password
// ---------------------------------------------------------------------------

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const { session, loading } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    if (password.length < 8) {
      setError('Your new password needs to be at least 8 characters long.')
      return
    }
    if (password !== confirm) {
      setError('Those passwords don’t match. Try typing them again.')
      return
    }
    setSubmitting(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      setDone(true)
      toast.success('Password updated. You’re signed in.')
      window.setTimeout(() => navigate('/', { replace: true }), 900)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <AuthShell>
        <div className="flex items-center gap-2 text-sm text-muted">
          <Spinner /> Checking your reset link…
        </div>
      </AuthShell>
    )
  }

  if (!session) {
    return (
      <AuthShell>
        <div className="animate-fade-up">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <LockKeyhole className="size-7" />
          </div>
          <h2 className="mt-5 text-[30px] font-extrabold leading-[1.12] tracking-[-0.035em] text-ink">
            This reset link isn’t active
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Reset links can only be used once and expire after a short time. Request a fresh link and try again.
          </p>
          <Link to="/forgot-password" className="mt-7 block">
            <Button size="lg" className="w-full">
              Request a new link
            </Button>
          </Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell>
      <div className="animate-fade-up">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
          Almost there
        </span>
        <h2 className="mt-4 text-[32px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink">
          Choose a new password
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Pick something you haven’t used before. You’ll stay signed in on this device.
        </p>
        {done ? (
          <div className="mt-7 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="size-5" /> Password updated. Taking you to your workspace…
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-7 space-y-5">
            <FormError message={error} />
            <Field label="New password" htmlFor="reset-password" hint="At least 8 characters.">
              <div>
                <PasswordInput
                  id="reset-password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                />
              </div>
            </Field>
            <Field label="Confirm new password" htmlFor="reset-confirm">
              <Input
                id="reset-confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Type it again"
                autoComplete="new-password"
                className="h-11"
                required
              />
            </Field>
            <Button type="submit" size="lg" className="h-12 w-full" loading={submitting}>
              Update password
            </Button>
          </form>
        )}
      </div>
    </AuthShell>
  )
}

// Small helper used by the profile settings page when previewing avatars.
export function ProfilePreview({ name, color }: { name: string; color: string }) {
  return <Avatar name={name} color={color} size="xl" />
}
