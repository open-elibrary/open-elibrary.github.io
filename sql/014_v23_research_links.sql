-- ============================================================================
-- Digital Angkor Library — v23 Research Categories & External Links
-- Adds editable Research dropdown categories and external source links.
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

create table if not exists public.research_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.research_links (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.research_categories(id) on delete cascade,
  title text not null,
  url text not null,
  source_name text,
  description text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.research_categories enable row level security;
alter table public.research_links enable row level security;

drop policy if exists "Public read research categories" on public.research_categories;
create policy "Public read research categories" on public.research_categories
  for select to anon, authenticated using (true);

drop policy if exists "Staff write research categories" on public.research_categories;
create policy "Staff write research categories" on public.research_categories
  for all to authenticated using (true) with check (true);

drop policy if exists "Public read research links" on public.research_links;
create policy "Public read research links" on public.research_links
  for select to anon, authenticated using (true);

drop policy if exists "Staff write research links" on public.research_links;
create policy "Staff write research links" on public.research_links
  for all to authenticated using (true) with check (true);

notify pgrst, 'reload schema';
