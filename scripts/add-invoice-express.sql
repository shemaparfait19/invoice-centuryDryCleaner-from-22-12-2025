-- Express (rush) orders: the pickup deadline is promised tighter than usual,
-- and the app shows a shrinking countdown ring from drop-off to pickup.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS is_express BOOLEAN NOT NULL DEFAULT FALSE;

-- Fast per-day pickup counts for the "this day is full" warning.
CREATE INDEX IF NOT EXISTS invoices_pickup_date_idx
  ON public.invoices (pickup_date)
  WHERE status <> 'cancelled';
