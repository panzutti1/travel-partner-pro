-- Valley X — rollback of I1_search_path_hardening.sql: removes the search_path setting again (back to today's state).
-- Same environment rule as I1.
DO $guard$
BEGIN
  IF coalesce(current_setting('vx.env', true), '') NOT IN ('staging', 'production-approved') THEN
    RAISE EXCEPTION 'refused: set vx.env=staging (or vx.env=production-approved after the owner approves this exact file)';
  END IF;
END
$guard$;
ALTER FUNCTION ops_private.as_date(_t text) RESET search_path;
ALTER FUNCTION ops_private.chat_delete_window() RESET search_path;
ALTER FUNCTION ops_private.chat_event_label(_event text) RESET search_path;
ALTER FUNCTION ops_private.chq_alive(_status text) RESET search_path;
ALTER FUNCTION ops_private.chq_covering(_status text) RESET search_path;
ALTER FUNCTION ops_private.chq_workdays(_from date, _to date) RESET search_path;
ALTER FUNCTION ops_private.custody_today() RESET search_path;
ALTER FUNCTION ops_private.customer_kind(p parties) RESET search_path;
ALTER FUNCTION ops_private.ext_lines_drop(_lines jsonb, _drops jsonb) RESET search_path;
ALTER FUNCTION ops_private.ext_person_key(_extra uuid) RESET search_path;
ALTER FUNCTION ops_private.ext_room_id(_extra uuid, _i integer) RESET search_path;
ALTER FUNCTION ops_private.ext_unit_count(e reservation_extras) RESET search_path;
ALTER FUNCTION ops_private.ext_unit_word(_kind text) RESET search_path;
ALTER FUNCTION ops_private.fa_auto_accum(_cost numeric, _salvage numeric, _life integer, _in_service date, _as_of date) RESET search_path;
ALTER FUNCTION ops_private.fa_base(a fixed_assets, OUT first_month date, OUT accum0 numeric, OUT months_left integer) RESET search_path;
ALTER FUNCTION ops_private.fa_clean(_life integer, _salvage numeric, _cost numeric) RESET search_path;
ALTER FUNCTION ops_private.fa_months(_from date, _to date) RESET search_path;
ALTER FUNCTION ops_private.fa_target(a fixed_assets, _month date) RESET search_path;
ALTER FUNCTION ops_private.group_settle_compat(s jsonb) RESET search_path;
ALTER FUNCTION ops_private.hr_dist_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision) RESET search_path;
ALTER FUNCTION ops_private.kpi_catalog() RESET search_path;
ALTER FUNCTION ops_private.kpi_group(_dept text) RESET search_path;
ALTER FUNCTION ops_private.ledger_balanced() RESET search_path;
ALTER FUNCTION ops_private.ledger_immutable() RESET search_path;
ALTER FUNCTION ops_private.ledger_line(_account uuid, _amount numeric, _currency text, _party uuid, _res uuid, _line uuid, _memo text) RESET search_path;
ALTER FUNCTION ops_private.ledger_line_base() RESET search_path;
ALTER FUNCTION ops_private.ledger_today() RESET search_path;
ALTER FUNCTION ops_private.margin_unit(_kind text) RESET search_path;
ALTER FUNCTION ops_private.party_adjust_guard() RESET search_path;
ALTER FUNCTION ops_private.party_discounts_guard() RESET search_path;
ALTER FUNCTION ops_private.pay_month_end(_month date) RESET search_path;
ALTER FUNCTION ops_private.scq_leaf_text(_b cheque_books, _leaf bigint) RESET search_path;
ALTER FUNCTION ops_private.sup_rules_clean(_j jsonb) RESET search_path;
ALTER FUNCTION ops_private.voucher_date(_t text) RESET search_path;
ALTER FUNCTION ops_private.voucher_no_delete() RESET search_path;
ALTER FUNCTION ops_private.web_no_delete() RESET search_path;
ALTER FUNCTION ops_private.web_num(_v jsonb) RESET search_path;
ALTER FUNCTION ops_private.web_slug(_s text) RESET search_path;
ALTER FUNCTION ops_private.web_strip(_j jsonb) RESET search_path;
ALTER FUNCTION ops_private.wht_base(_gross numeric, _vat boolean) RESET search_path;
ALTER FUNCTION ops_private.wht_calc(_gross numeric, _rate numeric, _vat boolean) RESET search_path;
ALTER FUNCTION ops_private.wht_quarter_range(_year integer, _q integer, OUT d_from date, OUT d_to date, OUT due date) RESET search_path;
ALTER FUNCTION public.gm_inbox() RESET search_path;
ALTER FUNCTION public.hotel_set_status(_hotel uuid, _status text, _dry boolean) RESET search_path;
ALTER FUNCTION public.web_admin_list() RESET search_path;
ALTER FUNCTION public.web_listing_set(_kind text, _id uuid, _p jsonb) RESET search_path;
ALTER FUNCTION public.web_offer_price_save(_offer uuid, _prices jsonb) RESET search_path;
ALTER FUNCTION public.web_rate_rooms_get(_rate uuid) RESET search_path;
ALTER FUNCTION public.web_rate_rooms_save(_rate uuid, _items jsonb) RESET search_path;
ALTER FUNCTION public.web_request_act(_id uuid, _action text, _note text, _reservation uuid) RESET search_path;
ALTER FUNCTION public.web_requests_list(_status text) RESET search_path;
ALTER FUNCTION strat_private.plan_ach(_kind text, _target numeric, _actual numeric) RESET search_path;
ALTER FUNCTION strat_private.plan_metric(_metric text) RESET search_path;
ALTER FUNCTION strat_private.plan_months(_from date, _to date) RESET search_path;
ALTER FUNCTION strat_private.plan_target(_kind text, _months jsonb, _from date, _to date, _asof date) RESET search_path;
ALTER FUNCTION strat_private.prev_window(_from date, _to date, _asof date) RESET search_path;
