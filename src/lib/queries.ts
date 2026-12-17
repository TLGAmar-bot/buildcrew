import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { callRpc, supabase } from './supabase'
import type {
  Channel,
  ChannelMessage,
  ChannelWithProject,
  DirectMessage,
  DmThread,
  NotificationItem,
  Profile,
  Project,
  ProjectInvite,
  ProjectMember,
  Task,
  TaskComment,
  TaskEvent,
  UnreadRow,
  WorkspaceData,
} from '../types'

export const MESSAGE_PAGE_SIZE = 50

export type DmThreadWithProfiles = DmThread & {
  user_a_profile: Profile | null
  user_b_profile: Profile | null
}

type RawMember = Omit<ProjectMember, 'profile'> & { profile: Profile | Profile[] | null }

export const queryKeys = {
  profile: (userId: string) => ['profile', userId] as const,
  workspace: ['workspace'] as const,
  unreadSummary: ['unread-summary'] as const,
  notifications: ['notifications'] as const,
  notificationsUnread: ['notifications', 'unread-count'] as const,
  channels: ['channels'] as const,
  dmThreads: ['dm-threads'] as const,
  channelMessages: (channelId: string) => ['channel-messages', channelId] as const,
  dmMessages: (threadId: string) => ['dm-messages', threadId] as const,
  taskEvents: (taskId: string) => ['task-events', taskId] as const,
  taskComments: (taskId: string) => ['task-comments', taskId] as const,
  projectInvites: (projectId: string) => ['project-invites', projectId] as const,
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export function useProfile(userId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.profile(userId ?? 'anonymous'),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_color, created_at, updated_at')
        .eq('id', userId!)
        .maybeSingle()
      if (error) throw error
      return (data as Profile | null) ?? null
    },
  })
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { display_name: string; avatar_color: string }) =>
      callRpc<Profile>('update_profile', {
        p_display_name: input.display_name,
        p_avatar_color: input.avatar_color,
      }),
    onSuccess: (profile) => {
      qc.setQueryData(queryKeys.profile(profile.id), profile)
      void qc.invalidateQueries({ queryKey: queryKeys.workspace })
    },
  })
}

// ---------------------------------------------------------------------------
// Workspace: all projects, members, and tasks visible to the signed-in user
// ---------------------------------------------------------------------------

export function useWorkspace() {
  return useQuery({
    queryKey: queryKeys.workspace,
    queryFn: async (): Promise<WorkspaceData> => {
      const [projectsRes, membersRes, tasksRes] = await Promise.all([
        supabase.from('projects').select('*').order('created_at', { ascending: false }),
        supabase
          .from('project_members')
          .select(
            'project_id, user_id, role, joined_at, profile:profiles!project_members_user_id_fkey(id, display_name, avatar_color)',
          )
          .order('joined_at', { ascending: true }),
        supabase.from('tasks').select('*').order('created_at', { ascending: false }),
      ])
      if (projectsRes.error) throw projectsRes.error
      if (membersRes.error) throw membersRes.error
      if (tasksRes.error) throw tasksRes.error

      const projects = (projectsRes.data ?? []) as Project[]
      const rawMembers = (membersRes.data ?? []) as unknown as RawMember[]
      const profiles: Record<string, Profile> = {}
      const members: ProjectMember[] = rawMembers.map((row) => {
        const profile = Array.isArray(row.profile) ? (row.profile[0] ?? null) : row.profile
        if (profile) profiles[profile.id] = profile
        return { ...row, profile }
      })
      const tasks = (tasksRes.data ?? []) as Task[]
      return { projects, members, tasks, profiles }
    },
  })
}

// ---------------------------------------------------------------------------
// Read state & notifications
// ---------------------------------------------------------------------------

export function useUnreadSummary() {
  return useQuery({
    queryKey: queryKeys.unreadSummary,
    queryFn: async (): Promise<UnreadRow[]> => {
      const rows = await callRpc<UnreadRow[]>('get_unread_summary')
      return (rows ?? []).map((r) => ({ ...r, unread_count: Number(r.unread_count) || 0 }))
    },
  })
}

export function unreadMaps(rows: UnreadRow[] | undefined) {
  const channels: Record<string, number> = {}
  const dms: Record<string, number> = {}
  for (const row of rows ?? []) {
    if (row.unread_count <= 0) continue
    if (row.kind === 'channel') channels[row.ref_id] = row.unread_count
    if (row.kind === 'dm') dms[row.ref_id] = row.unread_count
  }
  return { channels, dms }
}

export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: async (): Promise<NotificationItem[]> => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data ?? []) as NotificationItem[]
    },
  })
}

export function useUnreadNotificationCount() {
  return useQuery({
    queryKey: queryKeys.notificationsUnread,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null)
      if (error) throw error
      return count ?? 0
    },
  })
}

export function useMarkNotificationRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (notificationId: string) =>
      callRpc<void>('mark_notification_read', { p_notification_id: notificationId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notifications })
    },
  })
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => callRpc<void>('mark_all_notifications_read'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notifications })
    },
  })
}

// ---------------------------------------------------------------------------
// Chat lists
// ---------------------------------------------------------------------------

export function useChannels() {
  return useQuery({
    queryKey: queryKeys.channels,
    queryFn: async (): Promise<ChannelWithProject[]> => {
      const { data, error } = await supabase
        .from('channels')
        .select('*, project:projects!channels_project_id_fkey(id, name, color)')
        .is('archived_at', null)
        .order('created_at', { ascending: true })
      if (error) throw error
      const rows = (data ?? []) as unknown as Array<Channel & { project: ChannelWithProject['project'] | ChannelWithProject['project'][] }>
      return rows.map((row) => ({
        ...row,
        project: Array.isArray(row.project) ? (row.project[0] ?? null) : row.project,
      }))
    },
  })
}

export function useDmThreads() {
  return useQuery({
    queryKey: queryKeys.dmThreads,
    queryFn: async (): Promise<DmThreadWithProfiles[]> => {
      const { data, error } = await supabase
        .from('dm_threads')
        .select(
          '*, user_a_profile:profiles!dm_threads_user_a_fkey(id, display_name, avatar_color), user_b_profile:profiles!dm_threads_user_b_fkey(id, display_name, avatar_color)',
        )
        .order('last_message_at', { ascending: false })
      if (error) throw error
      const rows = (data ?? []) as unknown as Array<
        DmThread & {
          user_a_profile: Profile | Profile[] | null
          user_b_profile: Profile | Profile[] | null
        }
      >
      return rows.map((row) => ({
        ...row,
        user_a_profile: Array.isArray(row.user_a_profile) ? (row.user_a_profile[0] ?? null) : row.user_a_profile,
        user_b_profile: Array.isArray(row.user_b_profile) ? (row.user_b_profile[0] ?? null) : row.user_b_profile,
      }))
    },
  })
}

export function useProjectInvites(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.projectInvites(projectId),
    enabled,
    queryFn: async (): Promise<ProjectInvite[]> => {
      const { data, error } = await supabase
        .from('project_invites')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as ProjectInvite[]
    },
  })
}

// ---------------------------------------------------------------------------
// Messages (paginated, newest page first)
// ---------------------------------------------------------------------------

type PageParam = string | null

function useInfiniteMessagesQuery<T extends { created_at: string }>(
  key: QueryKey,
  enabled: boolean,
  fetchPage: (cursor: string | null) => Promise<T[]>,
) {
  return useInfiniteQuery<T[], Error, InfiniteData<T[], PageParam>, QueryKey, PageParam>({
    queryKey: key,
    enabled,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const rows = await fetchPage(pageParam)
      return rows.slice().reverse()
    },
    getNextPageParam: (lastPage) =>
      lastPage.length === MESSAGE_PAGE_SIZE ? (lastPage[0]?.created_at ?? undefined) : undefined,
  })
}

export function useChannelMessages(channelId: string | null) {
  return useInfiniteMessagesQuery<ChannelMessage>(queryKeys.channelMessages(channelId ?? 'none'), !!channelId, async (cursor) => {
    let query = supabase
      .from('channel_messages')
      .select('*')
      .eq('channel_id', channelId!)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_PAGE_SIZE)
    if (cursor) query = query.lt('created_at', cursor)
    const { data, error } = await query
    if (error) throw error
    return (data ?? []) as ChannelMessage[]
  })
}

export function useDmMessages(threadId: string | null) {
  return useInfiniteMessagesQuery<DirectMessage>(queryKeys.dmMessages(threadId ?? 'none'), !!threadId, async (cursor) => {
    let query = supabase
      .from('direct_messages')
      .select('*')
      .eq('thread_id', threadId!)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_PAGE_SIZE)
    if (cursor) query = query.lt('created_at', cursor)
    const { data, error } = await query
    if (error) throw error
    return (data ?? []) as DirectMessage[]
  })
}

/** Flattens newest-page-first infinite pages into oldest → newest order. */
export function flattenMessagePages<T>(pages: T[][] | undefined): T[] {
  if (!pages) return []
  return pages.slice().reverse().flatMap((page) => page)
}

type Timestamped = { id: string; created_at: string }

export function appendMessageToCache<T extends Timestamped>(
  qc: QueryClient,
  key: QueryKey,
  message: T,
) {
  qc.setQueryData<InfiniteData<T[], PageParam>>(key, (old) => {
    if (!old) return old
    if (old.pages.some((page) => page.some((m) => m.id === message.id))) return old
    return {
      ...old,
      pages: old.pages.map((page, index) => (index === 0 ? [...page, message] : page)),
    }
  })
}

export function updateMessageInCache<T extends Timestamped>(
  qc: QueryClient,
  key: QueryKey,
  message: Partial<T> & { id: string },
) {
  qc.setQueryData<InfiniteData<T[], PageParam>>(key, (old) => {
    if (!old) return old
    return {
      ...old,
      pages: old.pages.map((page) => page.map((m) => (m.id === message.id ? { ...m, ...message } : m))),
    }
  })
}

export function removeMessageFromCache<T extends Timestamped>(
  qc: QueryClient,
  key: QueryKey,
  messageId: string,
) {
  qc.setQueryData<InfiniteData<T[], PageParam>>(key, (old) => {
    if (!old) return old
    return {
      ...old,
      pages: old.pages.map((page) => page.filter((m) => m.id !== messageId)),
    }
  })
}

// ---------------------------------------------------------------------------
// Task activity & comments
// ---------------------------------------------------------------------------

export function useTaskEvents(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskEvents(taskId ?? 'none'),
    enabled: !!taskId,
    queryFn: async (): Promise<TaskEvent[]> => {
      const { data, error } = await supabase
        .from('task_events')
        .select('*')
        .eq('task_id', taskId!)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as TaskEvent[]
    },
  })
}

export function useTaskComments(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskComments(taskId ?? 'none'),
    enabled: !!taskId,
    queryFn: async (): Promise<TaskComment[]> => {
      const { data, error } = await supabase
        .from('task_comments')
        .select('*')
        .eq('task_id', taskId!)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as TaskComment[]
    },
  })
}
