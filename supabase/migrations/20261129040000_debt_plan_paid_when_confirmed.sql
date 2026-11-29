-- A payment counts toward an instalment plan when it actually became money:
-- the later of when it was recorded and when finance confirmed it.
-- Before: a payment recorded before the plan but confirmed after it lowered
-- the debt yet never counted toward any instalment.
CREATE OR REPLACE FUNCTION ops_private.customer_paid_since(_party uuid, _currency text, _since timestamp with time zone)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $b$
  SELECT round(coalesce(sum(d.amount), 0), 2)
    FROM public.fin_documents d
    LEFT JOIN public.payment_methods m ON m.id = d.payment_method_id
    LEFT JOIN public.fin_transfer_checks t ON t.document_id = d.id
   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'receipt' AND d.status = 'posted'
     AND coalesce(m.code, '') <> 'opening'
     AND (t.document_id IS NULL OR t.status = 'confirmed')
     AND greatest(d.created_at, coalesce(t.reviewed_at, d.created_at)) >= _since
$b$;
