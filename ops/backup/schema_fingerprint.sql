-- READ-ONLY. Fingerprint of the schema: one row per function / trigger / policy / table, hashed.
-- Prints object names and hashes only. Function bodies are normalised (comments and whitespace removed),
-- the same way ops/drift/drift_report.py normalises the repo's SQL, so formatting does not count.
--   PGOPTIONS='-c default_transaction_read_only=on' psql "$URL" -X -A -F, -t -f schema_fingerprint.sql
select 'function' as kind,
       n.nspname || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' as name,
       md5(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', '', 'g'))
         || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ' '), '') as h
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'ops_private', 'fin_private', 'md_private', 'access_private', 'strat_private', 'internal')
  and p.prokind in ('f', 'p')
union all
select 'trigger', format('%I.%I', n.nspname, c.relname) || ' ' || t.tgname, md5(pg_get_triggerdef(t.oid))
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal and n.nspname in ('public', 'auth', 'storage', 'ops_private', 'fin_private')
union all
select 'policy', schemaname || '.' || tablename || ' ' || policyname,
       md5(coalesce(cmd, '') || coalesce(roles::text, '') || coalesce(qual, '') || coalesce(with_check, ''))
from pg_policies where schemaname in ('public', 'storage', 'cron')
union all
select 'table', format('%I.%I', n.nspname, c.relname),
       md5(string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text, ',' order by a.attnum))
         || ':rls=' || c.relrowsecurity::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
where c.relkind in ('r', 'p') and n.nspname in ('public', 'ops_private', 'fin_private', 'md_private', 'strat_private')
group by c.oid, n.nspname, c.relname, c.relrowsecurity
union all
select 'constraint', format('%I.%I', cn.nspname, cc.relname) || ' ' || k.conname, md5(pg_get_constraintdef(k.oid))
from pg_constraint k join pg_class cc on cc.oid = k.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
where cn.nspname in ('public', 'ops_private', 'fin_private')
order by 1, 2;
