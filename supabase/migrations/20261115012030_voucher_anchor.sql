-- the vouchers list opens a whole-trip voucher through one of its bookings
CREATE OR REPLACE FUNCTION ops_private.voucher_json(v public.vouchers, _with_data boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', v.id, 'number', v.number, 'version', v.version, 'reservation_id', v.reservation_id,
    'group_id', v.group_id,
    'anchor_id', coalesce(v.reservation_id, (SELECT x.id FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
                                             WHERE x.group_id = v.group_id ORDER BY (b.stage = 'cancelled'), x.created_at LIMIT 1)),
    'kind', v.kind, 'status', v.status, 'lang', v.lang, 'token', v.token, 'is_current', v.is_current,
    'auto', v.auto, 'issued_at', v.issued_at, 'issued_by', (SELECT full_name FROM public.profiles WHERE id = v.issued_by),
    'cancelled_at', v.cancelled_at, 'cancel_reason', v.cancel_reason,
    'cancelled_by', (SELECT full_name FROM public.profiles WHERE id = v.cancelled_by),
    'extras', v.extras, 'terms', v.terms,
    'ref', coalesce(v.data->>'ref', (SELECT string_agg(x->>'ref', ' + ') FROM jsonb_array_elements(v.data->'services') x)),
    'lead_guest', coalesce(v.data->>'lead_guest', v.data->'services'->0->>'lead_guest'),
    'title', coalesce(v.data->'hotel'->>'name', v.data->'service'->>'title',
                      (SELECT string_agg(coalesce(x->'hotel'->>'name', x->'service'->>'title'), ' · ') FROM jsonb_array_elements(v.data->'services') x)),
    'start', coalesce(v.data->>'start', (SELECT min(x->>'start') FROM jsonb_array_elements(v.data->'services') x)),
    'end', coalesce(v.data->>'end', (SELECT max(x->>'end') FROM jsonb_array_elements(v.data->'services') x)),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', ev.event, 'note', ev.note, 'at', ev.created_at,
                 'by', (SELECT full_name FROM public.profiles WHERE id = ev.actor_id)) ORDER BY ev.created_at DESC), '[]')
               FROM public.voucher_events ev WHERE ev.voucher_id = v.id))
  || CASE WHEN _with_data THEN jsonb_build_object('data', v.data) ELSE '{}'::jsonb END
$$;
