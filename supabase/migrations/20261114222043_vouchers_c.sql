-- public wrappers
CREATE OR REPLACE FUNCTION public.voucher_issue(_reservation uuid, _whole_trip boolean DEFAULT false, _kind text DEFAULT NULL,
  _lang text DEFAULT NULL, _extras jsonb DEFAULT '{}'::jsonb, _terms jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_issue(_reservation, _whole_trip, _kind, _lang, _extras, _terms) $$;
CREATE OR REPLACE FUNCTION public.voucher_cancel(_voucher uuid, _reason text) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_cancel(_voucher, _reason) $$;
CREATE OR REPLACE FUNCTION public.voucher_log(_voucher uuid, _event text) RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_log(_voucher, _event) $$;
CREATE OR REPLACE FUNCTION public.voucher_list(_reservation uuid) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_list(_reservation) $$;
CREATE OR REPLACE FUNCTION public.voucher_get(_voucher uuid) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_get(_voucher) $$;
CREATE OR REPLACE FUNCTION public.voucher_search(_q text DEFAULT '', _status text DEFAULT '', _from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_search(_q, _status, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.voucher_terms_save(_kind text, _lang text, _terms jsonb) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_terms_save(_kind, _lang, _terms) $$;
CREATE OR REPLACE FUNCTION public.voucher_settings_save(_default_lang text, _emergency_phone text) RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_settings_save(_default_lang, _emergency_phone) $$;
CREATE OR REPLACE FUNCTION public.voucher_verify(_token text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT ops_private.voucher_verify(_token) $$;

REVOKE ALL ON FUNCTION ops_private.voucher_date(text), ops_private.voucher_clean_details(jsonb), ops_private.voucher_data(uuid), ops_private.voucher_group_data(uuid),
  ops_private.voucher_kind_for(uuid), ops_private.voucher_terms_for(text, text), ops_private.voucher_confirmed(uuid, uuid),
  ops_private.voucher_json(public.vouchers, boolean), ops_private.voucher_make(uuid, uuid, text, text, jsonb, jsonb, boolean),
  ops_private.voucher_can_issue(uuid), ops_private.voucher_issue(uuid, boolean, text, text, jsonb, jsonb),
  ops_private.voucher_cancel(uuid, text), ops_private.voucher_log(uuid, text), ops_private.voucher_list(uuid),
  ops_private.voucher_get(uuid), ops_private.voucher_search(text, text, date, date), ops_private.voucher_verify(text),
  ops_private.voucher_terms_save(text, text, jsonb), ops_private.voucher_settings_save(text, text),
  ops_private.voucher_on_stage(), ops_private.voucher_no_delete() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.voucher_issue(uuid, boolean, text, text, jsonb, jsonb), ops_private.voucher_cancel(uuid, text),
  ops_private.voucher_log(uuid, text), ops_private.voucher_list(uuid), ops_private.voucher_get(uuid),
  ops_private.voucher_search(text, text, date, date), ops_private.voucher_terms_save(text, text, jsonb),
  ops_private.voucher_settings_save(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.voucher_issue(uuid, boolean, text, text, jsonb, jsonb), public.voucher_cancel(uuid, text),
  public.voucher_log(uuid, text), public.voucher_list(uuid), public.voucher_get(uuid), public.voucher_search(text, text, date, date),
  public.voucher_terms_save(text, text, jsonb), public.voucher_settings_save(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.voucher_issue(uuid, boolean, text, text, jsonb, jsonb), public.voucher_cancel(uuid, text),
  public.voucher_log(uuid, text), public.voucher_list(uuid), public.voucher_get(uuid), public.voucher_search(text, text, date, date),
  public.voucher_terms_save(text, text, jsonb), public.voucher_settings_save(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.voucher_verify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.voucher_verify(text) TO anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- default terms (editable on «إعدادات الفاوتشر»)
INSERT INTO public.voucher_terms (kind, lang, terms) VALUES
('all', 'ar', jsonb_build_object(
  'cancellation', 'الإلغاء حسب سياسة مقدم الخدمة المؤكدة وقت الحجز. أي إلغاء لازم يكون كتابةً عن طريق الشركة.',
  'amendment', 'أي تعديل في الأسماء أو التواريخ أو الخدمات يتم عن طريق الشركة فقط، وبيصدر بعده فاوتشر معدّل يلغي النسخة السابقة.',
  'no_show', 'في حالة عدم الحضور في الميعاد المحدد بيتم تطبيق سياسة عدم الحضور الخاصة بمقدم الخدمة، وممكن تُحتسب الخدمة كاملة.',
  'refund', 'لا يتم استرداد أي مبلغ لخدمة غير مستخدمة بعد بدايتها إلا بموافقة مقدم الخدمة.',
  'identification', 'لازم يكون مع كل ضيف إثبات شخصية ساري (بطاقة رقم قومي أو جواز سفر)، ومستند يثبت القرابة للأطفال عند الطلب.',
  'provider', 'برجاء تقديم هذا الفاوتشر (مطبوع أو على الموبايل) لمقدم الخدمة عند الوصول.')),
('all', 'en', jsonb_build_object(
  'cancellation', 'Cancellations follow the service provider''s policy confirmed at the time of booking and must be made in writing through our office.',
  'amendment', 'Any change to names, dates or services must be made through our office only; an amended voucher will be issued and replaces the previous one.',
  'no_show', 'In case of no-show, the provider''s no-show policy applies and the full service may be charged.',
  'refund', 'No refund is due for unused services once they have started unless approved by the service provider.',
  'identification', 'Each guest must carry a valid ID or passport; proof of relationship for children may be requested.',
  'provider', 'Please present this voucher (printed or on a mobile device) to the service provider upon arrival.')),
('hotel', 'ar', jsonb_build_object(
  'checkin', 'الدخول من الساعة 2 ظهرًا والخروج حتى الساعة 12 ظهرًا ما لم يذكر الفندق غير ذلك. الدخول المبكر والخروج المتأخر حسب الإتاحة وبرسوم من الفندق.',
  'provider', 'برجاء تقديم هذا الفاوتشر في الاستقبال عند الوصول. أي خدمات إضافية غير مذكورة في الفاوتشر (مكالمات، ميني بار، مطاعم خارج النظام) يتم دفعها مباشرة للفندق.')),
('hotel', 'en', jsonb_build_object(
  'checkin', 'Check-in from 14:00 and check-out until 12:00 unless stated otherwise by the hotel. Early check-in and late check-out are subject to availability and hotel charges.',
  'provider', 'Please present this voucher at the reception upon arrival. Any extras not listed on this voucher (telephone, minibar, à la carte dining) are payable directly to the hotel.')),
('transport', 'ar', jsonb_build_object(
  'provider', 'برجاء التواجد في نقطة التجمع قبل الميعاد بـ 15 دقيقة. التأخير عن الميعاد قد يؤدي لفقدان الخدمة بدون استرداد.')),
('transport', 'en', jsonb_build_object(
  'provider', 'Please be at the meeting point 15 minutes before the pickup time. Late arrival may result in loss of service without refund.')),
('transfer', 'ar', jsonb_build_object(
  'provider', 'المندوب هيكون في انتظارك في صالة الوصول بلافتة باسمك. في حالة تأخير الرحلة برجاء التواصل على رقم الطوارئ.')),
('transfer', 'en', jsonb_build_object(
  'provider', 'Our representative will meet you at the arrivals hall holding a sign with your name. In case of flight delay please call the emergency number.')),
('tour', 'ar', jsonb_build_object(
  'provider', 'برجاء التواجد في نقطة التجمع قبل الميعاد بـ 15 دقيقة، وارتداء ملابس وأحذية مناسبة.')),
('tour', 'en', jsonb_build_object(
  'provider', 'Please be at the meeting point 15 minutes before the start time and wear comfortable clothing and shoes.'))
ON CONFLICT (kind, lang) DO NOTHING;
