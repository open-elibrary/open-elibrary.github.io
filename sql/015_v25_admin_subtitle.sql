-- ============================================================================
-- Digital Angkor Library — v25 Editable Admin Center Subtitle
-- Adds admin_subtitle column to settings so Super Administrator can customize
-- the label shown below "Digital Angkor" in the Admin sidebar.
-- Run in Supabase Dashboard → SQL Editor.
-- ============================================================================

alter table if exists public.settings
  add column if not exists admin_subtitle text default 'Admin Center · v25';

update public.settings
set admin_subtitle = 'Admin Center · v25'
where id = 1 and (admin_subtitle is null or trim(admin_subtitle) = '');

notify pgrst, 'reload schema';
