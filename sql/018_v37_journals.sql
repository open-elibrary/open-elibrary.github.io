-- Open E-Library v37: Academic Journals table (Public Read, Staff-Only Write)
-- Run in Supabase Dashboard → SQL Editor

CREATE TABLE IF NOT EXISTS public.journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  authors TEXT,
  publisher TEXT,
  volume_issue TEXT,
  pub_year INT,
  category TEXT,
  description TEXT,
  file_url TEXT,
  storage_path TEXT,
  external_url TEXT,
  cover_url TEXT,
  published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.journals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "journals_public_read" ON public.journals;
CREATE POLICY "journals_public_read"
  ON public.journals FOR SELECT
  USING (published = true OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(p.role) IN ('super administrator', 'admin', 'librarian')
  ));

DROP POLICY IF EXISTS "journals_staff_write" ON public.journals;
CREATE POLICY "journals_staff_write"
  ON public.journals FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(p.role) IN ('super administrator', 'admin', 'librarian')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(p.role) IN ('super administrator', 'admin', 'librarian')
  ));

-- Optional cleanup of stale brand/hero overrides so updated branding shows immediately
UPDATE public.settings
SET
  library_name_en = 'Open E-Library',
  library_name_kh = 'បណ្ណាល័យអេឡិចត្រូនិក',
  tagline_en = '',
  tagline_kh = '',
  ui_overrides = (
    COALESCE(ui_overrides, '{}'::jsonb)
    #- '{en,footer_rights}'
    #- '{kh,footer_rights}'
    #- '{en,hero_title}'
    #- '{en,hero_sub}'
    #- '{en,tagline}'
    #- '{kh,tagline}'
  )
WHERE id = 1;
