-- Security finding (Lovable, 2026-11-30): web_offer_prices — and the same rule on web_rate_rooms / web_listings —
-- was readable by ANY signed-in account (USING true). The B2B site reads through its own public web_* functions
-- (SECURITY DEFINER), never these tables; only the staff screens that price and publish read them. Limit the read
-- to the rights that use them: sell_prices.manage (B2B prices), website.manage (publishing), web_requests.manage
-- (booking requests from the site). No data, function or write path changes.
ALTER POLICY web_offer_prices_read ON public.web_offer_prices
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
ALTER POLICY web_rate_rooms_read ON public.web_rate_rooms
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
ALTER POLICY web_listings_read ON public.web_listings
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
