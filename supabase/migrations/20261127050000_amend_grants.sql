-- «مالكش صلاحية» on every hotel amendment (contracted and outside) since 2026-11-25 (fix 2026-11-27).
-- 20261125180000_amend_waits_for_gm routed public.hotel_booking_amend / _external (invoker wrappers) through
-- the new SECURITY DEFINER ops_private.hb_amend_or_hold but never granted it to `authenticated`, so the
-- wrapper failed with «permission denied for function hb_amend_or_hold» for everybody, the GM included.
-- Same for price_amend_get / price_amend_withdraw behind their public wrappers. Grant them like the other
-- ops_private functions behind invoker wrappers (each still checks the caller itself: hb_require …).
GRANT EXECUTE ON FUNCTION ops_private.hb_amend_or_hold(text, uuid, jsonb, text),
  ops_private.price_amend_get(uuid), ops_private.price_amend_withdraw(uuid) TO authenticated;
