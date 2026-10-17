-- Signed-in staff only for the Phase 2 document / change / supplier-invoice actions.
-- Contains REVOKE, so the Supabase SQL editor asks for confirmation. Safe to run more than once.
alter function internal.line(uuid, numeric, numeric, text, uuid, uuid) set search_path = public;

revoke execute on function public.request_date_change(uuid, jsonb) from public, anon;
revoke execute on function public.decide_date_change(uuid, boolean, text) from public, anon;
revoke execute on function public.record_supplier_invoice(jsonb) from public, anon;
revoke execute on function public.decide_supplier_variance(uuid, boolean, text) from public, anon;

grant execute on function public.request_date_change(uuid, jsonb), public.decide_date_change(uuid, boolean, text),
  public.record_supplier_invoice(jsonb), public.decide_supplier_variance(uuid, boolean, text) to authenticated;

-- Functions created later by migrations shouldn't be callable by anonymous visitors by default
alter default privileges in schema public revoke execute on functions from public, anon;
