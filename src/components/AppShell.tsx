import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  AtSign,
  Bell,
  BellRing,
  CheckCheck,
  CircleCheck,
  ClipboardCheck,
  Download,
  House,
  LayoutGrid,
  LogOut,
  MessageCircle,
  MessageSquare,
  RotateCcw,
  Settings,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { useAuth } from '../contexts/AuthContext'
import { useInstall } from '../contexts/InstallContext'
import {
  queryKeys,
  unreadMaps,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useProfile,
  useUnreadNotificationCount,
  useUnreadSummary,
  useWorkspace,
} from '../lib/queries'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { cn, relativeTime } from '../lib/utils'
import type { NotificationItem, NotificationType } from '../types'
import { Avatar, Logo, Spinner } from './ui'
import { OfflineBanner } from './PWAStatus'

// ---------------------------------------------------------------------------
// Realtime cache invalidation for workspace-wide data
// ---------------------------------------------------------------------------

function RealtimeBridge({ userId }: { userId: string }) {
  const qc = useQueryClient()

  useEffect(() => {
    const channel = supabase
      .channel(`workspace-sync-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.workspace })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_events' }, () => {
        void qc.invalidateQueries({ queryKey: ['task-events'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_comments' }, () => {
        void qc.invalidateQueries({ queryKey: ['task-comments'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.workspace })
        void qc.invalidateQueries({ queryKey: queryKeys.channels })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.workspace })
        void qc.invalidateQueries({ queryKey: queryKeys.channels })
        void qc.invalidateQueries({ queryKey: queryKeys.dmThreads })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'channels' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.channels })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'channel_messages' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.unreadSummary })
        void qc.invalidateQueries({ queryKey: queryKeys.dmThreads })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.notifications })
      })
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [qc, userId])

  return null
}

// ---------------------------------------------------------------------------
// Notifications popover
// ---------------------------------------------------------------------------

const notificationVisual: Record<NotificationType, { icon: LucideIcon; className: string }> = {
  task_assigned: { icon: ClipboardCheck, className: 'bg-brand-50 text-brand-600' },
  task_submitted: { icon: BellRing, className: 'bg-amber-50 text-amber-700' },
  task_confirmed: { icon: CircleCheck, className: 'bg-emerald-50 text-emerald-700' },
  task_rejected: { icon: RotateCcw, className: 'bg-rose-50 text-rose-600' },
  task_reopened: { icon: RotateCcw, className: 'bg-sky-50 text-sky-700' },
  task_comment: { icon: MessageCircle, className: 'bg-violet-50 text-violet-700' },
  invite_accepted: { icon: UserPlus, className: 'bg-teal-50 text-teal-700' },
  dm_message: { icon: AtSign, className: 'bg-sky-50 text-sky-700' },
}

function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const panelRef = useRef<HTMLDivElement>(null)
  const { data: notifications = [], isLoading, isError, refetch } = useNotifications()
  const markRead = useMarkNotificationRead()
  const markAll = useMarkAllNotificationsRead()
  const unreadCount = notifications.filter((n) => !n.read_at).length

  useEffect(() => {
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node
      if (panelRef.current && !panelRef.current.contains(target)) {
        const trigger = document.getElementById('notifications-trigger')
        if (trigger && trigger.contains(target)) return
        onClose()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
    }
  }, [onClose])

  const openNotification = (item: NotificationItem) => {
    if (!item.read_at) markRead.mutate(item.id)
    onClose()
    navigate(item.link)
  }

  return (
    <div
      ref={panelRef}
      className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(390px,calc(100vw-24px))] origin-top-right animate-pop overflow-hidden rounded-2xl border border-line bg-white shadow-pop"
      role="dialog"
      aria-label="Notifications"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
        <div>
          <p className="text-sm font-extrabold text-ink">Notifications</p>
          <p className="text-[11px] font-medium text-muted">
            {unreadCount > 0 ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}` : 'You’re all caught up'}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAll.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })}
            disabled={markAll.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold text-brand-600 transition hover:bg-brand-50 disabled:opacity-50"
          >
            {markAll.isPending ? <Spinner className="size-3.5" /> : <CheckCheck className="size-3.5" />}
            Mark all read
          </button>
        )}
      </div>

      <div className="scrollbar-slim max-h-[min(460px,65svh)] overflow-y-auto overscroll-contain">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Spinner /> Loading notifications…
          </div>
        ) : isError ? (
          <div className="px-4 py-8 text-center text-sm text-muted">
            <p>We couldn’t load your notifications.</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-2 font-bold text-brand-600 hover:underline"
            >
              Try again
            </button>
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
              <Bell className="size-5" />
            </div>
            <p className="mt-3 text-sm font-bold text-ink">Nothing here yet</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Assignments, review updates, comments, and messages will show up here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {notifications.map((item) => {
              const visual = notificationVisual[item.type] ?? {
                icon: Bell,
                className: 'bg-stone-100 text-stone-600',
              }
              const Icon = visual.icon
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openNotification(item)}
                    className={cn(
                      'flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-stone-50',
                      !item.read_at && 'bg-brand-50/40',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
                        visual.className,
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[13px] font-bold leading-snug text-ink">{item.title}</span>
                        {!item.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />}
                      </span>
                      {item.body && (
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted">{item.body}</span>
                      )}
                      <span className="mt-1 block text-[11px] font-medium text-stone-400">
                        {relativeTime(item.created_at)}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------

const primaryNav = [
  { to: '/', label: 'My Work', icon: House, end: true },
  { to: '/projects', label: 'Projects', icon: LayoutGrid, end: false },
  { to: '/chat', label: 'Chat', icon: MessageSquare, end: false },
]

const mobileNav = [
  { to: '/', label: 'My Work', icon: House, end: true },
  { to: '/projects', label: 'Projects', icon: LayoutGrid, end: false },
  { to: '/chat', label: 'Chat', icon: MessageSquare, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
]

export function AppShell() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { canInstall, promptInstall } = useInstall()
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [installing, setInstalling] = useState(false)

  const profileQuery = useProfile(user?.id)
  const workspaceQuery = useWorkspace()
  const unreadQuery = useUnreadSummary()
  const notificationCountQuery = useUnreadNotificationCount()

  const workspace = workspaceQuery.data
  const projects = workspace?.projects ?? []
  const profile = profileQuery.data ?? (user ? workspace?.profiles[user.id] : null) ?? null
  const displayName = profile?.display_name ?? user?.email?.split('@')[0] ?? 'Teammate'
  const email = user?.email ?? ''

  const unread = unreadMaps(unreadQuery.data)
  const totalChatUnread =
    Object.values(unread.channels).reduce((sum, n) => sum + n, 0) + Object.values(unread.dms).reduce((sum, n) => sum + n, 0)
  const notificationCount = notificationCountQuery.data ?? 0

  useEffect(() => {
    setNotificationsOpen(false)
  }, [location.pathname])

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSigningOut(false)
    }
  }

  const handleInstall = async () => {
    if (installing) return
    setInstalling(true)
    try {
      const outcome = await promptInstall()
      if (outcome === 'accepted') toast.success('BuildCrew was installed on your device.')
    } catch (err) {
      toast.error(errorMessage(err, 'Installation was not available right now.'))
    } finally {
      setInstalling(false)
    }
  }

  if (!user) return null

  return (
    <div className="min-h-svh bg-paper">
      <RealtimeBridge userId={user.id} />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[272px] flex-col bg-sidebar text-white lg:flex">
        <div className="flex h-[72px] shrink-0 items-center px-6">
          <Link to="/" aria-label="BuildCrew home" className="rounded-xl">
            <Logo size={34} theme="dark" />
          </Link>
        </div>

        <nav className="scrollbar-none flex-1 overflow-y-auto px-3.5 pb-4" aria-label="Main navigation">
          <div className="space-y-1">
            {primaryNav.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                      isActive
                        ? 'bg-white/[0.09] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]'
                        : 'text-white/55 hover:bg-white/[0.05] hover:text-white',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={cn('size-[18px]', isActive ? 'text-brand-300' : 'text-white/45')} />
                      <span className="flex-1">{item.label}</span>
                      {item.to === '/chat' && totalChatUnread > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-400 px-1.5 text-[10px] font-extrabold text-sidebar">
                          {totalChatUnread > 99 ? '99+' : totalChatUnread}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              )
            })}
          </div>

          <div className="mt-7">
            <div className="flex items-center justify-between px-3 pb-2">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/35">Your projects</p>
              <Link
                to="/projects"
                className="rounded-md px-1 text-[11px] font-bold text-white/40 transition hover:text-white"
              >
                All
              </Link>
            </div>
            {workspaceQuery.isLoading ? (
              <div className="space-y-2 px-3 py-1.5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-4 animate-pulse rounded-md bg-white/[0.06]" />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <p className="px-3 py-1.5 text-xs leading-relaxed text-white/35">
                No projects yet. Create one to get your crew started.
              </p>
            ) : (
              <div className="space-y-0.5">
                {projects.map((project) => {
                  const active = location.pathname === `/projects/${project.id}`
                  return (
                    <Link
                      key={project.id}
                      to={`/projects/${project.id}`}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-semibold transition',
                        active ? 'bg-white/[0.07] text-white' : 'text-white/55 hover:bg-white/[0.05] hover:text-white',
                      )}
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-[4px]"
                        style={{ backgroundColor: project.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{project.name}</span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        </nav>

        <div className="shrink-0 space-y-2 border-t border-sidebar-line px-3.5 pb-4 pt-3.5">
          {canInstall && (
            <button
              type="button"
              onClick={handleInstall}
              disabled={installing}
              className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left text-[13px] font-semibold text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
            >
              {installing ? <Spinner className="size-4" /> : <Download className="size-4 text-accent-400" />}
              Install BuildCrew
            </button>
          )}

          <div className="flex items-center gap-2.5 rounded-2xl bg-white/[0.05] p-2.5">
            <Link
              to="/settings"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl outline-none transition hover:opacity-90"
            >
              <Avatar
                name={displayName}
                color={profile?.avatar_color ?? '#6b5af6'}
                size="md"
                className="ring-sidebar"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-white">{displayName}</span>
                <span className="block truncate text-[11px] font-medium text-white/40">{email}</span>
              </span>
            </Link>
            <Link
              to="/settings"
              aria-label="Profile settings"
              title="Profile settings"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white/40 transition hover:bg-white/10 hover:text-white"
            >
              <Settings className="size-4" />
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Sign out"
              title="Sign out"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white/40 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              {signingOut ? <Spinner className="size-4" /> : <LogOut className="size-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main column */}
      <div className="min-h-svh lg:pl-[272px]">
        <OfflineBanner />
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line/70 bg-paper px-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/" className="rounded-xl lg:hidden" aria-label="BuildCrew home">
              <Logo size={30} theme="light" />
            </Link>
            <p className="hidden text-[13px] font-semibold text-muted lg:block">
              {format(new Date(), 'EEEE, MMMM d')}
            </p>
          </div>

          <div className="relative flex items-center gap-1.5 sm:gap-2.5">
            {canInstall && (
              <button
                type="button"
                onClick={handleInstall}
                disabled={installing}
                className="mr-1 hidden h-9 items-center gap-2 rounded-xl border border-line bg-white px-3.5 text-[13px] font-bold text-ink shadow-[0_1px_2px_rgba(27,25,23,0.04)] transition hover:border-stone-300 sm:inline-flex"
              >
                {installing ? <Spinner className="size-4" /> : <Download className="size-4 text-brand-600" />}
                Install app
              </button>
            )}

            <button
              id="notifications-trigger"
              type="button"
              onClick={() => setNotificationsOpen((open) => !open)}
              aria-label={
                notificationCount > 0 ? `Notifications, ${notificationCount} unread` : 'Notifications'
              }
              aria-expanded={notificationsOpen}
              className={cn(
                'relative flex size-10 items-center justify-center rounded-xl border border-transparent text-stone-500 transition hover:border-line hover:bg-white hover:text-ink',
                notificationsOpen && 'border-line bg-white text-ink shadow-sm',
              )}
            >
              <Bell className="size-[19px]" />
              {notificationCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white ring-2 ring-paper">
                  {notificationCount > 9 ? '9+' : notificationCount}
                </span>
              )}
            </button>

            <Link
              to="/settings"
              className="flex items-center gap-2.5 rounded-xl p-1 pr-2 transition hover:bg-white"
              aria-label="Your profile settings"
            >
              <Avatar
                name={displayName}
                color={profile?.avatar_color ?? '#6b5af6'}
                size="sm"
                className="ring-transparent"
              />
              <span className="hidden max-w-32 truncate text-[13px] font-bold text-ink md:block">{displayName}</span>
            </Link>

            {notificationsOpen && <NotificationsPanel onClose={() => setNotificationsOpen(false)} />}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="safe-x grid h-16 grid-cols-4">
          {mobileNav.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'relative flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition',
                    isActive ? 'text-brand-600' : 'text-stone-400 hover:text-stone-600',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative">
                      <Icon className="size-[21px]" strokeWidth={isActive ? 2.4 : 2} />
                      {item.to === '/chat' && totalChatUnread > 0 && (
                        <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                          {totalChatUnread > 9 ? '9+' : totalChatUnread}
                        </span>
                      )}
                    </span>
                    {item.label}
                    {isActive && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-brand-600" />}
                  </>
                )}
              </NavLink>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
