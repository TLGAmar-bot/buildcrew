export type ProjectRole = 'owner' | 'admin' | 'member'
export type ConfirmMode = 'reviewer' | 'any_member'
export type TaskStatus = 'todo' | 'in_progress' | 'submitted' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'
export type TaskEventType =
  | 'created'
  | 'assigned'
  | 'started'
  | 'submitted'
  | 'confirmed'
  | 'rejected'
  | 'reopened'

export type Profile = {
  id: string
  display_name: string
  avatar_color: string
  created_at?: string
  updated_at?: string
}

export type Project = {
  id: string
  name: string
  description: string
  color: string
  confirm_mode: ConfirmMode
  owner_id: string
  created_at: string
  updated_at: string
}

export type ProjectMember = {
  project_id: string
  user_id: string
  role: ProjectRole
  joined_at: string
  profile: Profile | null
}

export type Task = {
  id: string
  project_id: string
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  assignee_id: string | null
  reviewer_id: string | null
  created_by: string
  due_date: string | null
  submitted_at: string | null
  completed_at: string | null
  confirmed_by: string | null
  created_at: string
  updated_at: string
}

export type TaskEvent = {
  id: string
  task_id: string
  actor_id: string | null
  event_type: TaskEventType
  note: string
  metadata: Record<string, unknown>
  created_at: string
}

export type TaskComment = {
  id: string
  task_id: string
  author_id: string
  body: string
  created_at: string
  edited_at: string | null
  deleted_at: string | null
}

export type ProjectInvite = {
  id: string
  project_id: string
  token: string
  role: Exclude<ProjectRole, 'owner'>
  created_by: string
  expires_at: string
  revoked_at: string | null
  created_at: string
}

export type InvitePreview = {
  project_id: string
  project_name: string
  project_color: string
  inviter_name: string
  role: ProjectRole
  expires_at: string
  already_member: boolean
}

export type Channel = {
  id: string
  project_id: string
  name: string
  topic: string
  is_default: boolean
  created_by: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

export type ChannelWithProject = Channel & {
  project: Pick<Project, 'id' | 'name' | 'color'> | null
}

export type ChannelMessage = {
  id: string
  channel_id: string
  author_id: string
  body: string
  created_at: string
  edited_at: string | null
  deleted_at: string | null
}

export type DmThread = {
  id: string
  user_a: string
  user_b: string
  created_by: string | null
  created_at: string
  last_message_at: string
  user_a_profile?: Profile | null
  user_b_profile?: Profile | null
}

export type DirectMessage = {
  id: string
  thread_id: string
  sender_id: string
  body: string
  created_at: string
  edited_at: string | null
  deleted_at: string | null
}

export type NotificationType =
  | 'task_assigned'
  | 'task_submitted'
  | 'task_confirmed'
  | 'task_rejected'
  | 'task_reopened'
  | 'task_comment'
  | 'invite_accepted'
  | 'dm_message'

export type NotificationItem = {
  id: string
  user_id: string
  type: NotificationType
  title: string
  body: string
  link: string
  data: Record<string, unknown>
  read_at: string | null
  created_at: string
}

export type UnreadRow = {
  kind: 'channel' | 'dm'
  ref_id: string
  unread_count: number
}

export type WorkspaceData = {
  projects: Project[]
  members: ProjectMember[]
  tasks: Task[]
  profiles: Record<string, Profile>
}
