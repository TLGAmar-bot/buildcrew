import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BadgeCheck,
  Check,
  Download,
  KeyRound,
  LogOut,
  Mail,
  MonitorSmartphone,
  Save,
  Share,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { useInstall } from '../contexts/InstallContext'
import { errorMessage } from '../lib/errors'
import { useProfile, useUpdateProfile } from '../lib/queries'
import { supabase } from '../lib/supabase'
import { AVATAR_COLORS, appUrl, cn, initials } from '../lib/utils'
import { Button, Field, Input, PageLoader } from '../components/ui'

function SettingsCard({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-line bg-white shadow-card">
      <div className="flex items-start gap-3.5 border-b border-line px-5 py-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-extrabold text-ink">{title}</h2>
          {description && <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p>}
        </div>
      </div>
      <div className="px-5 py-5">{children}</div>
    </section>
  )
}

export function SettingsPage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const profileQuery = useProfile(user?.id)
  const updateProfile = useUpdateProfile()
  const { canInstall, installed, ios, promptInstall } = useInstall()

  const profile = profileQuery.data ?? null
  const [displayName, setDisplayName] = useState('')
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0])
  const [formError, setFormError] = useState<string | null>(null)
  const [initialized, setInitialized] = useState(false)
  const [sendingReset, setSendingReset] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!profile || initialized) return
    setDisplayName(profile.display_name)
    setAvatarColor(profile.avatar_color)
    setInitialized(true)
  }, [profile, initialized])

  if (profileQuery.isLoading && !profile) return <PageLoader label="Loading your settings…" />

  if (profileQuery.isError && !profile) {
    return (
      <div className="mx-auto max-w-lg py-20 text-center">
        <h1 className="text-xl font-extrabold text-ink">We couldn’t load your profile</h1>
        <p className="mt-2 text-sm text-muted">
          {errorMessage(profileQuery.error, 'Check your connection and try again.')}
        </p>
        <Button className="mt-5" onClick={() => void profileQuery.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  if (!user) return null

  const savedName = profile?.display_name ?? ''
  const savedColor = profile?.avatar_color ?? AVATAR_COLORS[0]
  const dirty = displayName !== savedName || avatarColor !== savedColor
  const previewName = displayName.trim() || savedName || user.email?.split('@')[0] || 'Teammate'
  const email = user.email ?? ''

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (updateProfile.isPending) return
    setFormError(null)
    const trimmed = displayName.trim()
    if (trimmed.length < 2) {
      setFormError('Your display name needs at least 2 characters.')
      return
    }
    if (trimmed.length > 60) {
      setFormError('Your display name can be at most 60 characters.')
      return
    }
    try {
      await updateProfile.mutateAsync({ display_name: trimmed, avatar_color: avatarColor })
      setDisplayName(trimmed)
      toast.success('Profile updated')
    } catch (err) {
      setFormError(errorMessage(err))
    }
  }

  const resetForm = () => {
    setDisplayName(savedName)
    setAvatarColor(savedColor)
    setFormError(null)
  }

  const sendPasswordReset = async () => {
    if (!email || sendingReset) return
    setSendingReset(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: appUrl('reset-password'),
      })
      if (error) throw error
      toast.success('Password reset email sent', {
        description: `Check ${email} for a link to choose a new password.`,
      })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSendingReset(false)
    }
  }

  const install = async () => {
    if (installing) return
    setInstalling(true)
    try {
      const outcome = await promptInstall()
      if (outcome === 'accepted') toast.success('BuildCrew was installed on your device.')
      if (outcome === 'unavailable') toast.info('Installation isn’t available from this browser menu right now.')
    } catch (err) {
      toast.error(errorMessage(err, 'Installation wasn’t available right now.'))
    } finally {
      setInstalling(false)
    }
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (err) {
      toast.error(errorMessage(err))
      setSigningOut(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl animate-fade-up space-y-7">
      <header>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">Settings</p>
        <h1 className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[34px]">
          Your profile & preferences
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Choose how you show up to your crew, manage your account, and install BuildCrew on your devices.
        </p>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <SettingsCard
            icon={<UserRound className="size-5" />}
            title="Profile"
            description="This is how teammates see you on tasks, comments, and in chat."
          >
            <form onSubmit={onSubmit} className="space-y-6">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-rose-700"
                >
                  {formError}
                </div>
              )}

              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div
                  className="flex size-20 shrink-0 select-none items-center justify-center rounded-full text-2xl font-extrabold text-white shadow-[0_14px_28px_-16px_rgba(27,25,23,0.6)] ring-4 ring-white"
                  style={{ backgroundColor: avatarColor }}
                  aria-label={`Avatar preview for ${previewName}`}
                >
                  {initials(previewName)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-extrabold tracking-[-0.02em] text-ink">{previewName}</p>
                  <p className="mt-0.5 truncate text-sm font-medium text-muted">{email}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {profile?.created_at && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-1 text-[10px] font-bold text-stone-500">
                        <BadgeCheck className="size-3 text-brand-500" /> Crew member since{' '}
                        {new Date(profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <Field label="Display name" htmlFor="settings-name" hint="Use the name your teammates know you by.">
                <Input
                  id="settings-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Alex Morgan"
                  autoComplete="name"
                  maxLength={60}
                  disabled={updateProfile.isPending}
                  required
                />
              </Field>

              <Field label="Avatar color" hint="Pick a color that makes your avatar easy to spot.">
                <div className="flex flex-wrap gap-2.5 pt-1" role="radiogroup" aria-label="Avatar color">
                  {AVATAR_COLORS.map((color) => {
                    const selected = avatarColor === color
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={`Avatar color ${color}`}
                        onClick={() => setAvatarColor(color)}
                        disabled={updateProfile.isPending}
                        className={cn(
                          'flex size-9 items-center justify-center rounded-full text-white transition-transform hover:scale-105 disabled:opacity-60',
                          selected && 'ring-2 ring-ink ring-offset-2',
                        )}
                        style={{ backgroundColor: color }}
                      >
                        {selected && <Check className="size-4" strokeWidth={3} />}
                      </button>
                    )
                  })}
                </div>
              </Field>

              <div className="flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-end">
                {dirty && (
                  <Button variant="ghost" onClick={resetForm} disabled={updateProfile.isPending}>
                    Reset
                  </Button>
                )}
                <Button type="submit" loading={updateProfile.isPending} disabled={!dirty}>
                  {!updateProfile.isPending && <Save className="size-4" />}
                  Save changes
                </Button>
              </div>
            </form>
          </SettingsCard>
        </div>

        <div className="space-y-6">
          <SettingsCard
            icon={<Mail className="size-5" />}
            title="Account"
            description="Your sign-in email and password."
          >
            <div className="space-y-4">
              <div>
                <p className="text-[13px] font-semibold text-ink">Email address</p>
                <div className="mt-1.5 flex items-center gap-2.5 rounded-xl border border-line bg-stone-50 px-3.5 py-2.5">
                  <Mail className="size-4 shrink-0 text-stone-400" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-600">{email}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-stone-400 shadow-sm">
                    Sign-in email
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-line bg-stone-50/60 px-4 py-3.5">
                <div className="flex items-start gap-3">
                  <KeyRound className="mt-0.5 size-4 shrink-0 text-stone-400" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold text-ink">Password</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      We’ll email you a secure link to choose a new password. You’ll stay signed in on this device.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={() => void sendPasswordReset()}
                      loading={sendingReset}
                    >
                      {!sendingReset && <Mail className="size-3.5" />}
                      Send password reset email
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </SettingsCard>

          <SettingsCard
            icon={<MonitorSmartphone className="size-5" />}
            title="Install BuildCrew"
            description="Use BuildCrew like a native app, with its own window and home-screen icon."
          >
            {installed ? (
              <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
                <BadgeCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-[13px] font-bold text-emerald-900">Installed on this device</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-emerald-800/80">
                    You’re running BuildCrew in its standalone app window.
                  </p>
                </div>
              </div>
            ) : canInstall ? (
              <div>
                <p className="text-[13px] leading-relaxed text-muted">
                  Install BuildCrew to launch it from your home screen, dock, or desktop and get a clean, distraction-free
                  window.
                </p>
                <Button className="mt-4 w-full" onClick={() => void install()} loading={installing}>
                  {!installing && <Download className="size-4" />}
                  Install app
                </Button>
              </div>
            ) : ios ? (
              <div className="space-y-3">
                <p className="text-[13px] leading-relaxed text-muted">
                  On iPhone and iPad, install BuildCrew from Safari:
                </p>
                <ol className="space-y-2.5">
                  <li className="flex items-start gap-3 rounded-xl border border-line bg-stone-50/70 px-3.5 py-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-extrabold text-ink shadow-sm">
                      1
                    </span>
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-stone-700">
                      Tap the <Share className="size-4 text-brand-600" /> Share button in Safari
                    </span>
                  </li>
                  <li className="flex items-start gap-3 rounded-xl border border-line bg-stone-50/70 px-3.5 py-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-extrabold text-ink shadow-sm">
                      2
                    </span>
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-stone-700">
                      <Smartphone className="size-4 text-brand-600" /> Choose “Add to Home Screen”
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[13px] leading-relaxed text-muted">
                  Your browser hasn’t offered an install prompt yet. You can usually install from the browser menu —
                  look for <strong className="font-bold text-ink">Install app</strong> or{' '}
                  <strong className="font-bold text-ink">Add to Home screen</strong>.
                </p>
                <p className="text-xs leading-relaxed text-muted">
                  Tip: installation works best in Chrome or Edge over HTTPS (or on localhost). Once installed, the app
                  shell opens offline, though changes and messages still need a connection.
                </p>
              </div>
            )}
          </SettingsCard>

          <section className="rounded-2xl border border-line bg-white p-5 shadow-card">
            <div className="flex items-start gap-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-500">
                <ShieldCheck className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-extrabold text-ink">Session</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Signed in as <strong className="font-semibold text-stone-600">{email}</strong>. Signing out clears
                  cached workspace data from this device.
                </p>
                <Button
                  variant="secondary"
                  className="mt-4"
                  onClick={() => void handleSignOut()}
                  loading={signingOut}
                >
                  {!signingOut && <LogOut className="size-4" />}
                  Sign out
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
