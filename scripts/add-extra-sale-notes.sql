-- Free-text notes on a product / extra sale (e.g. "will pay Friday",
-- "colour: blue", "delivered to the office").
--
-- Run once in the Supabase SQL editor. Safe to re-run.

ALTER TABLE public.extra_sales
  ADD COLUMN IF NOT EXISTS notes TEXT;
