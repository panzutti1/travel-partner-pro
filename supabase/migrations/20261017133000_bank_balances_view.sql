-- Expose each bank account's ledger account and how many movements are not yet reconciled
create or replace view public.bank_account_balances with (security_invoker = true) as
select a.id, a.code, a.bank_name, a.account_name, a.account_last4, a.currency, a.opening_balance, a.opening_date,
  a.statement_balance, a.statement_date, a.is_active, a.created_at,
  a.opening_balance + coalesce(sum(case when t.direction = 'in' then t.amount else -t.amount end), 0) as book_balance,
  a.gl_account_id,
  coalesce(sum(case when t.is_reconciled then 0 else 1 end) filter (where t.id is not null), 0)::int as unreconciled_count
from public.bank_accounts a
left join public.bank_transactions t on t.bank_account_id = a.id
group by a.id;
