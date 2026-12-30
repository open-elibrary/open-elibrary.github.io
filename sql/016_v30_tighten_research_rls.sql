-- ============================================================================
-- Digital Angkor Library — v30 Tighten Research RLS Policies
-- Restricts write access on research_categories & research_links strictly to
-- staff accounts (Super Administrator, Admin, Librarian) in public.profiles.
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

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
