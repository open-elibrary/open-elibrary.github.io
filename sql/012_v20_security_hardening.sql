-- ============================================================================
-- Digital Angkor Library — v20 Security Hardening Upgrade
-- 1. Hashes member passwords with pgcrypto bcrypt (clears plaintext copies).
-- 2. Adds server-side member_sessions table with expiring UUID tokens.
-- 3. Requires valid session token in get_member_portal_data & create_member_reservation.
-- 4. Adds live get_member_session RPC so member_type updates apply immediately.
-- 5. Sets ebooks bucket to non-public (served via short-lived 5-min signed URLs).
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Add password_hash column & migrate any existing plaintext login_password
alter table if exists public.members
  add column if not exists password_hash text;

update public.members
set password_hash = crypt(login_password, gen_salt('bf')),
    login_password = null
where login_password is not null
  and trim(login_password) <> ''
  and (password_hash is null or password_hash = '');

-- 2. Server-side Member ID session tokens (RLS enabled, no direct public access)
create table if not exists public.member_sessions (
  token uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

alter table public.member_sessions enable row level security;
revoke all on table public.member_sessions from anon, authenticated;

-- 3. Staff-only RPC to set/reset a member's hashed password
create or replace function public.set_member_password(
  p_member_id uuid,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  caller_role text;
begin
  select lower(coalesce(role, '')) into caller_role
  from public.profiles
  where id = auth.uid();

  if caller_role not in ('super administrator', 'admin', 'librarian') then
    return jsonb_build_object('ok', false, 'error', 'Staff authorization required.');
  end if;

  if p_new_password is null or length(trim(p_new_password)) < 6 then
    return jsonb_build_object('ok', false, 'error', 'Password must be at least 6 characters.');
  end if;

  update public.members
  set password_hash = crypt(trim(p_new_password), gen_salt('bf')),
      login_password = null
  where id = p_member_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Member not found.');
  end if;

  -- Revoke any previous sessions on password reset
  delete from public.member_sessions where member_id = p_member_id;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_member_password(uuid, text) to authenticated;

-- 4. Hardened verify_member_login (checks bcrypt hash, issues expiring session token)
create or replace function public.verify_member_login(
  p_member_id text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m record;
  valid_pw boolean := false;
  new_token uuid;
begin
  select id, membership_code, student_staff_id, name_en, name_kh, email, phone, member_type, status, password_hash, login_password
    into m
  from public.members
  where lower(trim(membership_code)) = lower(trim(p_member_id))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Member ID not found. Please check your card ID.');
  end if;

  if lower(coalesce(m.status, 'Active')) <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'This member account is currently ' || m.status || '. Contact the library desk.');
  end if;

  if m.password_hash is not null and m.password_hash <> '' then
    valid_pw := (m.password_hash = crypt(p_password, m.password_hash));
  elsif m.login_password is not null and m.login_password <> '' then
    -- One-time legacy fallback: auto-upgrade to bcrypt hash on successful sign-in
    if m.login_password = p_password then
      valid_pw := true;
      update public.members
      set password_hash = crypt(p_password, gen_salt('bf')),
          login_password = null
      where id = m.id;
    end if;
  else
    return jsonb_build_object('ok', false, 'error', 'No password is set for this Member ID yet. Ask the library desk to generate one.');
  end if;

  if not valid_pw then
    return jsonb_build_object('ok', false, 'error', 'Incorrect password for this Member ID.');
  end if;

  -- Clean expired tokens & issue a fresh 7-day token
  delete from public.member_sessions where expires_at < now();
  insert into public.member_sessions (member_id, expires_at)
  values (m.id, now() + interval '7 days')
  returning token into new_token;

  return jsonb_build_object(
    'ok', true,
    'token', new_token,
    'member', jsonb_build_object(
      'id', m.id,
      'membership_code', m.membership_code,
      'student_staff_id', m.student_staff_id,
      'name_en', m.name_en,
      'name_kh', m.name_kh,
      'email', m.email,
      'phone', m.phone,
      'member_type', m.member_type,
      'status', m.status
    )
  );
end;
$$;

grant execute on function public.verify_member_login(text, text) to anon, authenticated;

-- 5. Refresh live member profile (member_type/status) from valid session token
create or replace function public.get_member_session(
  p_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m record;
begin
  select mem.id, mem.membership_code, mem.student_staff_id, mem.name_en, mem.name_kh,
         mem.email, mem.phone, mem.member_type, mem.status
    into m
  from public.member_sessions s
  join public.members mem on mem.id = s.member_id
  where s.token = p_token
    and s.expires_at > now()
    and lower(coalesce(mem.status, 'Active')) = 'active'
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Session expired. Please sign in again.');
  end if;

  return jsonb_build_object('ok', true, 'member', to_jsonb(m));
end;
$$;

grant execute on function public.get_member_session(uuid) to anon, authenticated;

-- 6. Revoke session token on sign-out
create or replace function public.logout_member_session(
  p_token uuid
)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.member_sessions where token = p_token;
$$;

grant execute on function public.logout_member_session(uuid) to anon, authenticated;

-- 7. Token-verified get_member_portal_data (replaces unverified UUID lookup)
drop function if exists public.get_member_portal_data(uuid);
create or replace function public.get_member_portal_data(
  p_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_id uuid;
begin
  select s.member_id into v_member_id
  from public.member_sessions s
  where s.token = p_token
    and s.expires_at > now()
  limit 1;

  if v_member_id is null then
    return jsonb_build_object('ok', false, 'error', 'Session expired. Please sign in again.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'txns', coalesce((
      select jsonb_agg(t order by t.created_at desc)
      from public.borrowing_transactions t
      where t.member_id = v_member_id
    ), '[]'::jsonb),
    'reservations', coalesce((
      select jsonb_agg(r order by r.created_at desc)
      from public.reservations r
      where r.member_id = v_member_id
    ), '[]'::jsonb),
    'renewals', coalesce((
      select jsonb_agg(n order by n.created_at desc)
      from public.renewals n
      where n.member_id = v_member_id
    ), '[]'::jsonb),
    'fines', coalesce((
      select jsonb_agg(f order by f.created_at desc)
      from public.fines f
      where f.member_id = v_member_id
    ), '[]'::jsonb)
  );
end;
$$;

grant execute on function public.get_member_portal_data(uuid) to anon, authenticated;

-- 8. Token-verified create_member_reservation (replaces unverified UUID insert)
drop function if exists public.create_member_reservation(uuid, uuid);
create or replace function public.create_member_reservation(
  p_token uuid,
  p_book_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_id uuid;
  m_status text;
  existing_count int;
  new_id uuid;
begin
  select s.member_id into v_member_id
  from public.member_sessions s
  where s.token = p_token
    and s.expires_at > now()
  limit 1;

  if v_member_id is null then
    return jsonb_build_object('ok', false, 'error', 'Session expired. Please sign in again.');
  end if;

  select status into m_status from public.members where id = v_member_id;
  if not found or lower(coalesce(m_status, 'Active')) <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'Account is not active.');
  end if;

  select count(*) into existing_count
  from public.reservations
  where member_id = v_member_id
    and book_id = p_book_id
    and lower(coalesce(status, 'pending')) in ('pending', 'ready', 'held');

  if existing_count > 0 then
    return jsonb_build_object('ok', false, 'error', 'You already have an active reservation/hold for this book.');
  end if;

  insert into public.reservations (member_id, book_id, request_date, status)
  values (v_member_id, p_book_id, current_date, 'Pending')
  returning id into new_id;

  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

grant execute on function public.create_member_reservation(uuid, uuid) to anon, authenticated;

-- 9. Disable permanent public bucket URLs on ebooks (serve via short-lived signed URLs)
insert into storage.buckets (id, name, public)
values ('ebooks', 'ebooks', false)
on conflict (id) do update set public = false;

notify pgrst, 'reload schema';
