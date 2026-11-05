-- budget history in the order things happened, even within one transaction
ALTER TABLE public.budget_events ALTER COLUMN created_at SET DEFAULT clock_timestamp();
