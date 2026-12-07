-- READ-ONLY. Fingerprint of the data: row count + content hash per table, for comparing production with a
-- restored copy. Prints table names, counts and hashes only — never row values.
-- Run with TimeZone=UTC on both sides so timestamps print the same text:
--   PGOPTIONS='-c default_transaction_read_only=on -c TimeZone=UTC' psql "$URL" -X -A -F, -t -f fingerprint.sql
select format('%I.%I', s.nspname, c.relname) as tbl,
 (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', c.oid::regclass), false, true, '')))[1]::text as n,
 (xpath('/row/h/text()', query_to_xml(
    format('select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as h from %s t', E'\n', '', c.oid::regclass),
    false, true, '')))[1]::text as h
from pg_class c
join pg_namespace s on s.oid = c.relnamespace
where (c.relkind in ('r', 'p')
       and s.nspname in ('public', 'fin_private', 'ops_private', 'md_private', 'access_private', 'strat_private',
                         'internal', 'supabase_migrations'))
   or (s.nspname, c.relname) in (('auth', 'users'), ('auth', 'identities'), ('storage', 'buckets'),
                                 ('storage', 'objects'), ('cron', 'job'))
order by 1;
