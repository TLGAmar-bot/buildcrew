-- BuildCrew has no outbound email configured, so waiting for a confirmation
-- click blocked every new teammate from using the app. New email/password
-- sign-ups are confirmed on insert, which matches what Supabase's
-- "Confirm email = OFF" setting (Authentication -> Sign In / Providers ->
-- Email) does in GoTrue. If you later turn email confirmation on in the
-- dashboard, drop this trigger first:
--   drop trigger if exists buildcrew_auto_confirm_signups on auth.users;

create or replace function private.auto_confirm_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- confirmed_at is a generated column (LEAST(email_confirmed_at, ...)), so
  -- only the email column can be assigned here. Leave confirmation_token
  -- untouched: GoTrue scans it into a non-nullable string on INSERT.
  if new.email_confirmed_at is null and coalesce(new.is_anonymous, false) = false then
    new.email_confirmed_at := pg_catalog.now();
  end if;
  return new;
end;
$$;

revoke all on function private.auto_confirm_new_user() from public, anon, authenticated;

drop trigger if exists buildcrew_auto_confirm_signups on auth.users;
create trigger buildcrew_auto_confirm_signups
  before insert on auth.users
  for each row
  execute function private.auto_confirm_new_user();
