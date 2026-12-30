-- ============================================================================
-- Digital Angkor Library — v32 Safe Cleanup of Superseded RPCs & Old Policies
-- Does NOT delete any books, members, e-books, or borrowing records.
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

-- Remove old unverified UUID-based RPC overloads (replaced by token-verified v20 RPCs)
drop function if exists public.get_member_portal_data(uuid);
drop function if exists public.create_member_reservation(uuid, uuid);

-- Remove old unrestricted research write policies if still present (v30 replaced with staff-only)
drop policy if exists "Staff write research categories" on public.research_categories;
create policy "Staff write research categories" on public.research_categories
  for all to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(p.role, '')) in ('super administrator', 'admin', 'librarian')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(p.role, '')) in ('super administrator', 'admin', 'librarian')
    )
  );

drop policy if exists "Staff write research links" on public.research_links;
create policy "Staff write research links" on public.research_links
  for all to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(p.role, '')) in ('super administrator', 'admin', 'librarian')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(p.role, '')) in ('super administrator', 'admin', 'librarian')
    )
  );

notify pgrst, 'reload schema';
