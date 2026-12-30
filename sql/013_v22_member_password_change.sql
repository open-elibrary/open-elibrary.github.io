-- ============================================================================
-- Digital Angkor Library — v22 Self-Service Member Password Change
-- Allows signed-in Member ID holders to change their own password securely
-- after verifying their current password against bcrypt password_hash.
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

create or replace function public.change_member_password(
  p_token uuid,
  p_current_password text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m record;
begin
  select mem.id, mem.password_hash, mem.status
    into m
  from public.member_sessions s
  join public.members mem on mem.id = s.member_id
  where s.token = p_token
    and s.expires_at > now()
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Session expired. Please sign in again.');
  end if;

  if lower(coalesce(m.status, 'Active')) <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'Your member account is not active.');
  end if;

  if m.password_hash is null or m.password_hash = '' then
    return jsonb_build_object('ok', false, 'error', 'No password is set for this account yet. Please contact the library desk.');
  end if;

  if p_current_password is null or m.password_hash <> crypt(p_current_password, m.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'Current password is incorrect.');
  end if;

  if p_new_password is null or length(trim(p_new_password)) < 6 then
    return jsonb_build_object('ok', false, 'error', 'New password must be at least 6 characters.');
  end if;

  update public.members
  set password_hash = crypt(trim(p_new_password), gen_salt('bf')),
      login_password = null
  where id = m.id;

  -- Log out other devices while keeping this session active
  delete from public.member_sessions
  where member_id = m.id
    and token <> p_token;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.change_member_password(uuid, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
