-- Demo payment terms (is_demo hotel): Steigenberger Aldau Demo (الغردقة) — 20% before sending,
-- the rest may be collected on arrival in the demo cashbox, up to 50% paid at the hotel.
INSERT INTO public.payment_terms(accommodation_id, min_prepay_pct, arrival_account_id, hotel_pay, hotel_max_pct, notes)
SELECT h.id, 20, (SELECT id FROM public.cash_accounts WHERE code = 'DEMO-CB'), 'part', 50, 'تجريبي'
FROM public.accommodations h WHERE h.name = 'Steigenberger Aldau Demo' AND h.is_demo
ON CONFLICT (accommodation_id) DO NOTHING;
