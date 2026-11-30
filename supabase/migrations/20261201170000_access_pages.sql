-- Pages per role, chosen by the general manager (owner 2026-11-30, phase 1 of «الصلاحيات»).
-- Every side-menu page has a key (`<menu group>:<path>[?tab]`, the same as `pageKey` in FoundationShell.tsx).
-- (the general manager's own menu keeps following his permissions; nobody can change his pages here)
-- A role sees the pages ticked for it; on top of that one employee can be ALLOWED a page from another department or
-- DENIED a page of his role. The general manager role always sees everything and cannot be changed here.
-- Allowing a page also grants the one permission that page reads its data with (`access_pages.grants`), checked by
-- access_can — the owner's explicit authorization to extend access_private.access_can (an extra OR, nothing taken away).
-- Denying a page hides it from the menu and blocks its address; its information may still show on another page the
-- employee can open, and the actions inside pages stay guarded by their own permissions (owner's choice: pages only).
-- Each role starts with exactly the pages it sees today (a page shows when the role has one of its menu permissions).

CREATE TABLE public.access_pages (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 3 AND 120),
  grants text[] NOT NULL DEFAULT '{}',
  show_perms text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.access_role_pages (
  role_code text NOT NULL REFERENCES public.access_roles(code) ON DELETE CASCADE,
  page_key text NOT NULL REFERENCES public.access_pages(key) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_code, page_key)
);
CREATE TABLE public.access_user_pages (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  page_key text NOT NULL REFERENCES public.access_pages(key) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('allow', 'deny')),
  set_by uuid,
  set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, page_key)
);
CREATE INDEX access_user_pages_allow ON public.access_user_pages (user_id) WHERE mode = 'allow';
ALTER TABLE public.access_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_role_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_user_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_pages, public.access_role_pages, public.access_user_pages FROM PUBLIC, anon, authenticated;

INSERT INTO public.access_pages(key, grants, show_perms) VALUES
  ('home:/workspace', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('home:/kpis', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('gm:/gm-desk?gm=', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/gm-desk?gm=requests', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/gm-desk?gm=finance', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/gm-desk?gm=bookings', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/gm-desk?gm=cancels', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/gm-desk?gm=hr', ARRAY['transfer_requests.approve']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/executive', ARRAY['strategy.view']::text[], ARRAY['strategy.view']::text[]),
  ('gm:/strategy-plan', ARRAY['strategy.view']::text[], ARRAY['strategy.view']::text[]),
  ('gm:/customers-analysis', ARRAY['strategy.customers']::text[], ARRAY['strategy.customers']::text[]),
  ('gm:/staff-performance', ARRAY['strategy.staff']::text[], ARRAY['strategy.staff']::text[]),
  ('gm:/booking-completion', ARRAY['strategy.completion']::text[], ARRAY['strategy.completion']::text[]),
  ('gm:/alerts-decisions', ARRAY['strategy.alerts']::text[], ARRAY['strategy.alerts']::text[]),
  ('gm:/sell-pricing', ARRAY['sell_prices.manage']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('gm:/margins', ARRAY['sell_prices.manage']::text[], ARRAY['transfer_requests.approve']::text[]),
  ('sales:/new-booking', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('sales:/booking-stages?offers', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('sales:/crm', ARRAY['crm.use']::text[], ARRAY['crm.use','crm.manage']::text[]),
  ('sales:/my-commissions', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('bookings:/booking-stages', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('bookings:/request-replies', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('bookings:/booking-stages?stage=price', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('bookings:/travel-vouchers', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('bookings:/email-outbox', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('arrivals:/manifest', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('arrivals:/in-progress', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('arrivals:/completed', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('arrivals:/in-house', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('arrivals:/no-show', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage']::text[]),
  ('finance:/finance-desk', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('finance:/email-outbox', ARRAY['finance.view']::text[], ARRAY['finance.view','receipts.create']::text[]),
  ('finance:/collections', ARRAY['finance.view']::text[], ARRAY['receipts.create','finance.view']::text[]),
  ('finance:/transfer-checks', ARRAY['transfers.verify']::text[], ARRAY['transfers.verify']::text[]),
  ('finance:/cheques', ARRAY['finance.view']::text[], ARRAY['transfers.verify','receipts.create','finance.view','hotel_bookings.manage']::text[]),
  ('finance:/receivables', ARRAY['finance.view']::text[], ARRAY['receipts.create','finance.view']::text[]),
  ('finance:/customer-accounts', ARRAY['finance.view']::text[], ARRAY['receipts.create','finance.view']::text[]),
  ('finance:/cash-receipts', ARRAY['finance.view']::text[], ARRAY['receipts.create','finance.view']::text[]),
  ('finance:/other-income', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('finance:/payables', ARRAY['finance.view']::text[], ARRAY['finance.view','transfer_requests.execute','transfer_requests.approve']::text[]),
  ('finance:/cash-payments', ARRAY['finance.view']::text[], ARRAY['receipts.create','finance.view']::text[]),
  ('finance:/wht-form41', ARRAY['supplier_payments.create']::text[], ARRAY['supplier_payments.create']::text[]),
  ('finance:/cancellations', ARRAY['finance.view']::text[], ARRAY['receipts.create','transfer_requests.approve','finance.view']::text[]),
  ('finance:/transfers', ARRAY['transfer_requests.execute']::text[], ARRAY['transfer_requests.execute','transfer_requests.approve']::text[]),
  ('finance:/supplier-bills', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('finance:/company-expenses', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('finance:/payroll', ARRAY['payroll.manage']::text[], ARRAY['payroll.manage']::text[]),
  ('finance:/sell-pricing', ARRAY['sell_prices.manage']::text[], ARRAY['sell_prices.manage']::text[]),
  ('finance:/margins', ARRAY['sell_prices.manage']::text[], ARRAY['sell_prices.manage']::text[]),
  ('partners:/suppliers', ARRAY['suppliers.view']::text[], ARRAY['suppliers.view','hotel_bookings.manage','finance.view','hotels.manage']::text[]),
  ('partners:/add-supplier', ARRAY['hotels.manage']::text[], ARRAY['hotels.manage','suppliers.create']::text[]),
  ('partners:/customers', ARRAY['customers.view']::text[], ARRAY['customers.view','hotel_bookings.manage','receipts.create','finance.view']::text[]),
  ('contracting:/add-supplier', ARRAY['hotels.manage']::text[], ARRAY['hotels.manage','suppliers.create']::text[]),
  ('contracting:/service-suppliers', ARRAY['suppliers.view']::text[], ARRAY['suppliers.view','hotel_bookings.manage']::text[]),
  ('contracting:/service-offers', ARRAY['hotel_bookings.manage']::text[], ARRAY['hotel_bookings.manage','rates.manage','sell_prices.manage']::text[]),
  ('contracting:/add-service', ARRAY['rates.manage']::text[], ARRAY['rates.manage','sell_prices.manage','suppliers.create','suppliers.edit','hotels.manage']::text[]),
  ('contracting:/accommodations', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('contracting:/rates', ARRAY['rates.view']::text[], ARRAY['rates.view','supplier_costs.view']::text[]),
  ('treasury:/cash-balances', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('treasury:/vouchers', ARRAY['finance.view']::text[], ARRAY['finance.view','payment_requests.create']::text[]),
  ('treasury:/cash-accounts', ARRAY['cash_accounts.view']::text[], ARRAY['cash_accounts.view']::text[]),
  ('treasury:/bank-reconciliation', ARRAY['bank.reconcile']::text[], ARRAY['bank.reconcile']::text[]),
  ('treasury:/exchange-rates', ARRAY['finance.view']::text[], ARRAY['finance.view','fx.manage']::text[]),
  ('treasury:/cash-forecast', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('requests:/transfer-requests', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('hr:/hr', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('web:/website?web=hotels', ARRAY['website.manage']::text[], ARRAY['website.manage','sell_prices.manage']::text[]),
  ('web:/website?web=pilgrimage', ARRAY['website.manage']::text[], ARRAY['website.manage','sell_prices.manage']::text[]),
  ('web:/website?web=daytrip', ARRAY['website.manage']::text[], ARRAY['website.manage','sell_prices.manage']::text[]),
  ('web:/website?web=transport', ARRAY['website.manage']::text[], ARRAY['website.manage','sell_prices.manage']::text[]),
  ('web:/website?web=other', ARRAY['website.manage']::text[], ARRAY['website.manage','sell_prices.manage']::text[]),
  ('web:/web-requests', ARRAY['web_requests.manage']::text[], ARRAY['web_requests.manage']::text[]),
  ('books:/journal', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/account-ledger', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/chart-of-accounts', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/income-statement', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/balance-sheet', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/trial-balance', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/booking-profit', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/budgets', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/balances', ARRAY['statements.view']::text[], ARRAY['statements.view','finance.view']::text[]),
  ('books:/fixed-assets', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('books:/year-close', ARRAY['finance.view']::text[], ARRAY['finance.view']::text[]),
  ('admin:/reference-data', ARRAY['workspace.view']::text[], ARRAY['workspace.view']::text[]),
  ('admin:/company', ARRAY['settings.view']::text[], ARRAY['settings.edit','settings.view']::text[]),
  ('admin:/voucher-settings', ARRAY['settings.view']::text[], ARRAY['settings.edit','settings.view']::text[]),
  ('admin:/accounts', ARRAY['users.view']::text[], ARRAY['users.view']::text[]),
  ('admin:/audit', ARRAY['audit.view']::text[], ARRAY['audit.view']::text[]);

-- every role starts with what it sees today
INSERT INTO public.access_role_pages(role_code, page_key)
SELECT DISTINCT g.role_code, pg.key
  FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms);

-- the page that manages all this: the general manager only
INSERT INTO public.access_permissions(role_code, permission) VALUES ('general_manager', 'access.manage') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION access_private.page_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                  WHERE a.user_id = auth.uid() AND p.is_active AND a.role_code = 'general_manager') $$;

-- access_can: a page allowed to this employee grants the permission it reads with (extension only)
DO $mig$
BEGIN
  IF (SELECT prosrc FROM pg_proc WHERE oid = 'access_private.access_can(text)'::regprocedure) <>
     ' SELECT EXISTS(SELECT 1 FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code=a.role_code JOIN public.profiles p ON p.id=a.user_id WHERE a.user_id=auth.uid() AND p.is_active AND g.permission=_permission) ' THEN
    RAISE EXCEPTION 'access_can changed — check the page grants by hand';
  END IF;
END $mig$;
CREATE OR REPLACE FUNCTION access_private.access_can(_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT EXISTS(SELECT 1 FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code=a.role_code JOIN public.profiles p ON p.id=a.user_id WHERE a.user_id=auth.uid() AND p.is_active AND g.permission=_permission) OR EXISTS(SELECT 1 FROM public.access_user_pages u JOIN public.access_pages pg ON pg.key=u.page_key JOIN public.profiles p ON p.id=u.user_id WHERE u.user_id=auth.uid() AND p.is_active AND u.mode='allow' AND _permission=ANY(pg.grants)) $$;

-- what the signed-in employee sees: all (general manager), the catalogue, his visible pages, the permissions allowed pages add
CREATE OR REPLACE FUNCTION public.access_my_pages() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH me AS (SELECT p.id, p.is_active FROM public.profiles p WHERE p.id = auth.uid()),
       rl AS (SELECT a.role_code FROM public.access_assignments a JOIN me ON me.id = a.user_id),
       ov AS (SELECT u.page_key, u.mode FROM public.access_user_pages u JOIN me ON me.id = u.user_id),
       vis AS (SELECT rp.page_key FROM public.access_role_pages rp WHERE rp.role_code IN (SELECT role_code FROM rl)
               UNION SELECT page_key FROM ov WHERE mode = 'allow'
               EXCEPT SELECT page_key FROM ov WHERE mode = 'deny')
  SELECT jsonb_build_object(
    'all', coalesce((SELECT is_active FROM me), false) AND EXISTS (SELECT 1 FROM rl WHERE role_code = 'general_manager'),
    'known', coalesce((SELECT jsonb_agg(key ORDER BY key) FROM public.access_pages), '[]'::jsonb),
    'visible', CASE WHEN coalesce((SELECT is_active FROM me), false)
                    THEN coalesce((SELECT jsonb_agg(page_key ORDER BY page_key) FROM vis), '[]'::jsonb) ELSE '[]'::jsonb END,
    'extra', CASE WHEN coalesce((SELECT is_active FROM me), false)
                  THEN coalesce((SELECT jsonb_agg(DISTINCT gr) FROM ov JOIN public.access_pages pg ON pg.key = ov.page_key
                                   CROSS JOIN LATERAL unnest(pg.grants) gr WHERE ov.mode = 'allow'), '[]'::jsonb)
                  ELSE '[]'::jsonb END) $$;

-- the general manager's screen: pages, roles with their pages and people, employees with their exceptions, recent changes
CREATE OR REPLACE FUNCTION public.access_pages_admin() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT access_private.page_admin() THEN RAISE EXCEPTION 'الصلاحيات دي للمدير العام بس' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'pages', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', pg.key, 'grants', pg.grants) ORDER BY pg.key), '[]'::jsonb)
                FROM public.access_pages pg),
    'roles', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'code', r.code, 'label', r.label_ar,
                'perms', (SELECT coalesce(jsonb_agg(g.permission ORDER BY g.permission), '[]'::jsonb)
                            FROM public.access_permissions g WHERE g.role_code = r.code),
                'pages', (SELECT coalesce(jsonb_agg(rp.page_key ORDER BY rp.page_key), '[]'::jsonb)
                            FROM public.access_role_pages rp WHERE rp.role_code = r.code),
                'users', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY p.full_name), '[]'::jsonb)
                            FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                           WHERE a.role_code = r.code AND p.is_active)) ORDER BY r.code), '[]'::jsonb)
                FROM public.access_roles r),
    'users', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', p.id, 'name', p.full_name, 'job', p.job_title,
                'roles', (SELECT coalesce(jsonb_agg(a.role_code ORDER BY a.role_code), '[]'::jsonb)
                            FROM public.access_assignments a WHERE a.user_id = p.id),
                'allow', (SELECT coalesce(jsonb_agg(u.page_key), '[]'::jsonb) FROM public.access_user_pages u
                           WHERE u.user_id = p.id AND u.mode = 'allow'),
                'deny', (SELECT coalesce(jsonb_agg(u.page_key), '[]'::jsonb) FROM public.access_user_pages u
                          WHERE u.user_id = p.id AND u.mode = 'deny')) ORDER BY p.full_name), '[]'::jsonb)
                FROM public.profiles p WHERE p.is_active),
    'log', (SELECT coalesce(jsonb_agg(q.item ORDER BY q.at DESC), '[]'::jsonb)
              FROM (SELECT l.created_at AS at, jsonb_build_object('at', l.created_at, 'by', pr.full_name, 'action', l.action,
                                                                  'details', l.details) AS item
                      FROM public.audit_log l LEFT JOIN public.profiles pr ON pr.id = l.actor_id
                     WHERE l.action IN ('access_role_pages', 'access_user_page')
                     ORDER BY l.created_at DESC LIMIT 60) q));
END $$;

-- a role's pages, replaced as a whole
CREATE OR REPLACE FUNCTION public.access_role_pages_set(_role text, _pages text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE want text[] := array_remove(coalesce(_pages, '{}'), NULL); added text[]; removed text[]; n int; bad text;
BEGIN
  IF NOT access_private.page_admin() THEN RAISE EXCEPTION 'الصلاحيات دي للمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF _role = 'general_manager' THEN
    RAISE EXCEPTION 'دور المدير العام بيشوف كل الصفحات ومينفعش يتعدّل' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.access_roles WHERE code = _role) THEN
    RAISE EXCEPTION 'الدور غير موجود' USING ERRCODE = '23503';
  END IF;
  SELECT w INTO bad FROM unnest(want) w WHERE NOT EXISTS (SELECT 1 FROM public.access_pages WHERE key = w) LIMIT 1;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'صفحة غير معروفة: %', bad USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('access_role_pages:' || _role));
  SELECT coalesce(array_agg(w ORDER BY w), '{}') INTO added
    FROM (SELECT DISTINCT w FROM unnest(want) w
           WHERE NOT EXISTS (SELECT 1 FROM public.access_role_pages rp WHERE rp.role_code = _role AND rp.page_key = w)) q;
  SELECT coalesce(array_agg(rp.page_key ORDER BY rp.page_key), '{}') INTO removed
    FROM public.access_role_pages rp WHERE rp.role_code = _role AND NOT (rp.page_key = ANY (want));
  DELETE FROM public.access_role_pages WHERE role_code = _role AND page_key = ANY (removed);
  INSERT INTO public.access_role_pages(role_code, page_key) SELECT _role, w FROM unnest(added) w;
  SELECT count(*) INTO n FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   WHERE a.role_code = _role AND p.is_active;
  IF cardinality(added) + cardinality(removed) > 0 THEN
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'access_role_pages', 'access_roles', NULL,
            jsonb_build_object('role', _role, 'role_label', (SELECT label_ar FROM public.access_roles WHERE code = _role),
                               'added', added, 'removed', removed, 'users', n));
  END IF;
  RETURN jsonb_build_object('added', added, 'removed', removed, 'users', n);
END $$;

-- one employee's exception on one page: allow | deny | NULL (back to his role)
CREATE OR REPLACE FUNCTION public.access_user_page_set(_user uuid, _page text, _mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE old text; nm text;
BEGIN
  IF NOT access_private.page_admin() THEN RAISE EXCEPTION 'الصلاحيات دي للمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF _mode IS NOT NULL AND _mode NOT IN ('allow', 'deny') THEN RAISE EXCEPTION 'اختيار غير صالح' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.access_pages WHERE key = _page) THEN
    RAISE EXCEPTION 'صفحة غير معروفة: %', _page USING ERRCODE = '22023';
  END IF;
  SELECT full_name INTO nm FROM public.profiles WHERE id = _user;
  IF NOT FOUND THEN RAISE EXCEPTION 'الموظف غير موجود' USING ERRCODE = '23503'; END IF;
  IF EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = _user AND role_code = 'general_manager') THEN
    RAISE EXCEPTION 'المدير العام بيشوف كل الصفحات' USING ERRCODE = '23514';
  END IF;
  SELECT mode INTO old FROM public.access_user_pages WHERE user_id = _user AND page_key = _page FOR UPDATE;
  IF _mode IS NULL THEN
    DELETE FROM public.access_user_pages WHERE user_id = _user AND page_key = _page;
  ELSE
    INSERT INTO public.access_user_pages(user_id, page_key, mode, set_by) VALUES (_user, _page, _mode, auth.uid())
    ON CONFLICT (user_id, page_key) DO UPDATE SET mode = EXCLUDED.mode, set_by = EXCLUDED.set_by, set_at = now();
  END IF;
  IF old IS DISTINCT FROM _mode THEN
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'access_user_page', 'profiles', _user,
            jsonb_build_object('name', nm, 'page', _page, 'from', old, 'to', _mode));
  END IF;
  RETURN jsonb_build_object('page', _page, 'mode', _mode);
END $$;

REVOKE ALL ON FUNCTION access_private.page_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.access_my_pages(), public.access_pages_admin(), public.access_role_pages_set(text, text[]),
  public.access_user_page_set(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.access_my_pages(), public.access_pages_admin(), public.access_role_pages_set(text, text[]),
  public.access_user_page_set(uuid, text, text) TO authenticated;
