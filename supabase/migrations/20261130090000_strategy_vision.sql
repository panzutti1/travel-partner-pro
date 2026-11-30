-- «الأهداف والتوزيع» redesign (owner 2026-11-30): ONE vision / mission / values for the whole company
-- (owner: «واحدة للشركة كلها»), shown as step 1 of the plan wizard. A single row; read by `strategy.view`,
-- written by `strategy.manage` (GM), every change audited. Plans and their versions are untouched.
CREATE TABLE IF NOT EXISTS public.strat_vision (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  vision text NOT NULL DEFAULT '' CHECK (char_length(vision) <= 400),
  mission text NOT NULL DEFAULT '' CHECK (char_length(mission) <= 600),
  "values" text[] NOT NULL DEFAULT '{}' CHECK (cardinality("values") <= 12),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.strat_vision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_vision FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION strat_private.vision_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('strategy.view') THEN
    RAISE EXCEPTION 'رؤية الشركة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(
    (SELECT jsonb_build_object('vision', v.vision, 'mission', v.mission, 'values', to_jsonb(v."values"),
                               'updated_at', v.updated_at,
                               'updated_by', (SELECT p.full_name FROM public.profiles p WHERE p.id = v.updated_by))
       FROM public.strat_vision v WHERE v.id),
    jsonb_build_object('vision', '', 'mission', '', 'values', '[]'::jsonb, 'updated_at', NULL, 'updated_by', NULL))
    || jsonb_build_object('can_manage', public.access_can('strategy.manage'));
END $$;

CREATE OR REPLACE FUNCTION strat_private.vision_save(_vision text, _mission text, _values text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE old jsonb; vals text[];
BEGIN
  IF NOT public.access_can('strategy.manage') THEN
    RAISE EXCEPTION 'تعديل رؤية الشركة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  _vision := btrim(coalesce(_vision, ''));
  _mission := btrim(coalesce(_mission, ''));
  IF char_length(_vision) > 200 THEN RAISE EXCEPTION 'الرؤية أطول من 200 حرف' USING ERRCODE = '22023'; END IF;
  IF char_length(_mission) > 300 THEN RAISE EXCEPTION 'الرسالة أطول من 300 حرف' USING ERRCODE = '22023'; END IF;
  -- values: trimmed, no blanks, no duplicates, ≤ 40 letters each, ≤ 12
  SELECT coalesce(array_agg(x ORDER BY o), '{}') INTO vals
    FROM (SELECT DISTINCT ON (btrim(v)) btrim(v) AS x, o
            FROM unnest(coalesce(_values, '{}')) WITH ORDINALITY AS u(v, o)
           WHERE btrim(coalesce(v, '')) <> ''
           ORDER BY btrim(v), o) d;
  IF cardinality(vals) > 12 THEN RAISE EXCEPTION 'أقصى 12 قيمة' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(vals) x WHERE char_length(x) > 40) THEN
    RAISE EXCEPTION 'القيمة الواحدة أقصاها 40 حرف' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_build_object('vision', vision, 'mission', mission, 'values', to_jsonb("values"))
    INTO old FROM public.strat_vision WHERE id FOR UPDATE;
  INSERT INTO public.strat_vision (id, vision, mission, "values", updated_at, updated_by)
  VALUES (true, _vision, _mission, vals, now(), auth.uid())
  ON CONFLICT (id) DO UPDATE SET vision = excluded.vision, mission = excluded.mission, "values" = excluded."values",
                                 updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_vision', 'strat_vision', NULL,
          jsonb_build_object('before', old,
                             'after', jsonb_build_object('vision', _vision, 'mission', _mission, 'values', to_jsonb(vals))));
  RETURN strat_private.vision_get();
END $$;

CREATE OR REPLACE FUNCTION public.strategy_vision() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT strat_private.vision_get() $$;
CREATE OR REPLACE FUNCTION public.strategy_vision_save(_vision text, _mission text, _values text[])
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.vision_save(_vision, _mission, _values) $$;

REVOKE ALL ON FUNCTION strat_private.vision_get(), strat_private.vision_save(text, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION strat_private.vision_get(), strat_private.vision_save(text, text, text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_vision(), public.strategy_vision_save(text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_vision(), public.strategy_vision_save(text, text, text[]) TO authenticated;
