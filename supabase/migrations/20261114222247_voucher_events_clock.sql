-- events inside one transaction keep their real order
ALTER TABLE public.voucher_events ALTER COLUMN created_at SET DEFAULT clock_timestamp();
