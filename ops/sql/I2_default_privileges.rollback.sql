-- Valley X — rollback of I2_default_privileges.sql: back to today's defaults (PUBLIC and anon may execute new functions).
DO $guard$
BEGIN
  IF coalesce(current_setting('vx.env', true), '') NOT IN ('staging', 'production-approved') THEN
    RAISE EXCEPTION 'refused: set vx.env=staging (or vx.env=production-approved after the owner approves this exact file)';
  END IF;
END
$guard$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon;
