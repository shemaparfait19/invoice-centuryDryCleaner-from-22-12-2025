-- Written comment on page 1 of the Daily Business Report, one per day.
-- Run once in the Supabase SQL editor.
CREATE TABLE IF NOT EXISTS public.daily_report_comments (
  report_date date PRIMARY KEY,
  comment text NOT NULL DEFAULT '',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_report_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all on daily_report_comments" ON public.daily_report_comments;
CREATE POLICY "Allow all on daily_report_comments" ON public.daily_report_comments FOR ALL USING (true) WITH CHECK (true);
GRANT ALL ON public.daily_report_comments TO anon, authenticated;
