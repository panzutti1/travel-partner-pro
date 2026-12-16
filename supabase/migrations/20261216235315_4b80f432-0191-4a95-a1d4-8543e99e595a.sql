ALTER TABLE public.reservation_payment_plans ADD COLUMN IF NOT EXISTS collection_supplier_id uuid;
CREATE OR REPLACE FUNCTION ops_private.collection_supplier(_res uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT min(t.supplier_party_id::text)::uuid FROM public.reservation_line_totals t WHERE t.reservation_id=_res AND t.status <> 'cancelled' $$;
REVOKE ALL ON FUNCTION ops_private.collection_supplier(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION ops_private.collection_hotel_paid(_res uuid,_cur text) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT coalesce(sum(a.amount),0) FROM public.fin_allocations a JOIN public.fin_documents d ON d.id=a.document_id JOIN public.payment_methods m ON m.id=d.payment_method_id WHERE a.reservation_id=_res AND a.currency=_cur AND a.side IN ('customer','direct') AND a.status='active' AND d.status='posted' AND m.code IN ('hotel_cash','hotel_assign') $$;
REVOKE ALL ON FUNCTION ops_private.collection_hotel_paid(uuid,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION ops_private.collection_state(_anchor uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; rid uuid; cur text; hp numeric; op numeric; b jsonb; target jsonb; targets jsonb; cap numeric; take numeric; got numeric; left_ numeric; frontier numeric; usedh jsonb:='{}'; usedo jsonb:='{}'; outj jsonb:='[]'; nxt jsonb; total numeric:=0; paid numeric:=0; late_n int:=0; late_a numeric:=0; rids uuid[];
BEGIN
 SELECT array_agg(DISTINCT x) INTO rids FROM public.customer_installments i CROSS JOIN LATERAL unnest(i.reservation_ids) x WHERE i.anchor_id=_anchor AND i.replaced_at IS NULL;
 IF rids IS NULL THEN RETURN NULL; END IF;
 FOR r IN SELECT * FROM public.customer_installments WHERE anchor_id=_anchor AND replaced_at IS NULL ORDER BY due_date,seq LOOP
  got:=0; targets:='[]'; cur:=r.currency;
  IF r.way='hotel' THEN
   FOR target IN SELECT value FROM jsonb_array_elements(r.collection_targets) LOOP
    rid:=(target->>'reservation_id')::uuid; cap:=(target->>'amount')::numeric; b:=r.collection_baseline->rid::text;
    hp:=ops_private.collection_hotel_paid(rid,cur); frontier:=greatest(coalesce((usedh->>rid::text)::numeric,0),coalesce((b->>'hotel')::numeric,0));
    take:=least(cap,greatest(hp-frontier,0)); usedh:=usedh||jsonb_build_object(rid::text,frontier+take); got:=got+take;
    targets:=targets||jsonb_build_array(target||jsonb_build_object('paid',take,'left',cap-take,'supplier_name',(SELECT name FROM public.parties WHERE id=(target->>'supplier_id')::uuid)));
   END LOOP;
  ELSE
   FOREACH rid IN ARRAY r.reservation_ids LOOP
    b:=r.collection_baseline->rid::text; hp:=ops_private.collection_hotel_paid(rid,cur); op:=greatest(fin_private.cust_paid(rid,cur)-hp,0);
    frontier:=greatest(coalesce((usedo->>rid::text)::numeric,0),coalesce((b->>'other')::numeric,0)); take:=least(r.amount-got,greatest(op-frontier,0));
    usedo:=usedo||jsonb_build_object(rid::text,frontier+take); got:=got+take; EXIT WHEN got>=r.amount;
   END LOOP;
  END IF;
  got:=least(got,r.amount); left_:=r.amount-got; total:=total+r.amount; paid:=paid+got;
  IF left_>0.005 AND nxt IS NULL THEN nxt:=jsonb_build_object('date',r.due_date,'way',r.way,'left',left_); END IF;
  IF left_>0.005 AND r.due_date<ops_private.hb_today() THEN late_n:=late_n+1; late_a:=late_a+left_; END IF;
  outj:=outj||jsonb_build_array(jsonb_build_object('id',r.id,'seq',r.seq,'date',r.due_date,'amount',r.amount,'currency',cur,'way',r.way,'note',r.note,'paid',got,'left',left_,'targets',targets,'status',CASE WHEN left_<=0.005 THEN 'paid' WHEN r.due_date<ops_private.hb_today() THEN 'late' WHEN got>0 THEN 'partial' ELSE 'due' END));
 END LOOP;
 RETURN jsonb_build_object('anchor',_anchor,'currency',cur,'reservations',to_jsonb(rids),'total',total,'paid',paid,'left',total-paid,'owed',ops_private.inst_outstanding(rids),'items',outj,'next',nxt,'late_count',late_n,'late_amount',late_a,'collection_explicit',true);
END $$;
REVOKE ALL ON FUNCTION ops_private.collection_state(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION ops_private.collection_schedule(_rids uuid[],_pay jsonb,_creating boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a uuid; rid uuid; sup uuid; cur text; n int; items jsonb:=coalesce(_pay->'collection_items','[]'); item jsonb; t jsonb; targets jsonb; normal jsonb:='[]'; baselines jsonb:='{}'; remaining jsonb:='{}'; hotel jsonb:='{}'; arrival jsonb:='{}'; extras jsonb:='{}'; extra_ways jsonb:='{}'; nowparts jsonb:=coalesce(_pay->'collection_now','[]'); nowpaid jsonb:='{}'; due_ numeric; hp numeric; op numeric; amount numeric; part numeric; take numeric; total numeric:=0; owed numeric:=0; debt numeric; ex numeric:=0; room numeric; d date; w text; idx int; seq_ int; expected uuid; pl public.reservation_payment_plans; before_ jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الدفع' USING ERRCODE='42501'; END IF;
 IF coalesce(cardinality(_rids),0)=0 OR cardinality(_rids)>100 THEN RAISE EXCEPTION 'خدمات الحجز غير صحيحة'; END IF;
 a:=ops_private.inst_anchor(_rids[1]);
 IF a IS NULL OR EXISTS(SELECT 1 FROM unnest(_rids) x WHERE NOT EXISTS(SELECT 1 FROM public.reservations r JOIN public.hotel_bookings h ON h.reservation_id=r.id WHERE r.id=x AND coalesce(r.group_id,r.id)=a AND h.stage<>'cancelled' AND r.status<>'cancelled')) THEN RAISE EXCEPTION 'الخدمة ليست ضمن الحجز أو ملغاة' USING ERRCODE='23514'; END IF;
 IF NOT _creating THEN
  SELECT array_agg(r.id ORDER BY r.id) INTO _rids FROM public.reservations r JOIN public.hotel_bookings h ON h.reservation_id=r.id WHERE coalesce(r.group_id,r.id)=a AND h.stage<>'cancelled' AND r.status<>'cancelled';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('inst:'||a::text));
 SELECT min(m.currency),count(DISTINCT m.currency) INTO cur,n FROM unnest(_rids) x CROSS JOIN LATERAL ops_private.hb_money(x) m;
 IF n<>1 THEN RAISE EXCEPTION 'توزيع الدفعات بعملة واحدة فقط' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(items)<>'array' OR jsonb_array_length(items)>24 THEN RAISE EXCEPTION 'جدول الدفعات غير صحيح'; END IF;
 IF _creating THEN
  FOR t IN SELECT value FROM jsonb_array_elements(nowparts) LOOP
   idx:=(t->>'line_index')::int+1; rid:=_rids[idx]; IF rid IS NULL THEN RAISE EXCEPTION 'خدمة الدفع عند المورد غير موجودة'; END IF;
   expected:=nullif(t->>'supplier_id','')::uuid; sup:=ops_private.collection_supplier(rid);
   IF sup IS NULL OR (expected IS NOT NULL AND expected<>sup) THEN RAISE EXCEPTION 'المورد اتغير — راجع توزيع الدفعة'; END IF;
   nowpaid:=nowpaid||jsonb_build_object(rid::text,coalesce((nowpaid->>rid::text)::numeric,0)+(t->>'amount')::numeric);
  END LOOP;
 END IF;
 FOREACH rid IN ARRAY _rids LOOP
  PERFORM 1 FROM public.hotel_bookings WHERE reservation_id=rid FOR UPDATE;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id=rid FOR UPDATE;
  hp:=ops_private.collection_hotel_paid(rid,cur); op:=greatest(fin_private.cust_paid(rid,cur)-hp,0); due_:=greatest(fin_private.cust_due(rid,cur)-fin_private.cust_paid(rid,cur)-least(coalesce((nowpaid->>rid::text)::numeric,0),fin_private.cust_due(rid,cur)),0);
  baselines:=baselines||jsonb_build_object(rid::text,jsonb_build_object('hotel',hp+coalesce((nowpaid->>rid::text)::numeric,0),'other',op));
  remaining:=remaining||jsonb_build_object(rid::text,due_); owed:=owed+due_;
 END LOOP;
 before_:=ops_private.inst_state(a);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'date' LOOP
  amount:=round((item->>'amount')::numeric,2); w:=coalesce(item->>'way',''); d:=nullif(item->>'date','')::date;
  IF amount IS NULL OR amount<0 OR w NOT IN ('','transfer','cash','arrival','hotel') THEN RAISE EXCEPTION 'مبلغ الدفعة أو الطريقة غير صحيح'; END IF;
  CONTINUE WHEN amount=0;
  IF d IS NULL OR d<ops_private.hb_today() THEN RAISE EXCEPTION 'حدد تاريخ الدفع اليوم أو بعده'; END IF;
  IF w='hotel' THEN
   targets:='[]'; part:=0;
   IF jsonb_typeof(item->'targets') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'targets')=0 THEN RAISE EXCEPTION 'اختار عند أنهي مورد وحدد مبلغ كل خدمة'; END IF;
   FOR t IN SELECT value FROM jsonb_array_elements(item->'targets') LOOP
    IF _creating THEN idx:=(t->>'line_index')::int+1; rid:=_rids[idx]; ELSE rid:=(t->>'reservation_id')::uuid; END IF;
    IF rid IS NULL OR NOT rid=ANY(_rids) OR EXISTS(SELECT 1 FROM jsonb_array_elements(targets) x WHERE x->>'reservation_id'=rid::text) THEN RAISE EXCEPTION 'توزيع الخدمة غير صحيح'; END IF;
    sup:=ops_private.collection_supplier(rid); expected:=nullif(t->>'supplier_id','')::uuid;
    IF sup IS NULL OR (expected IS NOT NULL AND sup<>expected) THEN RAISE EXCEPTION 'المورد ليس مورد هذه الخدمة'; END IF;
    take:=round((t->>'amount')::numeric,2); IF take IS NULL OR take<=0 THEN RAISE EXCEPTION 'اكتب مبلغ كل خدمة'; END IF;
    part:=part+take;
    targets:=targets||jsonb_build_array(jsonb_build_object('reservation_id',rid,'supplier_id',sup,'amount',take));
   END LOOP;
   IF part<>amount THEN RAISE EXCEPTION 'مجموع مبالغ الخدمات لازم يساوي الدفعة'; END IF;
   normal:=normal||jsonb_build_array(jsonb_build_object('date',d,'way',w,'amount',amount,'targets',targets));
  ELSE normal:=normal||jsonb_build_array(jsonb_build_object('date',d,'way',w,'amount',amount,'targets','[]'::jsonb)); END IF;
  total:=total+amount;
 END LOOP;
 -- Reserve the chosen suppliers first; general payments never take their reserved amount.
 FOR item IN SELECT value FROM jsonb_array_elements(normal) WHERE value->>'way'='hotel' LOOP
  FOR t IN SELECT value FROM jsonb_array_elements(item->'targets') LOOP
   rid:=(t->>'reservation_id')::uuid; amount:=(t->>'amount')::numeric; room:=coalesce((remaining->>rid::text)::numeric,0); take:=least(room,amount);
   hotel:=hotel||jsonb_build_object(rid::text,coalesce((hotel->>rid::text)::numeric,0)+take); remaining:=remaining||jsonb_build_object(rid::text,room-take);
   IF amount>take THEN extras:=extras||jsonb_build_object(rid::text,coalesce((extras->>rid::text)::numeric,0)+amount-take); extra_ways:=extra_ways||jsonb_build_object(rid::text,'hotel'); END IF;
  END LOOP;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(normal) WHERE value->>'way'<>'hotel' LOOP
  amount:=(item->>'amount')::numeric; w:=item->>'way';
  FOREACH rid IN ARRAY _rids LOOP
   room:=coalesce((remaining->>rid::text)::numeric,0); take:=least(room,amount); remaining:=remaining||jsonb_build_object(rid::text,room-take); amount:=amount-take;
   IF w='arrival' THEN arrival:=arrival||jsonb_build_object(rid::text,coalesce((arrival->>rid::text)::numeric,0)+take); END IF;
   EXIT WHEN amount<=0;
  END LOOP;
  IF amount>0 THEN rid:=_rids[cardinality(_rids)]; extras:=extras||jsonb_build_object(rid::text,coalesce((extras->>rid::text)::numeric,0)+amount); extra_ways:=extra_ways||jsonb_build_object(rid::text,w); END IF;
 END LOOP;
 debt:=coalesce((SELECT sum((value #>> '{}')::numeric) FROM jsonb_each(remaining)),0);
 -- Existing recorded collections are not moved or erased.
 FOREACH rid IN ARRAY _rids LOOP
  hp:=ops_private.sup_collect_recorded(rid); part:=coalesce((hotel->>rid::text)::numeric,0)+least(coalesce((nowpaid->>rid::text)::numeric,0),fin_private.cust_due(rid,cur));
  sup:=ops_private.collection_supplier(rid);
  INSERT INTO public.reservation_payment_plans(reservation_id,currency,total,prepay_pct,prepay_min,arrival_amount,hotel_amount,collection_explicit,collection_supplier_id) VALUES(rid,cur,fin_private.cust_due(rid,cur),0,0,0,0,true,sup) ON CONFLICT(reservation_id) DO UPDATE SET collection_explicit=true,collection_supplier_id=EXCLUDED.collection_supplier_id;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id=rid;
  IF pl.hotel_document_id IS NOT NULL AND part>0.005 THEN RAISE EXCEPTION 'تحصيل الخدمة اتسجل بالفعل — لا تنقله أو تعيد التخطيط عليه'; END IF;
  IF coalesce((arrival->>rid::text)::numeric,0)>0 THEN PERFORM set_config('vx.arrival_box',coalesce(nullif(_pay->>'extra_box',''),pl.arrival_account_id::text,''),true); END IF;
  PERFORM ops_private.pay_plan_set(rid,coalesce((arrival->>rid::text)::numeric,0),least(fin_private.cust_due(rid,cur),hp+part));
  PERFORM ops_private.plan_extra_put(rid,coalesce((extras->>rid::text)::numeric,0),extra_ways->>rid::text);
  PERFORM ops_private.plan_debt_put(rid,CASE WHEN rid=_rids[cardinality(_rids)] THEN debt ELSE 0 END);
 END LOOP;
 UPDATE public.customer_installments SET replaced_at=now(),replaced_by=auth.uid() WHERE anchor_id=a AND replaced_at IS NULL;
 seq_:=coalesce((SELECT max(seq) FROM public.customer_installments WHERE anchor_id=a),0);
 -- Only the part of each row belonging to the booking enters the schedule; extra stays on the plan.
 remaining:='{}'; FOREACH rid IN ARRAY _rids LOOP remaining:=remaining||jsonb_build_object(rid::text,coalesce((hotel->>rid::text)::numeric,0)); END LOOP;
 room:=greatest(owed-debt-coalesce((SELECT sum((value #>> '{}')::numeric) FROM jsonb_each(hotel)),0),0);
 FOR item IN SELECT value FROM jsonb_array_elements(normal) LOOP
  targets:='[]'; amount:=0; w:=item->>'way';
  IF w='hotel' THEN FOR t IN SELECT value FROM jsonb_array_elements(item->'targets') LOOP
   rid:=(t->>'reservation_id')::uuid; take:=least((t->>'amount')::numeric,coalesce((remaining->>rid::text)::numeric,0)); remaining:=remaining||jsonb_build_object(rid::text,coalesce((remaining->>rid::text)::numeric,0)-take);
   IF take>0 THEN targets:=targets||jsonb_build_array(t||jsonb_build_object('amount',take)); amount:=amount+take; END IF;
  END LOOP;
  ELSE amount:=least(room,(item->>'amount')::numeric); room:=room-amount; END IF;
  CONTINUE WHEN amount<=0; seq_:=seq_+1;
  INSERT INTO public.customer_installments(anchor_id,reservation_ids,seq,due_date,amount,currency,way,note,collection_targets,collection_baseline) VALUES(a,_rids,seq_,(item->>'date')::date,amount,cur,w,coalesce(_pay->>'note',''),targets,baselines);
 END LOOP;
 PERFORM ops_private.inst_sync(a);
 IF NOT EXISTS(SELECT 1 FROM public.customer_installments WHERE anchor_id=a AND replaced_at IS NULL) THEN UPDATE public.reservations SET customer_due_date=NULL,customer_pay_way='' WHERE id=ANY(_rids); END IF;
 PERFORM ops_private.res_event(rid,'installments_set',NULL,NULL,coalesce(_pay->>'note',''),jsonb_build_object('collection_explicit',true,'before',before_,'items',normal)) FROM unnest(_rids) rid;
 RETURN ops_private.inst_state(a);
END $$;
REVOKE ALL ON FUNCTION ops_private.collection_schedule(uuid[],jsonb,boolean) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.booking_collection_schedule_set(_reservation uuid,_items jsonb,_note text DEFAULT '',_box uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ids uuid[];
BEGIN
 IF auth.uid() IS NULL OR NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الدفع' USING ERRCODE='42501'; END IF;
 IF ops_private.inst_anchor(_reservation) IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود'; END IF;
 SELECT array_agg(r.id ORDER BY r.id) INTO ids FROM public.reservations r JOIN public.hotel_bookings h ON h.reservation_id=r.id WHERE coalesce(r.group_id,r.id)=ops_private.inst_anchor(_reservation) AND h.stage<>'cancelled' AND r.status<>'cancelled';
 RETURN ops_private.collection_schedule(ids,jsonb_build_object('collection_items',_items,'note',_note,'extra_box',_box),false);
END $$;
REVOKE ALL ON FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.booking_collection_options(_reservation uuid DEFAULT NULL,_lines jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE outj jsonb:='[]'; r record; l jsonb; sup uuid; hotel uuid; name_ text; title_ text; key_ text; n int:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT (ops_private.hb_can_view() OR (_reservation IS NOT NULL AND ops_private.res_visible(_reservation))) THEN RAISE EXCEPTION 'ليس لديك صلاحية قراءة خدمات الحجز' USING ERRCODE='42501'; END IF;
 IF _reservation IS NOT NULL THEN
 FOR r IN SELECT b.*,h.stage FROM public.reservations b JOIN public.hotel_bookings h ON h.reservation_id=b.id WHERE coalesce(b.group_id,b.id)=ops_private.inst_anchor(_reservation) AND h.stage<>'cancelled' AND b.status<>'cancelled' ORDER BY b.ref LOOP
  sup:=ops_private.collection_supplier(r.id); CONTINUE WHEN sup IS NULL;
  outj:=outj||jsonb_build_array(jsonb_build_object('key',r.id,'supplier_id',sup,'supplier_key',sup,'supplier_name',(SELECT name FROM public.parties WHERE id=sup),'title',r.ref,'period','','currency',(SELECT m.currency FROM ops_private.hb_money(r.id) m),'total',(SELECT greatest(m.due-m.paid,0) FROM ops_private.hb_money(r.id) m),'planned',greatest(coalesce((SELECT hotel_amount FROM public.reservation_payment_plans WHERE reservation_id=r.id),0)-ops_private.sup_collect_recorded(r.id),0)));
 END LOOP;
 ELSE
 IF jsonb_typeof(_lines)<>'array' OR jsonb_array_length(_lines)>100 THEN RAISE EXCEPTION 'قائمة الخدمات غير صحيحة'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(_lines) LOOP
  sup:=nullif(l->>'supplier_id','')::uuid; hotel:=nullif(l->>'hotel_id','')::uuid;
  IF l->>'type'='hotel' AND hotel IS NOT NULL THEN sup:=ops_private.hb_supplier(hotel,l->>'meal',l->>'currency',nullif(l->>'check_in','')::date); END IF;
  IF l->>'type'='external_hotel' AND l->>'channel'='direct' AND hotel IS NOT NULL THEN SELECT supplier_party_id INTO sup FROM public.accommodations WHERE id=hotel; END IF;
  title_:=coalesce(nullif(l->>'title',''),(SELECT name FROM public.accommodations WHERE id=hotel),'الخدمة');
  name_:=coalesce((SELECT name FROM public.parties WHERE id=sup),CASE WHEN l->>'type' IN ('hotel','external_hotel') THEN title_ ELSE nullif(l->>'new_company','') END);
  CONTINUE WHEN name_ IS NULL;
  key_:=coalesce(sup::text,'hotel:'||coalesce(hotel::text,l->>'key'));
  outj:=outj||jsonb_build_array(jsonb_build_object('key',l->>'key','supplier_id',coalesce(sup::text,''),'supplier_key',key_,'supplier_name',name_,'title',title_,'period',concat_ws(' — ',nullif(l->>'check_in',''),nullif(l->>'check_out',''),nullif(l->>'date','')),'currency',l->>'currency','total',coalesce((l->>'total')::numeric,0),'planned',0));
 END LOOP; END IF;
 RETURN outj;
END $$;
REVOKE ALL ON FUNCTION public.booking_collection_options(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_collection_options(uuid,jsonb) TO authenticated;
DO $patch$ DECLARE f text;
BEGIN
 f:=pg_get_functiondef('ops_private.inst_state(uuid)'::regprocedure);
 IF position('collection_state' in f)=0 THEN f:=replace(f,'BEGIN',E'BEGIN\n IF EXISTS (SELECT 1 FROM public.customer_installments WHERE anchor_id=_anchor AND replaced_at IS NULL AND collection_baseline IS NOT NULL) THEN RETURN ops_private.collection_state(_anchor); END IF;'); EXECUTE f; END IF;
 f:=pg_get_functiondef('ops_private.ub_customer_due(uuid[],jsonb)'::regprocedure);
 IF position('collection_schedule' in f)=0 THEN f:=replace(f,E'  BEGIN\n',E'  BEGIN\n    IF coalesce((_pay->>\'collection_explicit\')::boolean,false) THEN PERFORM ops_private.collection_schedule(_rids,_pay,true); RETURN; END IF;\n'); IF position('collection_schedule' in f)=0 THEN RAISE EXCEPTION 'ub_customer_due definition changed'; END IF; EXECUTE f; END IF;
END $patch$;
CREATE OR REPLACE FUNCTION ops_private.collection_supplier_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.supplier_party_id IS DISTINCT FROM OLD.supplier_party_id AND EXISTS(SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id=NEW.reservation_id AND p.collection_explicit AND (p.hotel_amount>ops_private.sup_collect_recorded(NEW.reservation_id)+0.005 OR p.extra_way='hotel' AND p.extra_planned>0)) THEN RAISE EXCEPTION 'المورد اتغير — راجع وألغ توزيع الدفع عند المورد لهذه الخدمة أولًا' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.collection_supplier_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER collection_supplier_guard BEFORE UPDATE OF supplier_party_id ON public.reservation_stays FOR EACH ROW EXECUTE FUNCTION ops_private.collection_supplier_guard();
CREATE TRIGGER collection_supplier_guard BEFORE UPDATE OF supplier_party_id ON public.reservation_transfers FOR EACH ROW EXECUTE FUNCTION ops_private.collection_supplier_guard();
CREATE TRIGGER collection_supplier_guard BEFORE UPDATE OF supplier_party_id ON public.reservation_extras FOR EACH ROW EXECUTE FUNCTION ops_private.collection_supplier_guard();