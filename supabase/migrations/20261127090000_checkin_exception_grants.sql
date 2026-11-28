-- «ابعت طلب استثناء للمدير العام» always failed with «تعذر إرسال الطلب» (owner 2026-11-27): the public wrappers are
-- SECURITY INVOKER (the project's pattern) but 20261127030000_checkin_exception_requests revoked EXECUTE on the
-- ops_private functions they call from `authenticated`, so every call was «permission denied» (403).
-- Each of them checks the caller itself (`hb_require` / `hb_can_view`; deciding needs `transfer_requests.approve`).
GRANT EXECUTE ON FUNCTION
  ops_private.checkin_exception_request(uuid, jsonb, text, text, numeric),
  ops_private.checkin_exception_decide(uuid, boolean, text),
  ops_private.checkin_exception_get(uuid),
  ops_private.checkin_exception_withdraw(uuid),
  ops_private.checkin_exceptions_waiting()
TO authenticated;
