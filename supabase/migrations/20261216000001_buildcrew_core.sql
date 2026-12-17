-- BuildCrew core schema, access rules, and transactional workflow functions.
-- All tables are read-only to authenticated clients through RLS; every mutation
-- goes through a security-definer RPC so workflow and role rules cannot be bypassed.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.project_role as enum ('owner', 'admin', 'member');
create type public.confirm_mode as enum ('reviewer', 'any_member');
create type public.task_status as enum ('todo', 'in_progress', 'submitted', 'done');
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.task_event_type as enum (
  'created', 'assigned', 'started', 'submitted', 'confirmed', 'rejected', 'reopened'
);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  avatar_color text not null default '#6366f1' check (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  confirm_mode public.confirm_mode not null default 'reviewer',
  owner_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.project_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);
create unique index project_members_one_owner_idx on public.project_members (project_id) where role = 'owner';

create table public.project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  role public.project_role not null default 'member' check (role in ('admin', 'member')),
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index project_invites_project_idx on public.project_invites (project_id);

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(name) <= 30),
  topic text not null default '' check (char_length(topic) <= 160),
  is_default boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index channels_project_name_active_idx on public.channels (project_id, lower(name)) where archived_at is null;

create table public.channel_reads (
  channel_id uuid not null references public.channels (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table public.channel_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint channel_messages_body_check check (
    deleted_at is not null or char_length(btrim(body)) between 1 and 4000
  )
);
create index channel_messages_channel_idx on public.channel_messages (channel_id, created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 5000),
  status public.task_status not null default 'todo',
  priority public.task_priority not null default 'medium',
  assignee_id uuid references public.profiles (id) on delete set null,
  reviewer_id uuid references public.profiles (id) on delete set null,
  created_by uuid not null references public.profiles (id),
  due_date date,
  submitted_at timestamptz,
  completed_at timestamptz,
  confirmed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_reviewer_not_assignee check (
    reviewer_id is null or assignee_id is null or reviewer_id <> assignee_id
  )
);
create index tasks_project_status_idx on public.tasks (project_id, status);
create index tasks_assignee_status_idx on public.tasks (assignee_id, status);
create index tasks_project_due_idx on public.tasks (project_id, due_date);

create table public.task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type public.task_event_type not null,
  note text not null default '' check (char_length(note) <= 1000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index task_events_task_idx on public.task_events (task_id, created_at);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint task_comments_body_check check (
    deleted_at is not null or char_length(btrim(body)) between 1 and 4000
  )
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

create table public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  constraint dm_threads_canonical_pair check (user_a < user_b),
  constraint dm_threads_pair_key unique (user_a, user_b)
);
create index dm_threads_user_b_idx on public.dm_threads (user_b);

create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint direct_messages_body_check check (
    deleted_at is not null or char_length(btrim(body)) between 1 and 4000
  )
);
create index direct_messages_thread_idx on public.direct_messages (thread_id, created_at desc);

create table public.dm_reads (
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in (
    'task_assigned', 'task_submitted', 'task_confirmed', 'task_rejected', 'task_reopened',
    'task_comment', 'invite_accepted', 'dm_message'
  )),
  title text not null check (char_length(title) between 1 and 160),
  body text not null default '' check (char_length(body) <= 500),
  link text not null default '/',
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

create or replace function private.is_project_member(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_user_id
  );
$$;

create or replace function private.project_role(p_project_id uuid, p_user_id uuid)
returns public.project_role
language sql
stable
security definer
set search_path = ''
as $$
  select pm.role from public.project_members pm
  where pm.project_id = p_project_id and pm.user_id = p_user_id;
$$;

create or replace function private.is_project_admin(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.project_role(p_project_id, p_user_id) in ('owner', 'admin'), false);
$$;

create or replace function private.is_project_owner(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.owner_id = p_user_id
  );
$$;

create or replace function private.is_task_member(p_task_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.project_members pm on pm.project_id = t.project_id
    where t.id = p_task_id and pm.user_id = p_user_id
  );
$$;

create or replace function private.is_channel_member(p_channel_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.channels c
    join public.project_members pm on pm.project_id = c.project_id
    where c.id = p_channel_id and pm.user_id = p_user_id
  );
$$;

create or replace function private.is_dm_participant(p_thread_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dm_threads t
    where t.id = p_thread_id and p_user_id in (t.user_a, t.user_b)
  );
$$;

create or replace function private.shares_project(p_user_1 uuid, p_user_2 uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_1 is not null and p_user_2 is not null and p_user_1 <> p_user_2 and exists (
    select 1
    from public.project_members a
    join public.project_members b on b.project_id = a.project_id
    where a.user_id = p_user_1 and b.user_id = p_user_2
  );
$$;

create or replace function private.can_view_profile(p_profile_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and (
    p_profile_id = p_user_id
    or private.shares_project(p_user_id, p_profile_id)
    or exists (
      select 1 from public.dm_threads t
      where (t.user_a = p_user_id and t.user_b = p_profile_id)
         or (t.user_b = p_user_id and t.user_a = p_profile_id)
    )
  );
$$;

-- A task can be confirmed only by a project member other than the assignee,
-- and in 'reviewer' mode only by the chosen reviewer or an owner/admin.
create or replace function private.can_confirm_task(p_task_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.projects p on p.id = t.project_id
    join public.project_members pm on pm.project_id = t.project_id and pm.user_id = p_user_id
    where t.id = p_task_id
      and t.assignee_id is not null
      and t.assignee_id <> p_user_id
      and (
        p.confirm_mode = 'any_member'
        or pm.role in ('owner', 'admin')
        or t.reviewer_id = p_user_id
      )
  );
$$;

create or replace function private.normalize_channel_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  v := lower(btrim(coalesce(p_name, '')));
  v := regexp_replace(v, '[^a-z0-9]+', '-', 'g');
  v := btrim(v, '-');
  v := left(v, 30);
  v := btrim(v, '-');
  return v;
end;
$$;

create or replace function private.notify(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_link text,
  p_data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, link, data)
  values (p_user_id, p_type, left(p_title, 160), left(coalesce(p_body, ''), 500), p_link, coalesce(p_data, '{}'::jsonb));
end;
$$;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_color text;
  v_colors text[] := array['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];
begin
  v_name := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  if v_name = '' then
    v_name := coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'New teammate');
  end if;
  v_color := v_colors[1 + (((hashtext(coalesce(new.email, new.id::text))::bigint % 8) + 8) % 8)];
  insert into public.profiles (id, display_name, avatar_color)
  values (new.id, left(v_name, 60), v_color)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Clears a member from tasks when they leave or are removed from a project.
create or replace function private.detach_project_member(
  p_project_id uuid,
  p_user_id uuid,
  p_actor_id uuid,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks;
begin
  for v_task in
    select * from public.tasks t
    where t.project_id = p_project_id
      and (t.assignee_id = p_user_id or t.reviewer_id = p_user_id)
    for update
  loop
    update public.tasks
    set
      assignee_id = case when v_task.assignee_id = p_user_id then null else v_task.assignee_id end,
      reviewer_id = case when v_task.reviewer_id = p_user_id then null else v_task.reviewer_id end,
      status = case
        when v_task.assignee_id = p_user_id and v_task.status in ('in_progress', 'submitted') then 'todo'::public.task_status
        else v_task.status
      end,
      submitted_at = case when v_task.assignee_id = p_user_id then null else v_task.submitted_at end,
      completed_at = case
        when v_task.assignee_id = p_user_id and v_task.status <> 'done' then null
        else v_task.completed_at
      end,
      confirmed_by = case
        when v_task.assignee_id = p_user_id and v_task.status <> 'done' then null
        else v_task.confirmed_by
      end
    where t.id = v_task.id;
    insert into public.task_events (task_id, actor_id, event_type, note)
    values (v_task.id, p_actor_id, 'assigned', left(p_note, 1000));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profile RPCs
-- ---------------------------------------------------------------------------

create or replace function public.update_profile(p_display_name text, p_avatar_color text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  update public.profiles
  set display_name = btrim(coalesce(p_display_name, '')), avatar_color = p_avatar_color
  where id = v_uid
  returning * into v_profile;
  if not found then
    raise exception 'Profile not found.';
  end if;
  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- Project & team RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_project(
  p_name text,
  p_description text default '',
  p_color text default '#6366f1',
  p_confirm_mode public.confirm_mode default 'reviewer'
)
returns public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.projects;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'Give your project a name.';
  end if;
  insert into public.projects (name, description, color, confirm_mode, owner_id)
  values (
    btrim(p_name),
    coalesce(p_description, ''),
    coalesce(p_color, '#6366f1'),
    coalesce(p_confirm_mode, 'reviewer'::public.confirm_mode),
    v_uid
  )
  returning * into v_project;

  insert into public.project_members (project_id, user_id, role)
  values (v_project.id, v_uid, 'owner');

  insert into public.channels (project_id, name, topic, is_default, created_by)
  values (v_project.id, 'general', 'Project-wide conversation', true, v_uid);

  return v_project;
end;
$$;

create or replace function public.update_project(
  p_project_id uuid,
  p_name text,
  p_description text,
  p_color text,
  p_confirm_mode public.confirm_mode
)
returns public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_project public.projects;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_admin(p_project_id, v_uid) then
    raise exception 'Only project owners and admins can change project settings.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'Give your project a name.';
  end if;
  update public.projects
  set
    name = btrim(p_name),
    description = coalesce(p_description, ''),
    color = coalesce(p_color, color),
    confirm_mode = coalesce(p_confirm_mode, confirm_mode)
  where id = p_project_id
  returning * into v_project;
  if not found then
    raise exception 'Project not found.';
  end if;
  return v_project;
end;
$$;

create or replace function public.delete_project(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_owner(p_project_id, v_uid) then
    raise exception 'Only the project owner can delete this project.' using errcode = '42501';
  end if;
  delete from public.projects where id = p_project_id;
end;
$$;

create or replace function public.create_invite(
  p_project_id uuid,
  p_role public.project_role default 'member',
  p_expires_in_days integer default 7
)
returns public.project_invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.project_invites;
  v_days integer := coalesce(p_expires_in_days, 7);
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_admin(p_project_id, v_uid) then
    raise exception 'Only project owners and admins can invite people.' using errcode = '42501';
  end if;
  if p_role not in ('member', 'admin') then
    raise exception 'Invites can only grant the member or admin role.';
  end if;
  if v_days < 1 or v_days > 30 then
    raise exception 'Invites must expire between 1 and 30 days from now.';
  end if;
  insert into public.project_invites (project_id, role, created_by, expires_at)
  values (p_project_id, p_role, v_uid, now() + make_interval(days => v_days))
  returning * into v_invite;
  return v_invite;
end;
$$;

create or replace function public.revoke_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_project_id uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select project_id into v_project_id from public.project_invites where id = p_invite_id;
  if v_project_id is null or not private.is_project_admin(v_project_id, v_uid) then
    raise exception 'Only project owners and admins can revoke invites.' using errcode = '42501';
  end if;
  update public.project_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite_id;
end;
$$;

create or replace function public.get_invite_preview(p_token text)
returns table (
  project_id uuid,
  project_name text,
  project_color text,
  inviter_name text,
  role public.project_role,
  expires_at timestamptz,
  already_member boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  return query
    select p.id, p.name, p.color, pr.display_name, i.role, i.expires_at,
           private.is_project_member(i.project_id, v_uid)
    from public.project_invites i
    join public.projects p on p.id = i.project_id
    join public.profiles pr on pr.id = i.created_by
    where i.token = p_token and i.revoked_at is null and i.expires_at > now();
  if not found then
    raise exception 'This invite link is invalid, expired, or has been revoked.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.project_invites;
  v_project public.projects;
  v_name text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_invite
  from public.project_invites
  where token = p_token and revoked_at is null and expires_at > now()
  for update;
  if not found then
    raise exception 'This invite link is invalid, expired, or has been revoked.' using errcode = 'P0002';
  end if;

  select * into v_project from public.projects where id = v_invite.project_id;
  if private.is_project_member(v_project.id, v_uid) then
    return v_project.id;
  end if;

  insert into public.project_members (project_id, user_id, role)
  values (v_project.id, v_uid, v_invite.role);

  -- New members start with channels marked as read so old history does not
  -- appear as a pile of unread messages.
  insert into public.channel_reads (channel_id, user_id, last_read_at)
  select c.id, v_uid, now()
  from public.channels c
  where c.project_id = v_project.id and c.archived_at is null
  on conflict (channel_id, user_id) do nothing;

  select display_name into v_name from public.profiles where id = v_uid;
  perform private.notify(
    v_project.owner_id,
    'invite_accepted',
    'New teammate joined',
    coalesce(v_name, 'A teammate') || ' joined ' || v_project.name || '.',
    '/projects/' || v_project.id::text || '?tab=members',
    jsonb_build_object('project_id', v_project.id, 'user_id', v_uid)
  );
  return v_project.id;
end;
$$;

create or replace function public.remove_project_member(p_project_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_role public.project_role;
  v_target_role public.project_role;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  v_actor_role := private.project_role(p_project_id, v_uid);
  if v_actor_role not in ('owner', 'admin') then
    raise exception 'Only project owners and admins can remove members.' using errcode = '42501';
  end if;
  if p_user_id = v_uid then
    raise exception 'Use “Leave project” to leave a project.';
  end if;
  v_target_role := private.project_role(p_project_id, p_user_id);
  if v_target_role is null then
    raise exception 'That person is not a member of this project.' using errcode = 'P0002';
  end if;
  if v_target_role = 'owner' then
    raise exception 'The project owner cannot be removed.' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and v_target_role = 'admin' then
    raise exception 'Only the project owner can remove an admin.' using errcode = '42501';
  end if;

  perform private.detach_project_member(p_project_id, p_user_id, v_uid, 'Removed from the project');
  delete from public.project_members where project_id = p_project_id and user_id = p_user_id;
end;
$$;

create or replace function public.leave_project(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.project_role;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  v_role := private.project_role(p_project_id, v_uid);
  if v_role is null then
    raise exception 'You are not a member of this project.' using errcode = 'P0002';
  end if;
  if v_role = 'owner' then
    raise exception 'The project owner cannot leave. Delete the project instead.' using errcode = '42501';
  end if;
  perform private.detach_project_member(p_project_id, v_uid, v_uid, 'Assignee left the project');
  delete from public.project_members where project_id = p_project_id and user_id = v_uid;
end;
$$;

create or replace function public.set_member_role(
  p_project_id uuid,
  p_user_id uuid,
  p_role public.project_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_owner(p_project_id, v_uid) then
    raise exception 'Only the project owner can change roles.' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'A member can only be made an admin or a member.';
  end if;
  if p_user_id = v_uid then
    raise exception 'The owner’s role cannot be changed.';
  end if;
  update public.project_members
  set role = p_role
  where project_id = p_project_id and user_id = p_user_id;
  if not found then
    raise exception 'That person is not a member of this project.' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Channel RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_channel(
  p_project_id uuid,
  p_name text,
  p_topic text default ''
)
returns public.channels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_channel public.channels;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_admin(p_project_id, v_uid) then
    raise exception 'Only project owners and admins can create channels.' using errcode = '42501';
  end if;
  v_name := private.normalize_channel_name(p_name);
  if v_name = '' then
    raise exception 'Channel names need at least one letter or number.';
  end if;
  if exists (
    select 1 from public.channels c
    where c.project_id = p_project_id and lower(c.name) = v_name and c.archived_at is null
  ) then
    raise exception 'A channel named #% already exists.', v_name using errcode = '23505';
  end if;
  insert into public.channels (project_id, name, topic, created_by)
  values (p_project_id, v_name, left(coalesce(p_topic, ''), 160), v_uid)
  returning * into v_channel;
  return v_channel;
end;
$$;

create or replace function public.update_channel(p_channel_id uuid, p_name text, p_topic text)
returns public.channels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_channel public.channels;
  v_name text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_channel from public.channels where id = p_channel_id for update;
  if not found then
    raise exception 'Channel not found.' using errcode = 'P0002';
  end if;
  if not private.is_project_admin(v_channel.project_id, v_uid) then
    raise exception 'Only project owners and admins can edit channels.' using errcode = '42501';
  end if;
  if v_channel.archived_at is not null then
    raise exception 'Archived channels cannot be edited.';
  end if;
  v_name := private.normalize_channel_name(p_name);
  if v_name = '' then
    raise exception 'Channel names need at least one letter or number.';
  end if;
  if v_channel.is_default and v_name <> v_channel.name then
    raise exception 'The default channel cannot be renamed.';
  end if;
  if exists (
    select 1 from public.channels c
    where c.project_id = v_channel.project_id and lower(c.name) = v_name
      and c.id <> v_channel.id and c.archived_at is null
  ) then
    raise exception 'A channel named #% already exists.', v_name using errcode = '23505';
  end if;
  update public.channels
  set name = v_name, topic = left(coalesce(p_topic, ''), 160)
  where id = p_channel_id
  returning * into v_channel;
  return v_channel;
end;
$$;

create or replace function public.archive_channel(p_channel_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_channel public.channels;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_channel from public.channels where id = p_channel_id for update;
  if not found then
    raise exception 'Channel not found.' using errcode = 'P0002';
  end if;
  if not private.is_project_admin(v_channel.project_id, v_uid) then
    raise exception 'Only project owners and admins can archive channels.' using errcode = '42501';
  end if;
  if v_channel.is_default then
    raise exception 'The default channel cannot be archived.';
  end if;
  update public.channels set archived_at = coalesce(archived_at, now()) where id = p_channel_id;
end;
$$;

create or replace function public.send_channel_message(p_channel_id uuid, p_body text)
returns public.channel_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_channel public.channels;
  v_body text := btrim(coalesce(p_body, ''));
  v_message public.channel_messages;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_channel from public.channels where id = p_channel_id;
  if not found or not private.is_project_member(v_channel.project_id, v_uid) then
    raise exception 'Channel not found or you do not have access.' using errcode = '42501';
  end if;
  if v_channel.archived_at is not null then
    raise exception 'This channel is archived and read-only.';
  end if;
  if v_body = '' then
    raise exception 'Message cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Message is too long (maximum 4000 characters).';
  end if;
  insert into public.channel_messages (channel_id, author_id, body)
  values (p_channel_id, v_uid, v_body)
  returning * into v_message;

  insert into public.channel_reads (channel_id, user_id, last_read_at)
  values (p_channel_id, v_uid, now())
  on conflict (channel_id, user_id) do update set last_read_at = now();

  return v_message;
end;
$$;

create or replace function public.edit_channel_message(p_message_id uuid, p_body text)
returns public.channel_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_message public.channel_messages;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_message from public.channel_messages where id = p_message_id for update;
  if not found or v_message.author_id <> v_uid then
    raise exception 'You can only edit your own messages.' using errcode = '42501';
  end if;
  if v_message.deleted_at is not null then
    raise exception 'Deleted messages cannot be edited.';
  end if;
  if v_body = '' then
    raise exception 'Message cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Message is too long (maximum 4000 characters).';
  end if;
  update public.channel_messages
  set body = v_body, edited_at = now()
  where id = p_message_id
  returning * into v_message;
  return v_message;
end;
$$;

create or replace function public.delete_channel_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_message public.channel_messages;
  v_project_id uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_message from public.channel_messages where id = p_message_id for update;
  if not found then
    raise exception 'Message not found.' using errcode = 'P0002';
  end if;
  select project_id into v_project_id from public.channels where id = v_message.channel_id;
  if v_message.author_id <> v_uid and not private.is_project_admin(v_project_id, v_uid) then
    raise exception 'You can only delete your own messages.' using errcode = '42501';
  end if;
  update public.channel_messages
  set body = '', deleted_at = coalesce(deleted_at, now()), edited_at = null
  where id = p_message_id;
end;
$$;

create or replace function public.mark_channel_read(p_channel_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_channel_member(p_channel_id, v_uid) then
    raise exception 'Channel not found or you do not have access.' using errcode = '42501';
  end if;
  insert into public.channel_reads (channel_id, user_id, last_read_at)
  values (p_channel_id, v_uid, now())
  on conflict (channel_id, user_id) do update set last_read_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Task RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_task(
  p_project_id uuid,
  p_title text,
  p_description text default '',
  p_assignee_id uuid default null,
  p_reviewer_id uuid default null,
  p_priority public.task_priority default 'medium',
  p_due_date date default null
)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_title text := btrim(coalesce(p_title, ''));
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_project_member(p_project_id, v_uid) then
    raise exception 'You are not a member of this project.' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'Give the task a title.';
  end if;
  if char_length(coalesce(p_description, '')) > 5000 then
    raise exception 'Description is too long (maximum 5000 characters).';
  end if;
  if p_assignee_id is not null and not private.is_project_member(p_project_id, p_assignee_id) then
    raise exception 'The assignee must be a member of this project.';
  end if;
  if p_reviewer_id is not null and not private.is_project_member(p_project_id, p_reviewer_id) then
    raise exception 'The reviewer must be a member of this project.';
  end if;
  if p_reviewer_id is not null and p_reviewer_id = p_assignee_id then
    raise exception 'The reviewer must be someone other than the assignee.';
  end if;

  insert into public.tasks (project_id, title, description, assignee_id, reviewer_id, priority, due_date, created_by)
  values (
    p_project_id, v_title, coalesce(p_description, ''), p_assignee_id, p_reviewer_id,
    coalesce(p_priority, 'medium'::public.task_priority), p_due_date, v_uid
  )
  returning * into v_task;

  insert into public.task_events (task_id, actor_id, event_type, metadata)
  values (v_task.id, v_uid, 'created', jsonb_build_object('assignee_id', p_assignee_id, 'reviewer_id', p_reviewer_id));

  if p_assignee_id is not null and p_assignee_id <> v_uid then
    perform private.notify(
      p_assignee_id,
      'task_assigned',
      'New task assigned to you',
      v_task.title,
      '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text,
      jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
    );
  end if;
  return v_task;
end;
$$;

create or replace function public.update_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_assignee_id uuid,
  p_reviewer_id uuid,
  p_priority public.task_priority,
  p_due_date date
)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_updated public.tasks;
  v_title text := btrim(coalesce(p_title, ''));
  v_old_assignee uuid;
  v_old_reviewer uuid;
  v_assignee_changed boolean;
  v_reviewer_changed boolean;
  v_is_admin boolean;
  v_status public.task_status;
  v_submitted_at timestamptz;
  v_completed_at timestamptz;
  v_confirmed_by uuid;
  v_note text := '';
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if not private.is_project_member(v_task.project_id, v_uid) then
    raise exception 'Task not found or you do not have access.' using errcode = '42501';
  end if;
  v_is_admin := private.is_project_admin(v_task.project_id, v_uid);
  if not (v_is_admin or v_task.created_by = v_uid or v_task.assignee_id = v_uid) then
    raise exception 'You do not have permission to edit this task.' using errcode = '42501';
  end if;
  v_old_assignee := v_task.assignee_id;
  v_old_reviewer := v_task.reviewer_id;
  v_assignee_changed := v_old_assignee is distinct from p_assignee_id;
  v_reviewer_changed := v_old_reviewer is distinct from p_reviewer_id;

  if (v_assignee_changed or v_reviewer_changed)
     and not (v_is_admin or v_task.created_by = v_uid) then
    raise exception 'Only the task creator or a project admin can reassign tasks.' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'Give the task a title.';
  end if;
  if char_length(coalesce(p_description, '')) > 5000 then
    raise exception 'Description is too long (maximum 5000 characters).';
  end if;
  if p_assignee_id is not null and not private.is_project_member(v_task.project_id, p_assignee_id) then
    raise exception 'The assignee must be a member of this project.';
  end if;
  if p_reviewer_id is not null and not private.is_project_member(v_task.project_id, p_reviewer_id) then
    raise exception 'The reviewer must be a member of this project.';
  end if;
  if p_reviewer_id is not null and p_reviewer_id = p_assignee_id then
    raise exception 'The reviewer must be someone other than the assignee.';
  end if;
  if v_task.status = 'done' and (v_assignee_changed or v_reviewer_changed) then
    raise exception 'Reopen this task before changing who is assigned.';
  end if;

  v_status := v_task.status;
  v_submitted_at := v_task.submitted_at;
  v_completed_at := v_task.completed_at;
  v_confirmed_by := v_task.confirmed_by;

  if v_assignee_changed then
    -- Reassignment always invalidates any pending review and returns the task
    -- to the new assignee as "To do".
    v_submitted_at := null;
    if v_old_assignee is not null and v_status in ('in_progress', 'submitted') then
      v_status := 'todo';
    end if;
    if v_status <> 'done' then
      v_completed_at := null;
      v_confirmed_by := null;
    end if;
  end if;
  if p_assignee_id is null and v_status = 'in_progress' then
    v_status := 'todo';
  end if;

  update public.tasks
  set
    title = v_title,
    description = coalesce(p_description, ''),
    assignee_id = p_assignee_id,
    reviewer_id = p_reviewer_id,
    priority = coalesce(p_priority, priority),
    due_date = p_due_date,
    status = v_status,
    submitted_at = v_submitted_at,
    completed_at = v_completed_at,
    confirmed_by = v_confirmed_by
  where id = p_task_id
  returning * into v_updated;

  if v_assignee_changed then
    v_note := 'Assignee changed';
    insert into public.task_events (task_id, actor_id, event_type, note, metadata)
    values (v_updated.id, v_uid, 'assigned', v_note,
            jsonb_build_object('from', v_old_assignee, 'to', p_assignee_id));
    if p_assignee_id is not null and p_assignee_id <> v_uid then
      perform private.notify(
        p_assignee_id,
        'task_assigned',
        'Task assigned to you',
        v_updated.title,
        '/projects/' || v_updated.project_id::text || '?task=' || v_updated.id::text,
        jsonb_build_object('task_id', v_updated.id, 'project_id', v_updated.project_id)
      );
    end if;
  end if;

  if v_reviewer_changed and v_updated.status = 'submitted'
     and p_reviewer_id is not null and p_reviewer_id not in (v_uid, v_updated.assignee_id) then
    perform private.notify(
      p_reviewer_id,
      'task_submitted',
      'Task ready for your review',
      v_updated.title,
      '/projects/' || v_updated.project_id::text || '?task=' || v_updated.id::text,
      jsonb_build_object('task_id', v_updated.id, 'project_id', v_updated.project_id)
    );
  end if;
  return v_updated;
end;
$$;

create or replace function public.delete_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if not (private.is_project_admin(v_task.project_id, v_uid) or v_task.created_by = v_uid) then
    raise exception 'Only the task creator or a project admin can delete this task.' using errcode = '42501';
  end if;
  delete from public.tasks where id = p_task_id;
end;
$$;

create or replace function public.start_task(p_task_id uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if not private.is_project_member(v_task.project_id, v_uid) then
    raise exception 'Task not found or you do not have access.' using errcode = '42501';
  end if;
  if not (v_task.assignee_id = v_uid or v_task.created_by = v_uid or private.is_project_admin(v_task.project_id, v_uid)) then
    raise exception 'Only the assignee, task creator, or a project admin can start this task.' using errcode = '42501';
  end if;
  if v_task.assignee_id is null then
    raise exception 'Assign this task before starting it.';
  end if;
  if v_task.status <> 'todo' then
    raise exception 'Only tasks in To do can be started.';
  end if;
  update public.tasks set status = 'in_progress' where id = p_task_id returning * into v_task;
  insert into public.task_events (task_id, actor_id, event_type) values (v_task.id, v_uid, 'started');
  return v_task;
end;
$$;

create or replace function public.submit_task(p_task_id uuid, p_note text default '')
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_project public.projects;
  v_note text := btrim(coalesce(p_note, ''));
  v_recipient uuid;
  v_link text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.assignee_id is distinct from v_uid then
    raise exception 'Only the assignee can submit this task for review.' using errcode = '42501';
  end if;
  if v_task.status not in ('todo', 'in_progress') then
    raise exception 'This task is not in a state that can be submitted.';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Submission note is too long (maximum 1000 characters).';
  end if;

  update public.tasks
  set status = 'submitted', submitted_at = now(), completed_at = null, confirmed_by = null
  where id = p_task_id
  returning * into v_task;

  insert into public.task_events (task_id, actor_id, event_type, note)
  values (v_task.id, v_uid, 'submitted', v_note);

  select * into v_project from public.projects where id = v_task.project_id;
  v_link := '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text;

  if v_project.confirm_mode = 'reviewer' then
    for v_recipient in
      select distinct u from (
        select v_task.reviewer_id as u
        union
        select pm.user_id from public.project_members pm
        where pm.project_id = v_task.project_id and pm.role in ('owner', 'admin')
      ) candidates
      where u is not null and u <> v_uid and u <> v_task.assignee_id
    loop
      perform private.notify(
        v_recipient,
        'task_submitted',
        'Task ready for review',
        v_task.title,
        v_link,
        jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
      );
    end loop;
  else
    for v_recipient in
      select pm.user_id from public.project_members pm
      where pm.project_id = v_task.project_id and pm.user_id <> v_uid and pm.user_id <> v_task.assignee_id
    loop
      perform private.notify(
        v_recipient,
        'task_submitted',
        'Task ready for review',
        v_task.title,
        v_link,
        jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
      );
    end loop;
  end if;
  return v_task;
end;
$$;

create or replace function public.confirm_task(p_task_id uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_link text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.status <> 'submitted' then
    raise exception 'Only tasks waiting for review can be confirmed.';
  end if;
  if not private.can_confirm_task(p_task_id, v_uid) then
    raise exception 'You cannot confirm this task. Ask the assigned reviewer or a project admin.' using errcode = '42501';
  end if;

  update public.tasks
  set status = 'done', completed_at = now(), confirmed_by = v_uid, submitted_at = coalesce(submitted_at, now())
  where id = p_task_id
  returning * into v_task;

  insert into public.task_events (task_id, actor_id, event_type) values (v_task.id, v_uid, 'confirmed');
  v_link := '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text;

  perform private.notify(
    v_task.assignee_id, 'task_confirmed', 'Task confirmed', v_task.title, v_link,
    jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
  );
  if v_task.created_by not in (v_uid, v_task.assignee_id) then
    perform private.notify(
      v_task.created_by, 'task_confirmed', 'Task confirmed', v_task.title, v_link,
      jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
    );
  end if;
  return v_task;
end;
$$;

create or replace function public.reject_task(p_task_id uuid, p_note text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_note text := btrim(coalesce(p_note, ''));
  v_link text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if v_note = '' then
    raise exception 'Tell the assignee what needs to change.';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Feedback is too long (maximum 1000 characters).';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.status <> 'submitted' then
    raise exception 'Only tasks waiting for review can be sent back.';
  end if;
  if not private.can_confirm_task(p_task_id, v_uid) then
    raise exception 'You cannot review this task. Ask the assigned reviewer or a project admin.' using errcode = '42501';
  end if;

  update public.tasks
  set status = 'in_progress', submitted_at = null, completed_at = null, confirmed_by = null
  where id = p_task_id
  returning * into v_task;

  insert into public.task_events (task_id, actor_id, event_type, note) values (v_task.id, v_uid, 'rejected', v_note);
  v_link := '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text;
  perform private.notify(
    v_task.assignee_id,
    'task_rejected',
    'Changes requested',
    v_task.title || ' — ' || left(v_note, 300),
    v_link,
    jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
  );
  return v_task;
end;
$$;

create or replace function public.reopen_task(p_task_id uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_link text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.status <> 'done' then
    raise exception 'Only completed tasks can be reopened.';
  end if;
  if not (private.is_project_admin(v_task.project_id, v_uid) or v_task.confirmed_by = v_uid) then
    raise exception 'Only a project admin or the person who confirmed this task can reopen it.' using errcode = '42501';
  end if;

  update public.tasks
  set status = 'in_progress', submitted_at = null, completed_at = null, confirmed_by = null
  where id = p_task_id
  returning * into v_task;

  insert into public.task_events (task_id, actor_id, event_type) values (v_task.id, v_uid, 'reopened');
  if v_task.assignee_id is not null and v_task.assignee_id <> v_uid then
    v_link := '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text;
    perform private.notify(
      v_task.assignee_id, 'task_reopened', 'Task reopened', v_task.title, v_link,
      jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id)
    );
  end if;
  return v_task;
end;
$$;

-- ---------------------------------------------------------------------------
-- Task comment RPCs
-- ---------------------------------------------------------------------------

create or replace function public.add_task_comment(p_task_id uuid, p_body text)
returns public.task_comments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_body text := btrim(coalesce(p_body, ''));
  v_comment public.task_comments;
  v_author_name text;
  v_recipient uuid;
  v_link text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_task from public.tasks where id = p_task_id;
  if not found or not private.is_project_member(v_task.project_id, v_uid) then
    raise exception 'Task not found or you do not have access.' using errcode = '42501';
  end if;
  if v_body = '' then
    raise exception 'Comment cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Comment is too long (maximum 4000 characters).';
  end if;
  insert into public.task_comments (task_id, author_id, body)
  values (p_task_id, v_uid, v_body)
  returning * into v_comment;

  select display_name into v_author_name from public.profiles where id = v_uid;
  v_link := '/projects/' || v_task.project_id::text || '?task=' || v_task.id::text;
  for v_recipient in
    select distinct u from unnest(array[v_task.assignee_id, v_task.created_by, v_task.reviewer_id]) as u
    where u is not null and u <> v_uid and private.is_project_member(v_task.project_id, u)
  loop
    perform private.notify(
      v_recipient,
      'task_comment',
      'New comment on “' || left(v_task.title, 100) || '”',
      coalesce(v_author_name, 'A teammate') || ': ' || left(v_body, 300),
      v_link,
      jsonb_build_object('task_id', v_task.id, 'project_id', v_task.project_id, 'comment_id', v_comment.id)
    );
  end loop;
  return v_comment;
end;
$$;

create or replace function public.edit_task_comment(p_comment_id uuid, p_body text)
returns public.task_comments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_comment public.task_comments;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_comment from public.task_comments where id = p_comment_id for update;
  if not found or v_comment.author_id <> v_uid then
    raise exception 'You can only edit your own comments.' using errcode = '42501';
  end if;
  if v_comment.deleted_at is not null then
    raise exception 'Deleted comments cannot be edited.';
  end if;
  if v_body = '' then
    raise exception 'Comment cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Comment is too long (maximum 4000 characters).';
  end if;
  update public.task_comments set body = v_body, edited_at = now() where id = p_comment_id returning * into v_comment;
  return v_comment;
end;
$$;

create or replace function public.delete_task_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_comment public.task_comments;
  v_project_id uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_comment from public.task_comments where id = p_comment_id for update;
  if not found then
    raise exception 'Comment not found.' using errcode = 'P0002';
  end if;
  select project_id into v_project_id from public.tasks where id = v_comment.task_id;
  if v_comment.author_id <> v_uid and not private.is_project_admin(v_project_id, v_uid) then
    raise exception 'You can only delete your own comments.' using errcode = '42501';
  end if;
  update public.task_comments
  set body = '', deleted_at = coalesce(deleted_at, now()), edited_at = null
  where id = p_comment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Direct message RPCs
-- ---------------------------------------------------------------------------

create or replace function public.start_dm(p_other_user_id uuid)
returns public.dm_threads
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_thread public.dm_threads;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if p_other_user_id is null or p_other_user_id = v_uid then
    raise exception 'Choose a teammate to message.';
  end if;
  if not private.shares_project(v_uid, p_other_user_id) then
    raise exception 'You can only message teammates who share a project with you.' using errcode = '42501';
  end if;
  v_a := least(v_uid, p_other_user_id);
  v_b := greatest(v_uid, p_other_user_id);
  select * into v_thread from public.dm_threads where user_a = v_a and user_b = v_b;
  if not found then
    begin
      insert into public.dm_threads (user_a, user_b, created_by)
      values (v_a, v_b, v_uid)
      returning * into v_thread;
    exception when unique_violation then
      select * into v_thread from public.dm_threads where user_a = v_a and user_b = v_b;
    end;
  end if;
  return v_thread;
end;
$$;

create or replace function public.send_direct_message(p_thread_id uuid, p_body text)
returns public.direct_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_thread public.dm_threads;
  v_body text := btrim(coalesce(p_body, ''));
  v_message public.direct_messages;
  v_recipient uuid;
  v_sender_name text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_thread from public.dm_threads where id = p_thread_id for update;
  if not found or v_uid not in (v_thread.user_a, v_thread.user_b) then
    raise exception 'Conversation not found or you do not have access.' using errcode = '42501';
  end if;
  if v_body = '' then
    raise exception 'Message cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Message is too long (maximum 4000 characters).';
  end if;
  insert into public.direct_messages (thread_id, sender_id, body)
  values (p_thread_id, v_uid, v_body)
  returning * into v_message;
  update public.dm_threads set last_message_at = now() where id = p_thread_id;
  insert into public.dm_reads (thread_id, user_id, last_read_at)
  values (p_thread_id, v_uid, now())
  on conflict (thread_id, user_id) do update set last_read_at = now();

  v_recipient := case when v_thread.user_a = v_uid then v_thread.user_b else v_thread.user_a end;
  select display_name into v_sender_name from public.profiles where id = v_uid;
  perform private.notify(
    v_recipient,
    'dm_message',
    coalesce(v_sender_name, 'New message'),
    left(v_body, 300),
    '/chat?dm=' || p_thread_id::text,
    jsonb_build_object('thread_id', p_thread_id, 'message_id', v_message.id)
  );
  return v_message;
end;
$$;

create or replace function public.edit_direct_message(p_message_id uuid, p_body text)
returns public.direct_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_message public.direct_messages;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_message from public.direct_messages where id = p_message_id for update;
  if not found or v_message.sender_id <> v_uid then
    raise exception 'You can only edit your own messages.' using errcode = '42501';
  end if;
  if v_message.deleted_at is not null then
    raise exception 'Deleted messages cannot be edited.';
  end if;
  if v_body = '' then
    raise exception 'Message cannot be empty.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Message is too long (maximum 4000 characters).';
  end if;
  update public.direct_messages set body = v_body, edited_at = now() where id = p_message_id returning * into v_message;
  return v_message;
end;
$$;

create or replace function public.delete_direct_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_message public.direct_messages;
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  select * into v_message from public.direct_messages where id = p_message_id for update;
  if not found or v_message.sender_id <> v_uid then
    raise exception 'You can only delete your own messages.' using errcode = '42501';
  end if;
  update public.direct_messages
  set body = '', deleted_at = coalesce(deleted_at, now()), edited_at = null
  where id = p_message_id;
end;
$$;

create or replace function public.mark_dm_read(p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if not private.is_dm_participant(p_thread_id, v_uid) then
    raise exception 'Conversation not found or you do not have access.' using errcode = '42501';
  end if;
  insert into public.dm_reads (thread_id, user_id, last_read_at)
  values (p_thread_id, v_uid, now())
  on conflict (thread_id, user_id) do update set last_read_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification & unread RPCs
-- ---------------------------------------------------------------------------

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  update public.notifications set read_at = coalesce(read_at, now())
  where id = p_notification_id and user_id = v_uid;
end;
$$;

create or replace function public.mark_all_notifications_read()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  update public.notifications set read_at = now() where user_id = v_uid and read_at is null;
end;
$$;

create or replace function public.get_unread_summary()
returns table (kind text, ref_id uuid, unread_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as uid)
  select 'channel'::text as kind, c.id as ref_id, count(m.id) as unread_count
  from public.channels c
  join public.project_members pm on pm.project_id = c.project_id and pm.user_id = (select uid from me)
  left join public.channel_reads cr on cr.channel_id = c.id and cr.user_id = pm.user_id
  left join public.channel_messages m
    on m.channel_id = c.id
   and m.author_id <> pm.user_id
   and m.deleted_at is null
   and m.created_at > coalesce(cr.last_read_at, '-infinity'::timestamptz)
  where c.archived_at is null
  group by c.id
  union all
  select 'dm'::text as kind, t.id as ref_id, count(m.id) as unread_count
  from public.dm_threads t
  left join public.dm_reads dr on dr.thread_id = t.id and dr.user_id = (select uid from me)
  left join public.direct_messages m
    on m.thread_id = t.id
   and m.sender_id <> (select uid from me)
   and m.deleted_at is null
   and m.created_at > coalesce(dr.last_read_at, '-infinity'::timestamptz)
  where (t.user_a = (select uid from me) or t.user_b = (select uid from me))
  group by t.id;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

create trigger projects_touch_updated_at
  before update on public.projects
  for each row execute function private.touch_updated_at();

create trigger channels_touch_updated_at
  before update on public.channels
  for each row execute function private.touch_updated_at();

create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row level security (read-only surface)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;
alter table public.channels enable row level security;
alter table public.channel_reads enable row level security;
alter table public.channel_messages enable row level security;
alter table public.tasks enable row level security;
alter table public.task_events enable row level security;
alter table public.task_comments enable row level security;
alter table public.dm_threads enable row level security;
alter table public.direct_messages enable row level security;
alter table public.dm_reads enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select_visible on public.profiles
  for select to authenticated
  using (private.can_view_profile(id, (select auth.uid())));

create policy projects_select_member on public.projects
  for select to authenticated
  using (private.is_project_member(id, (select auth.uid())));

create policy project_members_select_member on public.project_members
  for select to authenticated
  using (private.is_project_member(project_id, (select auth.uid())));

create policy project_invites_select_admin on public.project_invites
  for select to authenticated
  using (private.is_project_admin(project_id, (select auth.uid())));

create policy channels_select_member on public.channels
  for select to authenticated
  using (private.is_project_member(project_id, (select auth.uid())));

create policy channel_reads_select_own on public.channel_reads
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy channel_messages_select_member on public.channel_messages
  for select to authenticated
  using (private.is_channel_member(channel_id, (select auth.uid())));

create policy tasks_select_member on public.tasks
  for select to authenticated
  using (private.is_project_member(project_id, (select auth.uid())));

create policy task_events_select_member on public.task_events
  for select to authenticated
  using (private.is_task_member(task_id, (select auth.uid())));

create policy task_comments_select_member on public.task_comments
  for select to authenticated
  using (private.is_task_member(task_id, (select auth.uid())));

create policy dm_threads_select_participant on public.dm_threads
  for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));

create policy direct_messages_select_participant on public.direct_messages
  for select to authenticated
  using (private.is_dm_participant(thread_id, (select auth.uid())));

create policy dm_reads_select_own on public.dm_reads
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Privileges: reads via RLS, writes only through RPCs
-- ---------------------------------------------------------------------------

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_project_member(uuid, uuid) to authenticated;
grant execute on function private.is_project_admin(uuid, uuid) to authenticated;
grant execute on function private.is_project_owner(uuid, uuid) to authenticated;
grant execute on function private.is_task_member(uuid, uuid) to authenticated;
grant execute on function private.is_channel_member(uuid, uuid) to authenticated;
grant execute on function private.is_dm_participant(uuid, uuid) to authenticated;
grant execute on function private.shares_project(uuid, uuid) to authenticated;
grant execute on function private.can_view_profile(uuid, uuid) to authenticated;
grant execute on function private.can_confirm_task(uuid, uuid) to authenticated;

revoke all on all tables in schema public from public, anon, authenticated;
grant select on all tables in schema public to authenticated;

revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.projects,
  public.project_members,
  public.channels,
  public.channel_messages,
  public.tasks,
  public.task_events,
  public.task_comments,
  public.dm_threads,
  public.direct_messages,
  public.notifications;

alter table public.projects replica identity full;
alter table public.project_members replica identity full;
alter table public.channels replica identity full;
alter table public.channel_messages replica identity full;
alter table public.tasks replica identity full;
alter table public.task_comments replica identity full;
alter table public.dm_threads replica identity full;
alter table public.direct_messages replica identity full;
alter table public.notifications replica identity full;

notify pgrst, 'reload schema';
