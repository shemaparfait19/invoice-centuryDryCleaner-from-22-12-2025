-- Lets a client be saved without a phone number (product sales).
-- UNIQUE still applies to numbers that are entered; several clients may have none.
-- Run once in the Supabase SQL editor.
ALTER TABLE public.clients ALTER COLUMN phone DROP NOT NULL;
