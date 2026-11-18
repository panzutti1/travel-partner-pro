-- the latest request of a booking is found by time: two in one transaction must not tie
ALTER TABLE public.price_approvals ALTER COLUMN requested_at SET DEFAULT clock_timestamp();
