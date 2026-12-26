-- Valley X — I1: fix the 56 functions the security advisor flags «Function Search Path Mutable» (lint 0011).
-- ENVIRONMENT: STAGING FIRST. Production only after the owner approves THIS file, a same-day verified backup exists,
-- and the staging timings below are recorded.
-- Facts (production, read-only, 2026-12-07): all 56 are SECURITY INVOKER (none runs with raised rights), so the
-- exposure is low: a caller can only shadow names for themselves. The value set here, `public, extensions, pg_temp`,
-- is what API sessions already resolve (`"$user", public, extensions`) — no function body is changed.
-- TRAP: a LANGUAGE sql function with a SET clause is no longer inlined by the planner. 41 of the 56 are SQL helpers
-- used inside big read queries (ext_unit_count, as_date, wht_calc, kpi_*, plan_*). Part A (plpgsql, no inlining to
-- lose) is safe; Part B must be timed on staging first (booking board, manifest, statements, KPI pages, strategy).
-- Run:  PGOPTIONS='-c vx.env=staging' psql "$STAGING_DB_URL" --single-transaction -v ON_ERROR_STOP=1 -f this.sql
-- Rollback: I1_search_path_hardening.rollback.sql
DO $guard$
BEGIN
  IF coalesce(current_setting('vx.env', true), '') NOT IN ('staging', 'production-approved') THEN
    RAISE EXCEPTION 'refused: set vx.env=staging (or vx.env=production-approved after the owner approves this exact file)';
  END IF;
END
$guard$;

-- Part A: plpgsql (15) — no planner change
ALTER FUNCTION ops_private.ext_lines_drop(_lines jsonb, _drops jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.fa_clean(_life integer, _salvage numeric, _cost numeric) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.fa_target(a fixed_assets, _month date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ledger_balanced() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ledger_immutable() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ledger_line_base() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.party_adjust_guard() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.party_discounts_guard() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.sup_rules_clean(_j jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.voucher_date(_t text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.voucher_no_delete() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.web_no_delete() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.web_strip(_j jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION strat_private.plan_target(_kind text, _months jsonb, _from date, _to date, _asof date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION strat_private.prev_window(_from date, _to date, _asof date) SET search_path = public, extensions, pg_temp;

-- Part B: LANGUAGE sql (41) — loses inlining; time the read pages on staging before production
ALTER FUNCTION ops_private.as_date(_t text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.chat_delete_window() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.chat_event_label(_event text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.chq_alive(_status text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.chq_covering(_status text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.chq_workdays(_from date, _to date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.custody_today() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.customer_kind(p parties) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ext_person_key(_extra uuid) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ext_room_id(_extra uuid, _i integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ext_unit_count(e reservation_extras) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ext_unit_word(_kind text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.fa_auto_accum(_cost numeric, _salvage numeric, _life integer, _in_service date, _as_of date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.fa_base(a fixed_assets, OUT first_month date, OUT accum0 numeric, OUT months_left integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.fa_months(_from date, _to date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.group_settle_compat(s jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.hr_dist_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.kpi_catalog() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.kpi_group(_dept text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ledger_line(_account uuid, _amount numeric, _currency text, _party uuid, _res uuid, _line uuid, _memo text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.ledger_today() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.margin_unit(_kind text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.pay_month_end(_month date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.scq_leaf_text(_b cheque_books, _leaf bigint) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.web_num(_v jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.web_slug(_s text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.wht_base(_gross numeric, _vat boolean) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.wht_calc(_gross numeric, _rate numeric, _vat boolean) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION ops_private.wht_quarter_range(_year integer, _q integer, OUT d_from date, OUT d_to date, OUT due date) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.gm_inbox() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.hotel_set_status(_hotel uuid, _status text, _dry boolean) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_admin_list() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_listing_set(_kind text, _id uuid, _p jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_offer_price_save(_offer uuid, _prices jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_rate_rooms_get(_rate uuid) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_rate_rooms_save(_rate uuid, _items jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_request_act(_id uuid, _action text, _note text, _reservation uuid) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.web_requests_list(_status text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION strat_private.plan_ach(_kind text, _target numeric, _actual numeric) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION strat_private.plan_metric(_metric text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION strat_private.plan_months(_from date, _to date) SET search_path = public, extensions, pg_temp;

-- Check: every one of the 56 now has its own search_path; otherwise the whole file fails (and, with
-- --single-transaction, nothing above is kept).
DO $check$
DECLARE missing text;
BEGIN
  SELECT string_agg(f, ', ') INTO missing
    FROM unnest(ARRAY[
    'ops_private.ext_lines_drop(jsonb, jsonb)',
    'ops_private.fa_clean(integer, numeric, numeric)',
    'ops_private.fa_target(fixed_assets, date)',
    'ops_private.ledger_balanced()',
    'ops_private.ledger_immutable()',
    'ops_private.ledger_line_base()',
    'ops_private.party_adjust_guard()',
    'ops_private.party_discounts_guard()',
    'ops_private.sup_rules_clean(jsonb)',
    'ops_private.voucher_date(text)',
    'ops_private.voucher_no_delete()',
    'ops_private.web_no_delete()',
    'ops_private.web_strip(jsonb)',
    'strat_private.plan_target(text, jsonb, date, date, date)',
    'strat_private.prev_window(date, date, date)',
    'ops_private.as_date(text)',
    'ops_private.chat_delete_window()',
    'ops_private.chat_event_label(text)',
    'ops_private.chq_alive(text)',
    'ops_private.chq_covering(text)',
    'ops_private.chq_workdays(date, date)',
    'ops_private.custody_today()',
    'ops_private.customer_kind(parties)',
    'ops_private.ext_person_key(uuid)',
    'ops_private.ext_room_id(uuid, integer)',
    'ops_private.ext_unit_count(reservation_extras)',
    'ops_private.ext_unit_word(text)',
    'ops_private.fa_auto_accum(numeric, numeric, integer, date, date)',
    'ops_private.fa_base(fixed_assets)',
    'ops_private.fa_months(date, date)',
    'ops_private.group_settle_compat(jsonb)',
    'ops_private.hr_dist_m(double precision, double precision, double precision, double precision)',
    'ops_private.kpi_catalog()',
    'ops_private.kpi_group(text)',
    'ops_private.ledger_line(uuid, numeric, text, uuid, uuid, uuid, text)',
    'ops_private.ledger_today()',
    'ops_private.margin_unit(text)',
    'ops_private.pay_month_end(date)',
    'ops_private.scq_leaf_text(cheque_books, bigint)',
    'ops_private.web_num(jsonb)',
    'ops_private.web_slug(text)',
    'ops_private.wht_base(numeric, boolean)',
    'ops_private.wht_calc(numeric, numeric, boolean)',
    'ops_private.wht_quarter_range(integer, integer)',
    'public.gm_inbox()',
    'public.hotel_set_status(uuid, text, boolean)',
    'public.web_admin_list()',
    'public.web_listing_set(text, uuid, jsonb)',
    'public.web_offer_price_save(uuid, jsonb)',
    'public.web_rate_rooms_get(uuid)',
    'public.web_rate_rooms_save(uuid, jsonb)',
    'public.web_request_act(uuid, text, text, uuid)',
    'public.web_requests_list(text)',
    'strat_private.plan_ach(text, numeric, numeric)',
    'strat_private.plan_metric(text)',
    'strat_private.plan_months(date, date)'
    ]) AS f
   WHERE NOT EXISTS (SELECT 1 FROM pg_proc p, unnest(p.proconfig) c
                      WHERE p.oid = f::regprocedure AND c LIKE 'search_path=%');
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'I1 incomplete — still without search_path: %', missing;
  END IF;
  RAISE NOTICE 'I1: all 56 functions have search_path set';
END
$check$;
