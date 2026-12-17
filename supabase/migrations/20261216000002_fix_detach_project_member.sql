-- Fix: private.detach_project_member referenced the SELECT alias `t` inside its
-- UPDATE statement, which is not visible there. Leaving or being removed from a
-- project therefore failed with "missing FROM-clause entry for table t".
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
    select t.*
    from public.tasks t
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
    where id = v_task.id;
    insert into public.task_events (task_id, actor_id, event_type, note)
    values (v_task.id, p_actor_id, 'assigned', left(p_note, 1000));
  end loop;
end;
$$;
