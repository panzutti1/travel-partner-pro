-- Demo flight routes with fixed schedules (is_demo suppliers only). Adds route services next to the
-- general ones; safe to run twice.
WITH r(company, title, rfrom, rto, sched) AS (VALUES
  ('Gulf Wings Demo', 'القاهرة ⇄ جدة', 'القاهرة', 'جدة', '[
     {"side":"go","airline":"مصر للطيران","flight_no":"MS 643","time":"07:30","arrival_time":"10:00","days":[]},
     {"side":"go","airline":"الخطوط السعودية","flight_no":"SV 306","time":"15:10","arrival_time":"17:40","days":[6,2,4]},
     {"side":"back","airline":"مصر للطيران","flight_no":"MS 644","time":"11:30","arrival_time":"13:55","days":[]},
     {"side":"back","airline":"الخطوط السعودية","flight_no":"SV 307","time":"19:00","arrival_time":"21:20","days":[6,2,4]}]'::jsonb),
  ('Gulf Wings Demo', 'القاهرة ⇄ دبي', 'القاهرة', 'دبي', '[
     {"side":"go","airline":"فلاي دبي","flight_no":"FZ 924","time":"02:45","arrival_time":"08:10","days":[]},
     {"side":"back","airline":"فلاي دبي","flight_no":"FZ 923","time":"23:15","arrival_time":"01:05","days":[]}]'::jsonb),
  ('Air Tickets Hub Demo', 'القاهرة ⇄ الغردقة', 'القاهرة', 'الغردقة', '[
     {"side":"go","airline":"مصر للطيران","flight_no":"MS 252","time":"06:00","arrival_time":"07:05","days":[]},
     {"side":"go","airline":"إير كايرو","flight_no":"SM 401","time":"13:20","arrival_time":"14:25","days":[5,7,3]},
     {"side":"back","airline":"مصر للطيران","flight_no":"MS 253","time":"20:00","arrival_time":"21:05","days":[]}]'::jsonb),
  ('Air Tickets Hub Demo', 'القاهرة ⇄ شرم الشيخ', 'القاهرة', 'شرم الشيخ', '[
     {"side":"go","airline":"مصر للطيران","flight_no":"MS 151","time":"08:15","arrival_time":"09:20","days":[]},
     {"side":"back","airline":"مصر للطيران","flight_no":"MS 152","time":"18:30","arrival_time":"19:35","days":[]}]'::jsonb),
  ('Euro Travel Desk Demo', 'القاهرة ⇄ إسطنبول', 'القاهرة', 'إسطنبول', '[
     {"side":"go","airline":"الخطوط التركية","flight_no":"TK 691","time":"05:10","arrival_time":"08:45","days":[]},
     {"side":"back","airline":"الخطوط التركية","flight_no":"TK 690","time":"21:40","arrival_time":"23:15","days":[]}]'::jsonb))
INSERT INTO public.supplier_services(party_id, kind, title, route_from, route_to, schedules)
SELECT p.id, 'flight', r.title, r.rfrom, r.rto, ops_private.svc_schedules(r.sched)
FROM r JOIN public.parties p ON p.name = r.company AND p.is_demo
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_services s WHERE s.party_id = p.id AND s.kind = 'flight'
                    AND s.route_from = r.rfrom AND s.route_to = r.rto);
