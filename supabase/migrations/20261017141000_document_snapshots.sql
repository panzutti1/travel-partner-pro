-- Freeze what each customer document says at the moment it is issued, so a later date change or
-- cancellation never rewrites an invoice that was already sent.
alter table public.customer_documents add column details jsonb not null default '{}'::jsonb;

create or replace function internal.on_client_ledger_document() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; c public.clients; h public.hotels; k public.document_kind; num text; d text;
begin
  if new.booking_id is null or new.entry_type not in ('booking_charge','reversal','adjustment') then return null; end if;
  select * into b from public.bookings where id = new.booking_id;
  select * into c from public.clients where id = b.client_id;
  select * into h from public.hotels where id = b.hotel_id;
  k := case when new.amount > 0 then 'invoice' else 'credit_note' end;
  if k = 'invoice' then
    num := 'INV-' || to_char(new.entry_date, 'YYYY') || '-' || lpad(nextval('public.invoice_seq')::text, 5, '0');
  else
    num := 'CN-' || to_char(new.entry_date, 'YYYY') || '-' || lpad(nextval('public.credit_note_seq')::text, 5, '0');
  end if;
  d := case new.entry_type
    when 'booking_charge' then 'Hotel booking ' || b.ref
    when 'reversal' then 'Cancellation of booking ' || b.ref
    else 'Change to booking ' || b.ref end;
  insert into public.customer_documents (kind, number, client_id, booking_id, ledger_entry_id, issue_date, due_date, amount, currency,
    description, details)
  values (k, num, b.client_id, b.id, new.id, new.entry_date,
    case when k = 'invoice' then coalesce(b.payment_due_date, new.entry_date + c.payment_terms_days) end,
    abs(new.amount), b.currency, d,
    jsonb_build_object(
      'entry_type', new.entry_type,
      'booking_ref', b.ref,
      'hotel', h.name, 'destination', h.destination,
      'room_type', b.room_type, 'meal_plan', b.meal_plan,
      'check_in', b.check_in, 'check_out', b.check_out, 'nights', b.check_out - b.check_in,
      'rooms', b.rooms, 'adults', b.adults, 'children', b.children, 'guest_names', b.guest_names,
      'pricing_unit', b.pricing_unit, 'units', b.units, 'unit_price', b.unit_sell_price, 'discount', b.discount,
      'booking_total', b.total_sell, 'prepaid_applied', b.prepaid_amount,
      'client_name', c.name, 'client_tax_id', c.tax_id, 'client_address', c.billing_address,
      'penalty', case when new.entry_type = 'reversal' then b.total_sell - abs(new.amount) end,
      'note', new.description));
  return null;
end $$;
