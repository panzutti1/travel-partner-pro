-- Owner 2026-11-29: «شركة النيل للفنادق (تجربة)» is a test customer — flag it demo so it leaves the official
-- figures (strategy measurement, executive alerts, dashboards with demo hidden). Data only, audited by md_audit.
UPDATE public.parties SET is_demo = true
 WHERE code = 'TA-0014' AND name = 'شركة النيل للفنادق (تجربة)' AND NOT is_demo;
