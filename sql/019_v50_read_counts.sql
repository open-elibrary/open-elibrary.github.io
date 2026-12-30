-- Open E-Library v51: Bulletproof total read counters for E-Books and Journals
-- Safe to run multiple times in Supabase Dashboard → SQL Editor

ALTER TABLE public.digital_resources
  ADD COLUMN IF NOT EXISTS read_count INT NOT NULL DEFAULT 0;

ALTER TABLE public.journals
  ADD COLUMN IF NOT EXISTS read_count INT NOT NULL DEFAULT 0;

-- Drop old UUID-only signatures if previously created so there is no overload conflict
DROP FUNCTION IF EXISTS public.increment_digital_read(UUID);
DROP FUNCTION IF EXISTS public.increment_journal_read(UUID);

CREATE OR REPLACE FUNCTION public.increment_digital_read(target_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.digital_resources
  SET read_count = COALESCE(read_count, 0) + 1
  WHERE id::text = target_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_journal_read(target_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.journals
  SET read_count = COALESCE(read_count, 0) + 1
  WHERE id::text = target_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_digital_read(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_journal_read(TEXT) TO anon, authenticated;
