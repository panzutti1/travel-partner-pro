-- Insurance against what we owe a supplier on his account (owner 2026-12-02, «روايه ان الغردقه»: «اخصم مبلغ
-- من التأمين من المديونية والباقي يتم سداده»). `supplier_pool_apply` (insurance only) now also takes an item
-- {"account": true, "amount": n} = the opening balance / additions not on a booking (`fin_private.adj_open`),
-- never above them. Nothing is allocated and no ledger entry is made: insurance and these dues both sit on the
-- supplier's account 2100, so using it only moves money from the «تأمين» pool to the «رصيد» pool, which already
-- covers account dues (`adj_open`). Logged in `supplier_insurance_uses` (ref «مديونية على الحساب»), shown on the
-- supplier's statement and «سجل الرصيد والتأمين» like any use.
DO $mig$
DECLARE
  src text; n int; i int;
  pats text[][] := ARRAY[
    ARRAY['ref text; done jsonb := ''[]''; avail numeric; word text;',
          'ref text; done jsonb := ''[]''; avail numeric; word text; acct numeric := 0;'],
    ARRAY['    rid := nullif(it->>''reservation'', '''')::uuid;',
          '    IF coalesce(it->>''account'', '''') = ''true'' THEN
      amt := round(coalesce(nullif(it->>''amount'', '''')::numeric, 0), 2);
      CONTINUE WHEN amt = 0;
      IF amt < 0 THEN RAISE EXCEPTION ''المبلغ مينفعش يبقى بالسالب'' USING ERRCODE = ''23514''; END IF;
      IF _pool <> ''insurance'' THEN
        RAISE EXCEPTION ''رصيدنا عند المورد بيتخصم من المديونية اللي على الحساب لوحده'' USING ERRCODE = ''23514'';
      END IF;
      room := round(fin_private.adj_open(_party, ''supplier'', cur), 2) - acct;
      IF amt > room + 0.004 THEN
        RAISE EXCEPTION ''المبلغ أكبر من المديونية اللي على الحساب (% %)'', greatest(room, 0), cur USING ERRCODE = ''23514'';
      END IF;
      acct := acct + amt;
      total := total + amt;
      done := done || jsonb_build_array(jsonb_build_object(''account'', true, ''ref'', ''مديونية على الحساب'', ''amount'', amt));
      CONTINUE;
    END IF;
    rid := nullif(it->>''reservation'', '''')::uuid;']
  ];
BEGIN
  src := pg_get_functiondef('ops_private.supplier_pool_apply(uuid,uuid,text,text,jsonb,text)'::regprocedure);
  FOR i IN 1 .. array_length(pats, 1) LOOP
    n := (length(src) - length(replace(src, pats[i][1], ''))) / length(pats[i][1]);
    IF n <> 1 THEN RAISE EXCEPTION 'insurance patch %: % matches', i, n; END IF;
    src := replace(src, pats[i][1], pats[i][2]);
  END LOOP;
  EXECUTE src;
END
$mig$;
