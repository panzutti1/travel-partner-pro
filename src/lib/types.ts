export type Rate = {
  id: string;
  hotel_id: string;
  room_type: string;
  meal_plan: string;
  occupancy: number;
  pricing_unit: string;
  supplier_cost: number;
  extra_charges: number;
  min_sell_price: number;
  currency: string;
  valid_from: string;
  valid_to: string;
  cancellation_terms: string;
  taxes_note: string;
  notes: string;
  priority: number;
  status: string;
  supplier_quote_ref: string | null;
  source_request_id: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  updated_at: string;
  hotel?: { name: string; destination: string } | null;
};

export type Client = {
  id: string;
  code: string;
  name: string;
  client_type: "corporate" | "individual";
  tax_id: string;
  registration_no: string;
  contact_name: string;
  phone: string;
  email: string;
  billing_address: string;
  credit_limit: number;
  payment_terms_days: number;
  status: string;
  notes: string;
};

export type ClientBalance = { client_id: string; balance: number; prepaid_available: number; receivable: number };

export type Booking = {
  id: string;
  ref: string;
  client_id: string;
  sales_employee_id: string;
  hotel_id: string;
  rate_id: string;
  price_request_id: string | null;
  check_in: string;
  check_out: string;
  nights: number;
  room_type: string;
  meal_plan: string;
  rooms: number;
  adults: number;
  children: number;
  guest_names: string;
  special_requests: string;
  internal_notes: string;
  currency: string;
  pricing_unit: string;
  units: number;
  unit_cost: number;
  unit_extra: number;
  unit_min_price: number;
  unit_sell_price: number;
  discount: number;
  total_cost: number;
  total_sell: number;
  gross_profit: number;
  prepaid_amount: number;
  credit_amount: number;
  deposit_required: number;
  payment_due_date: string | null;
  expected_payment_method: string | null;
  below_min_requested: boolean;
  price_exception_reason: string;
  price_exception_approved_by: string | null;
  credit_override_approved_by: string | null;
  sales_status: string;
  reservation_status: string;
  payment_status: string;
  submitted_at: string | null;
  finance_reviewed_at: string | null;
  hotel_confirmation_ref: string | null;
  hotel_confirmation_path: string | null;
  hotel_confirmed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  client?: { name: string; code: string; client_type: string } | null;
  hotel?: { name: string; destination: string; phone: string; email: string; contact_name: string } | null;
  sales?: { full_name: string; email: string } | null;
};

export type BankAccount = {
  id: string;
  code: string;
  bank_name: string;
  account_name: string;
  account_last4: string;
  currency: string;
  opening_balance: number;
  book_balance: number;
  statement_balance: number | null;
  statement_date: string | null;
  is_active: boolean;
};

export type PriceRequest = {
  id: string;
  ref: string;
  requested_by: string;
  hotel_id: string | null;
  destination: string;
  check_in: string;
  check_out: string;
  room_type: string;
  meal_plan: string;
  rooms: number;
  adults: number;
  children: number;
  client_id: string | null;
  requirements: string;
  expected_volume: string;
  response_deadline: string | null;
  notes: string;
  status: string;
  response_notes: string;
  resulting_rate_id: string | null;
  created_at: string;
  hotel?: { name: string } | null;
  client?: { name: string } | null;
  requester?: { full_name: string } | null;
};

export const MEAL_PLANS: [string, string][] = [
  ["RO", "Room only"],
  ["BB", "Bed & breakfast"],
  ["HB", "Half board"],
  ["FB", "Full board"],
  ["AI", "All inclusive"],
];
