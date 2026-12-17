-- Hardening: never derive a public profile name from the sign-up email address.
-- Accounts created through the app always send display_name metadata; raw API
-- sign-ups without it now fall back to a neutral name instead of the email
-- local part (which could expose part of the user's address to teammates).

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
    v_name := 'New teammate';
  end if;
  -- Colour is derived from the immutable user id rather than the email.
  v_color := v_colors[1 + (((hashtext(new.id::text)::bigint % 8) + 8) % 8)];
  insert into public.profiles (id, display_name, avatar_color)
  values (new.id, left(v_name, 60), v_color)
  on conflict (id) do nothing;
  return new;
end;
$$;
