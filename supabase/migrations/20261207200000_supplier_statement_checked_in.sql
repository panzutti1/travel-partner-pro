-- The supplier statement (PDF) follows the supplier page (owner 2026-12-07: «مستحق علينا إزاي المبلغ ده، ويكون فيه
-- الحجوزات اللي اتسكنت واكتملت بس، الجاية لأ»): `party_statement_detail` adds `checked_in` to each booking (checked in /
-- done, or a room marked «سكن») and, for a supplier, `insurance` (our insurance with him now, `sup_pools`). The paper
-- takes the insurance out of «المدفوع» and the coming bookings out of «المستحق», and shows both apart. Read-only.
-- Guarded text replace. Owner's authorization («tab2»).
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
  out := replace(src, $a$    out_b := out_b || jsonb_build_array(b);$a$, $b$    b := b || jsonb_build_object('checked_in', coalesce(b->>'stage', '') = 'checked_in'
      OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = rid AND ra.status = 'in'));
    out_b := out_b || jsonb_build_array(b);$b$);
  IF out = src THEN RAISE EXCEPTION 'party_statement_detail changed (bookings)'; END IF;
  src := out;
  out := replace(src, $a$  RETURN d || ops_private.party_statement_detail_adj(_party, _side, _currency, _from, _to) || jsonb_build_object('bookings', out_b,$a$,
    $b$  RETURN d || ops_private.party_statement_detail_adj(_party, _side, _currency, _from, _to) || jsonb_build_object('bookings', out_b,
    'insurance', CASE WHEN _side = 'supplier'
                      THEN coalesce((SELECT x.insurance FROM ops_private.sup_pools(_party, coalesce(d->>'currency', _currency)) x), 0)
                      ELSE 0 END,$b$);
  IF out = src THEN RAISE EXCEPTION 'party_statement_detail changed (return)'; END IF;
  EXECUTE out;
END $patch$;
