-- Hourly job: expire rates, expire stale price requests, send payment reminders, refresh payment statuses
create extension if not exists pg_cron;
select cron.schedule('valleyx-daily-jobs', '5 * * * *', $cron$ select public.run_daily_jobs(); $cron$);

-- Read-only account summary for the booking screen (sales see balances without the full ledger)
create or replace function public.client_account_summary(_client uuid)
returns table (prepaid_available numeric, receivable numeric, credit_limit numeric, credit_available numeric, payment_terms_days int)
language sql stable security definer set search_path = public as $$
  select greatest(-coalesce(sum(l.amount),0),0)::numeric(14,2),
         greatest(coalesce(sum(l.amount),0),0)::numeric(14,2),
         c.credit_limit,
         greatest(c.credit_limit - greatest(coalesce(sum(l.amount),0),0), 0)::numeric(14,2),
         c.payment_terms_days
  from public.clients c left join public.client_ledger l on l.client_id = c.id
  where c.id = _client
    and public.has_any_role(array['owner','auditor','sales_manager','sales_employee','finance_manager','finance_employee']::public.app_role[])
  group by c.id;
$$;
grant execute on function public.client_account_summary(uuid) to authenticated;
