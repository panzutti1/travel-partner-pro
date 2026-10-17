-- PENDING: needs explicit approval (the connector treats DELETE/REVOKE as destructive).
-- Adds role assignment for the Owner and restricts which functions the API may call.
-- Apply in Supabase → SQL editor, or approve it when Claude applies it.

create or replace function public.set_user_roles(_user uuid, _roles public.app_role[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner']::public.app_role[]);
  if _user = auth.uid() and not ('owner' = any(_roles)) then
    raise exception 'You cannot remove your own Owner role';
  end if;
  delete from public.user_roles where user_id = _user and role <> all(_roles);
  insert into public.user_roles (user_id, role) select _user, r from unnest(_roles) r
    on conflict (user_id, role) do nothing;
  perform public._audit('roles_changed', 'profile', _user, jsonb_build_object('roles', _roles));
end $$;

-- ───────────────────────── Permissions on functions
-- Supabase grants EXECUTE to anon and authenticated by default, so revoke from all three,
-- then give signed-in users only the functions the app calls. Internal helpers stay private.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.has_role, public.has_any_role, public.is_staff, public.list_receiving_accounts, public.booking_money,
  public.set_user_roles, public.set_user_active, public.save_hotel, public.save_rate, public.submit_rate, public.approve_rate,
  public.archive_rate, public.return_rate_to_draft, public.find_rates, public.create_price_request,
  public.update_price_request_status, public.respond_price_request, public.save_client, public.save_booking,
  public.submit_booking, public.decide_price_exception, public.approve_credit_override, public.booking_credit_check,
  public.finance_review, public.record_payment, public.verify_payment, public.reservation_action,
  public.confirm_reservation, public.cancel_booking, public.save_bank_account, public.client_deposit,
  public.bank_transfer, public.pay_supplier, public.client_account_summary
to authenticated;

-- Phase 2 functions (safe to re-run)
grant execute on function public.save_settings, public.save_gl_account, public.submit_expense, public.decide_expense,
  public.pay_expense, public.refund_client, public.save_manual_journal, public.post_journal, public.reverse_journal,
  public.set_reconciled, public.trial_balance, public.profit_and_loss, public.general_ledger, public.receivables_aging,
  public.payables_aging, public.cash_flow to authenticated;
