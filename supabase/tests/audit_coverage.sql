-- rollback-only: the audit trail after 20261211135723_audit_coverage
-- (new tables audited with parent links, ignored columns, deletes, no duplicate on party_delete,
--  cost keys stripped in audit_feed for non-cost readers, raw table needs both permissions)
BEGIN;
DO $t$
DECLARE
  gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  sales uuid;
  r record;
  n int; n0 int; total int; seen int;
  pid uuid;
  d jsonb;
  res text := '';
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  -- 1. hotel_bookings: an update is logged with its booking in details.parent
  SELECT hb.ctid AS c, hb.reservation_id INTO r FROM hotel_bookings hb LIMIT 1;
  UPDATE hotel_bookings SET supplier_due_date = coalesce(supplier_due_date, current_date) + 1 WHERE ctid = r.c;
  SELECT count(*) INTO n FROM audit_log
   WHERE created_at = now() AND entity = 'hotel_bookings' AND action = 'md_update'
     AND details -> 'parent' ->> 'reservation_id' = r.reservation_id::text
     AND details -> 'changes' ? 'supplier_due_date';
  IF n <> 1 THEN RAISE EXCEPTION 'hotel_bookings update not logged with parent (%)', n; END IF;
  res := res || 'hb ok; ';

  -- 2. transfer_requests: pay_by is ignored (tr_pay_by_set logs it), other columns are logged
  SELECT id INTO r FROM transfer_requests LIMIT 1;
  SELECT count(*) INTO n0 FROM audit_log WHERE created_at = now() AND entity = 'transfer_requests';
  BEGIN
    UPDATE transfer_requests SET pay_by = coalesce(pay_by, current_date) + 1 WHERE id = r.id;
    SELECT count(*) INTO n FROM audit_log WHERE created_at = now() AND entity = 'transfer_requests';
    IF n <> n0 THEN RAISE EXCEPTION 'pay_by should not be logged by the trigger'; END IF;
    UPDATE transfer_requests SET decision_note = coalesce(decision_note, '') || ' .' WHERE id = r.id;
    SELECT count(*) INTO n FROM audit_log WHERE created_at = now() AND entity = 'transfer_requests' AND entity_id = r.id;
    IF n <> 1 THEN RAISE EXCEPTION 'transfer request change not logged (%)', n; END IF;
    res := res || 'tr ok; ';
  EXCEPTION WHEN raise_exception THEN RAISE; WHEN OTHERS THEN res := res || 'tr guarded (' || SQLERRM || '); ';
  END;

  -- 3. a cost line (no id) is tied to its service line
  SELECT ec.ctid AS c, ec.extra_id INTO r FROM reservation_extra_costs ec LIMIT 1;
  BEGIN
    UPDATE reservation_extra_costs SET cost_note = coalesce(cost_note, '') || ' .' WHERE ctid = r.c;
    SELECT count(*) INTO n FROM audit_log
     WHERE created_at = now() AND entity = 'reservation_extra_costs' AND details -> 'parent' ->> 'extra_id' = r.extra_id::text;
    IF n <> 1 THEN RAISE EXCEPTION 'cost line not tied to its service (%)', n; END IF;
    res := res || 'cost ok; ';
  EXCEPTION WHEN raise_exception THEN RAISE; WHEN OTHERS THEN res := res || 'cost guarded (' || SQLERRM || '); ';
  END;

  -- 4. a delete is logged (guest removed from a booking), with its booking
  SELECT g.id, g.reservation_id INTO r FROM reservation_guests g LIMIT 1;
  IF r.id IS NOT NULL THEN
    BEGIN
      DELETE FROM reservation_guests WHERE id = r.id;
      SELECT count(*) INTO n FROM audit_log
       WHERE created_at = now() AND entity = 'reservation_guests' AND action = 'md_delete' AND entity_id = r.id
         AND details -> 'parent' ->> 'reservation_id' = r.reservation_id::text AND details -> 'changes' ? 'full_name';
      IF n <> 1 THEN RAISE EXCEPTION 'delete not logged (%)', n; END IF;
      res := res || 'delete ok; ';
    EXCEPTION WHEN raise_exception THEN RAISE; WHEN OTHERS THEN res := res || 'delete guarded (' || SQLERRM || '); ';
    END;
  END IF;

  -- 5. party_delete: its own line only, no per-row delete lines for the party or its details
  SELECT p.id INTO pid FROM parties p WHERE NOT p.is_demo AND cardinality(ops_private.party_archive_blockers(p.id)) = 0 LIMIT 1;
  IF pid IS NOT NULL THEN
    PERFORM public.party_delete(pid, 'تجربة سجل التدقيق');
    SELECT count(*) INTO n FROM audit_log WHERE created_at = now() AND action = 'party_delete' AND entity_id = pid;
    IF n <> 1 THEN RAISE EXCEPTION 'party_delete line missing'; END IF;
    SELECT count(*) INTO n FROM audit_log WHERE created_at = now() AND action = 'md_delete'
       AND (entity_id = pid OR details -> 'parent' ->> 'party_id' = pid::text);
    IF n <> 0 THEN RAISE EXCEPTION 'duplicate delete lines for a deleted party (%)', n; END IF;
    res := res || 'party_delete no-dup ok; ';
  END IF;

  -- 6. an unchanged update writes nothing
  SELECT count(*) INTO n0 FROM audit_log WHERE created_at = now();
  UPDATE accommodations SET name = name WHERE id = (SELECT id FROM accommodations LIMIT 1);
  SELECT count(*) INTO n FROM audit_log WHERE created_at = now();
  IF n <> n0 THEN RAISE EXCEPTION 'no-op update logged'; END IF;

  -- 7. cost keys stripped for non-cost readers
  d := md_private.audit_details_for('reservation_extras',
         '{"key":"x","changes":{"details":{"before":{"trip":"a","unit_cost":"1","margin_floor":{"egp":1}},"after":{"trip":"b","unit_cost":"2"}},"cost_unit":{"before":1,"after":2},"notes":{"before":"","after":"n"}},"parent":{"reservation_id":"r"}}'::jsonb);
  IF d::text ~ '(unit_cost|cost_unit|margin_floor)' OR d #>> '{changes,details,after,trip}' <> 'b'
     OR d #>> '{changes,notes,after}' <> 'n' OR d #>> '{parent,reservation_id}' <> 'r' THEN
    RAISE EXCEPTION 'strip wrong: %', d;
  END IF;
  d := md_private.audit_details_for('reservation_stay_costs', '{"key":null,"changes":{"cost_unit":{"before":1,"after":2}}}'::jsonb);
  IF d -> 'changes' <> '{}'::jsonb THEN RAISE EXCEPTION 'cost table not emptied: %', d; END IF;
  d := md_private.audit_details_for('cancellation_settlements', '{"changes":{"cost":1,"supplier_paid":2,"proposed_supplier_fee":3,"proposed_customer_fee":4}}'::jsonb);
  IF d -> 'changes' <> '{"proposed_customer_fee":4}'::jsonb THEN RAISE EXCEPTION 'supplier side not stripped: %', d; END IF;
  res := res || 'strip ok; ';

  -- 8. who reads what (as the API role)
  SELECT count(*) INTO total FROM audit_log;
  SELECT a.user_id INTO sales FROM access_assignments a
   WHERE a.role_code = 'sales'
     AND NOT EXISTS (SELECT 1 FROM access_assignments x WHERE x.user_id = a.user_id AND x.role_code IN ('system_administrator', 'general_manager'))
   LIMIT 1;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO seen FROM audit_feed;
  IF seen <> total THEN RAISE EXCEPTION 'GM feed % <> %', seen, total; END IF;
  SELECT count(*) INTO seen FROM audit_log;
  IF seen <> total THEN RAISE EXCEPTION 'GM table % <> %', seen, total; END IF;
  SELECT count(*) INTO seen FROM audit_feed WHERE details ? 'masked';
  IF seen <> 0 THEN RAISE EXCEPTION 'GM sees masked rows'; END IF;
  IF sales IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', sales, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO seen FROM audit_feed;
    IF seen <> 0 THEN RAISE EXCEPTION 'sales sees the feed (%)', seen; END IF;
    SELECT count(*) INTO seen FROM audit_log;
    IF seen <> 0 THEN RAISE EXCEPTION 'sales sees the table (%)', seen; END IF;
  END IF;
  RESET ROLE;
  res := res || 'access ok';

  RAISE EXCEPTION 'R:%', res;
END $t$;
ROLLBACK;
