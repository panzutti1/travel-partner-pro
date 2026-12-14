-- Rollback-only: run after the text of migration 20261215010000_company_position_parties_parts, as a general manager.
-- Every customer part adds up to its line of the cards (company_position.now).
begin;
select set_config('request.jwt.claims', '{"sub":"e4902204-e23b-4e4e-b899-d18a0564ec87","role":"authenticated"}', true);
do $$
declare p jsonb := public.company_position_parties(); n jsonb := public.company_position(366)->'now';
  s_bk numeric; s_op numeric; s_free numeric; s_pre numeric; bad int;
begin
  select sum((x->>'bk')::numeric), sum((x->>'opening')::numeric), sum((x->>'free')::numeric), sum((x->>'prepaid')::numeric),
         count(*) filter (where (x->>'debt')::numeric <> round((x->>'bk')::numeric + (x->>'opening')::numeric, 2)
                             or (x->>'credit')::numeric <> round((x->>'free')::numeric + (x->>'prepaid')::numeric, 2))
    into s_bk, s_op, s_free, s_pre, bad from jsonb_array_elements(p->'customers') x;
  if bad > 0 then raise exception 'debt / credit differ from their parts on % rows', bad; end if;
  if s_bk <> (n->'assets'->>'customers')::numeric then raise exception 'bk % <> card %', s_bk, n->'assets'->>'customers'; end if;
  if s_op <> (n->'assets'->>'customers_opening')::numeric then raise exception 'opening % <> card %', s_op, n->'assets'->>'customers_opening'; end if;
  if s_free <> (n->'liabilities'->>'customers_credit')::numeric then raise exception 'free % <> card %', s_free, n->'liabilities'->>'customers_credit'; end if;
  if s_pre <> (n->'liabilities'->>'customers_prepaid')::numeric then raise exception 'prepaid % <> card %', s_pre, n->'liabilities'->>'customers_prepaid'; end if;
  raise notice 'company_position_parties parts: OK';
end $$;
rollback;
