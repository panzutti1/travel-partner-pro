// «مركز التدقيق والنشاط» (`/audit`, owner 2026-12-11): turns `audit_log` rows into business language for the
// general manager. Pure helpers only — no fetching. Nothing here invents data: labels come from the row's action /
// table / stored before-after values; what the log never stored (failed attempts, old values of historical
// inserts) is not shown.
//
// What the log holds (checked on production 2026-12-11):
// - `md_insert` / `md_update` from trigger `md_private.audit` on ~40 tables: insert = the whole new row in
//   `details.changes`; update = ONLY the changed columns as `{before, after}` (real old and new values).
// - `md_delete` from `ops_private.audit_delete` (stay_rate_rooms / stay_rate_dates only): `details.before`.
// - Named business actions written by RPCs (`party_opening`, `access_user_page`, …) with their own `details`.
// - Only committed work is logged: a failed step rolls its log row back, so every row is «تم».

export type Lang = "ar" | "en";
type Pair = readonly [ar: string, en: string];
const pick = (p: Pair, lang: Lang) => (lang === "en" ? p[1] : p[0]);

export type AuditRow = {
  id: number;
  action: string;
  entity: string;
  entity_id: string | null;
  actor_id: string | null;
  created_at: string;
  details: unknown;
};

/* ───────────────────────── modules ───────────────────────── */

export type ModuleKey =
  | "bookings"
  | "finance"
  | "partners"
  | "hotels"
  | "pricing"
  | "users"
  | "settings"
  | "hr"
  | "strategy"
  | "other";

export const MODULES: Record<ModuleKey, Pair> = {
  bookings: ["الحجوزات", "Bookings"],
  finance: ["الحسابات والمالية", "Finance"],
  partners: ["العملاء والموردين", "Customers & suppliers"],
  hotels: ["الفنادق", "Hotels"],
  pricing: ["الأسعار والعروض", "Prices & offers"],
  users: ["المستخدمين والصلاحيات", "Users & permissions"],
  settings: ["الإعدادات", "Settings"],
  hr: ["الموارد البشرية", "HR"],
  strategy: ["مكتب المدير العام", "GM office"],
  other: ["أخرى", "Other"],
};

type EntityInfo = { module: ModuleKey; noun: Pair };
// table → module + what one row of it is, in words
export const ENTITIES: Record<string, EntityInfo> = {
  reservations: { module: "bookings", noun: ["حجز", "booking"] },
  reservation_extras: { module: "bookings", noun: ["خدمة في حجز", "booking service"] },
  reservation_stays: { module: "bookings", noun: ["فندق في حجز", "booking hotel stay"] },
  reservation_stay_rooms: { module: "bookings", noun: ["غرف في حجز", "booking rooms"] },
  reservation_guests: { module: "bookings", noun: ["نزيل في حجز", "booking guest"] },
  reservation_transfers: { module: "bookings", noun: ["نقل في حجز", "booking transfer"] },
  reservation_extra_costs: {
    module: "bookings",
    noun: ["تكلفة خدمة في حجز", "booking service cost"],
  },
  reservation_stay_costs: { module: "bookings", noun: ["تكلفة فندق في حجز", "booking stay cost"] },
  reservation_transfer_costs: {
    module: "bookings",
    noun: ["تكلفة نقل في حجز", "booking transfer cost"],
  },
  fin_documents: { module: "finance", noun: ["سند مالي", "financial voucher"] },
  fin_allocations: { module: "finance", noun: ["تخصيص دفعة على حجز", "payment allocation"] },
  cash_accounts: { module: "finance", noun: ["خزنة / حساب", "cash / bank account"] },
  transfer_requests: { module: "finance", noun: ["طلب تحويل", "transfer request"] },
  parties: { module: "partners", noun: ["عميل / مورد", "customer / supplier"] },
  party_contacts: { module: "partners", noun: ["جهة اتصال", "contact"] },
  party_categories: { module: "partners", noun: ["تصنيف عملاء / موردين", "category"] },
  party_documents: { module: "partners", noun: ["مستند", "document"] },
  party_payout_accounts: { module: "partners", noun: ["حساب بنكي لطرف", "payout account"] },
  payment_terms: { module: "partners", noun: ["شروط دفع", "payment terms"] },
  supplier_services: { module: "partners", noun: ["خدمة مورد", "supplier service"] },
  supplier_portal_links: { module: "partners", noun: ["لينك كشف حساب", "statement link"] },
  accommodations: { module: "hotels", noun: ["فندق", "hotel"] },
  accommodation_photos: { module: "hotels", noun: ["صورة فندق", "hotel photo"] },
  accommodation_room_types: { module: "hotels", noun: ["نوع غرفة في فندق", "hotel room type"] },
  accommodation_documents: { module: "hotels", noun: ["ورق فندق", "hotel document"] },
  room_types: { module: "hotels", noun: ["نوع غرفة", "room type"] },
  stay_rates: { module: "pricing", noun: ["موسم أسعار فندق", "hotel price season"] },
  stay_rate_rooms: { module: "pricing", noun: ["سعر غرفة في موسم", "season room price"] },
  stay_rate_dates: { module: "pricing", noun: ["سعر يوم خاص", "special-day price"] },
  transfer_rates: { module: "pricing", noun: ["سعر نقل", "transfer price"] },
  pricing_requests: { module: "pricing", noun: ["طلب تسعير", "pricing request"] },
  pricing_request_options: { module: "pricing", noun: ["عرض في طلب تسعير", "pricing option"] },
  service_offers: { module: "pricing", noun: ["عرض خدمة", "service offer"] },
  service_offer_costs: { module: "pricing", noun: ["تكلفة عرض خدمة", "service offer cost"] },
  service_requirements: { module: "pricing", noun: ["متطلبات خدمة", "service requirements"] },
  profiles: { module: "users", noun: ["موظف", "employee"] },
  profile: { module: "users", noun: ["موظف", "employee"] },
  access_roles: { module: "users", noun: ["دور", "role"] },
  company_profile: { module: "settings", noun: ["بيانات الشركة", "company profile"] },
  currencies: { module: "settings", noun: ["عملة", "currency"] },
  destinations: { module: "settings", noun: ["وجهة", "destination"] },
  governorates: { module: "settings", noun: ["محافظة", "governorate"] },
  payment_methods: { module: "settings", noun: ["طريقة دفع", "payment method"] },
  vehicle_types: { module: "settings", noun: ["نوع عربية", "vehicle type"] },
  hr_employees: { module: "hr", noun: ["ملف موظف", "employee file"] },
  strat_plans: { module: "strategy", noun: ["خطة", "plan"] },
  strat_decisions: { module: "strategy", noun: ["قرار", "decision"] },
  // audited since migration 20261211135723_audit_coverage
  hotel_bookings: { module: "bookings", noun: ["مرحلة حجز", "booking stage"] },
  price_approvals: { module: "bookings", noun: ["طلب موافقة على سعر", "price approval"] },
  cancellation_settlements: {
    module: "bookings",
    noun: ["تسوية إلغاء", "cancellation settlement"],
  },
  fin_transfer_checks: { module: "finance", noun: ["تأكيد تحويل", "transfer confirmation"] },
  supplier_cheques: { module: "finance", noun: ["شيك لمورد", "supplier cheque"] },
  customer_cheques: { module: "finance", noun: ["شيك من عميل", "customer cheque"] },
  payroll_runs: { module: "hr", noun: ["مسير مرتبات", "payroll run"] },
};

export const moduleOf = (entity: string): ModuleKey => ENTITIES[entity]?.module ?? "other";
export const nounOf = (entity: string, lang: Lang) =>
  ENTITIES[entity] ? pick(ENTITIES[entity].noun, lang) : lang === "en" ? "record" : "سجل";
export const entitiesOf = (m: ModuleKey) =>
  Object.entries(ENTITIES)
    .filter(([, v]) => v.module === m)
    .map(([k]) => k);

/* ───────────────────────── actions ───────────────────────── */

export type ActionKind =
  | "create"
  | "update"
  | "delete"
  | "cancel"
  | "reverse"
  | "confirm"
  | "approve"
  | "reject"
  | "permission"
  | "financial"
  | "other";

export const KINDS: Record<ActionKind, Pair> = {
  create: ["إنشاء", "Created"],
  update: ["تعديل", "Updated"],
  delete: ["حذف / إلغاء نهائي", "Deleted"],
  cancel: ["إلغاء", "Cancelled"],
  reverse: ["عكس / فك", "Reversed"],
  confirm: ["تأكيد / اعتماد", "Confirmed"],
  approve: ["موافقة", "Approved"],
  reject: ["رفض", "Rejected"],
  permission: ["صلاحيات", "Permissions"],
  financial: ["عملية مالية", "Financial operation"],
  other: ["إجراء آخر", "Other"],
};

type Named = { kind: ActionKind; verb: Pair; sensitive?: boolean };
// Business actions written by the system's own functions (not the generic triggers).
export const NAMED: Record<string, Named> = {
  access_user_page: {
    kind: "permission",
    verb: ["غيّر صفحات موظف", "Changed an employee's pages"],
  },
  access_role_pages: { kind: "permission", verb: ["غيّر صفحات دور", "Changed a role's pages"] },
  access_roles_changed: { kind: "permission", verb: ["غيّر أدوار موظف", "Changed employee roles"] },
  account_created: {
    kind: "permission",
    verb: ["أنشأ حساب دخول لموظف", "Created a staff login"],
  },
  party_opening: { kind: "financial", verb: ["سجّل رصيد افتتاحي", "Recorded an opening balance"] },
  party_opening_cancel: {
    kind: "cancel",
    verb: ["ألغى رصيد افتتاحي", "Cancelled an opening balance"],
    sensitive: true,
  },
  party_addition: {
    kind: "financial",
    verb: ["سجّل مبلغ على الحساب", "Added an amount to an account"],
  },
  party_addition_cancel: {
    kind: "cancel",
    verb: ["ألغى مبلغ على الحساب", "Cancelled an account amount"],
    sensitive: true,
  },
  party_netting: { kind: "financial", verb: ["عمل مقاصة", "Made a netting"] },
  party_offset: { kind: "financial", verb: ["عمل مقاصة", "Made an offset"] },
  supplier_portal_create: {
    kind: "create",
    verb: ["أنشأ لينك كشف حساب مورد", "Created a supplier statement link"],
  },
  customer_portal_create: {
    kind: "create",
    verb: ["أنشأ لينك كشف حساب عميل", "Created a customer statement link"],
  },
  customer_kind: { kind: "update", verb: ["غيّر نوع العميل", "Changed the customer type"] },
  party_make_customer: {
    kind: "update",
    verb: ["خلّى المورد عميل كمان", "Made a supplier a customer too"],
  },
  party_side_remove: {
    kind: "delete",
    verb: ["شال صفة عميل / مورد", "Removed a customer / supplier side"],
  },
  party_archive: { kind: "delete", verb: ["ألغى عميل / مورد", "Archived a customer / supplier"] },
  party_delete: { kind: "delete", verb: ["حذف عميل / مورد", "Deleted a customer / supplier"] },
  party_movements_deleted: {
    kind: "delete",
    verb: ["حذف حركات مالية لطرف", "Deleted a party's movements"],
  },
  wht_notice_issue: { kind: "financial", verb: ["أصدر إشعار خصم 3%", "Issued a 3% notice"] },
  wht_notice_void: {
    kind: "cancel",
    verb: ["ألغى إشعار خصم 3%", "Voided a 3% notice"],
    sensitive: true,
  },
  booking_wht_apply: {
    kind: "financial",
    verb: ["طبّق خصم 3% للمورد على حجز", "Applied supplier 3% on a booking"],
  },
  booking_cust_wht_apply: {
    kind: "financial",
    verb: ["سجّل خصم 3% من العميل على حجز", "Recorded customer 3% on a booking"],
  },
  supplier_wht_period: {
    kind: "financial",
    verb: ["طبّق خصم 3% على فترة", "Applied 3% for a period"],
  },
  cash_account_custodian: {
    kind: "financial",
    verb: ["عيّن مسؤول خزنة / حساب", "Set an account custodian"],
  },
  cash_account_close: { kind: "delete", verb: ["قفل خزنة / حساب", "Closed a cash account"] },
  cash_account_reopen: { kind: "financial", verb: ["رجّع خزنة / حساب", "Reopened a cash account"] },
  transfer_request_pay_by: {
    kind: "update",
    verb: ["غيّر ميعاد دفع طلب تحويل", "Changed a transfer request's pay-by date"],
    sensitive: true,
  },
  hr_staff_nologin_create: {
    kind: "create",
    verb: ["أضاف موظف من غير حساب", "Added a staff member without login"],
  },
  strategy_plan_create: { kind: "create", verb: ["أنشأ خطة", "Created a plan"] },
  strategy_decision_create: { kind: "create", verb: ["سجّل قرار", "Recorded a decision"] },
  strategy_alert_settings: {
    kind: "update",
    verb: ["غيّر إعدادات التنبيهات", "Changed alert settings"],
    sensitive: true,
  },
  transport_quick_add: { kind: "create", verb: ["أضاف شركة نقل", "Added a transport company"] },
  party_restore: { kind: "update", verb: ["رجّع عميل / مورد", "Restored a customer / supplier"] },
};

// what a `status` change means (stored before → after)
const STATUS_KIND: Record<string, { kind: ActionKind; verb: Pair }> = {
  cancelled: { kind: "cancel", verb: ["ألغى", "Cancelled"] },
  reversed: { kind: "reverse", verb: ["عكس", "Reversed"] },
  released: { kind: "reverse", verb: ["فك", "Released"] },
  archived: { kind: "delete", verb: ["أرشف", "Archived"] },
  confirmed: { kind: "confirm", verb: ["أكّد", "Confirmed"] },
  posted: { kind: "confirm", verb: ["اعتمد", "Posted"] },
  approved: { kind: "approve", verb: ["وافق على", "Approved"] },
  rejected: { kind: "reject", verb: ["رفض", "Rejected"] },
  executed: { kind: "financial", verb: ["نفّذ", "Executed"] },
  done: { kind: "approve", verb: ["قفل", "Closed"] },
  bounced: { kind: "reverse", verb: ["سجّل ارتداد", "Bounced"] },
  hotel_confirmation: { kind: "update", verb: ["بعت للفندق / المورد", "Sent to the hotel"] },
  checked_in: { kind: "confirm", verb: ["سجّل تسكين", "Checked in"] },
};
/** status values that turn an update into a sensitive event (kept in step with `sensitiveOr`) */
export const SENSITIVE_STATUSES = [
  "cancelled",
  "reversed",
  "released",
  "archived",
  "approved",
  "rejected",
  "executed",
  "done",
  "bounced",
];

const FIN_ENTITIES = [
  "fin_documents",
  "fin_allocations",
  "cash_accounts",
  "transfer_requests",
  "party_payout_accounts",
  "payment_terms",
  "reservation_extra_costs",
  "reservation_stay_costs",
  "reservation_transfer_costs",
  "fin_transfer_checks",
  "supplier_cheques",
  "customer_cheques",
  "payroll_runs",
  "price_approvals",
  "cancellation_settlements",
];
const SETTINGS_ENTITIES = ["company_profile", "currencies", "payment_methods"];
const USER_ENTITIES = ["profiles", "profile", "access_roles"];
const BOOKING_ENTITIES = entitiesOf("bookings");
/** money columns: changing one on a booking or a customer's credit is sensitive */
export const MONEY_KEYS = [
  "sell_unit",
  "cost_unit",
  "amount",
  "cancel_fee",
  "cancel_fee_cost",
  "credit_limit",
  "payment_mode",
  "fx_rate",
];

export type Changes = Record<string, unknown>;
export const changesOf = (r: Pick<AuditRow, "details">): Changes => {
  const d = r.details as { changes?: unknown } | null;
  return d && typeof d.changes === "object" && d.changes && !Array.isArray(d.changes)
    ? (d.changes as Changes)
    : {};
};
/** the new value of `status` (or of `stage` on hotel_bookings) */
const statusAfter = (r: AuditRow): string | null => {
  const c = changesOf(r);
  const s = (c["status"] ?? c["stage"]) as { after?: unknown } | undefined;
  return r.action === "md_update" && s && typeof s.after === "string" ? s.after : null;
};
const activeAfter = (r: AuditRow): boolean | null => {
  const s = changesOf(r)["is_active"] as { after?: unknown } | undefined;
  return r.action === "md_update" && s && typeof s.after === "boolean" ? s.after : null;
};

export type Classified = { kind: ActionKind; verb: string; sensitive: boolean; known: boolean };

export function classify(r: AuditRow, lang: Lang = "ar"): Classified {
  // money, company settings and staff / permission records are always sensitive
  const base =
    FIN_ENTITIES.includes(r.entity) ||
    SETTINGS_ENTITIES.includes(r.entity) ||
    USER_ENTITIES.includes(r.entity);
  if (r.action === "md_insert")
    return {
      kind: "create",
      verb: lang === "en" ? "Created" : "أنشأ",
      sensitive: base,
      known: true,
    };
  if (r.action === "md_delete")
    return {
      kind: "delete",
      verb: lang === "en" ? "Deleted" : "حذف",
      sensitive: true,
      known: true,
    };
  if (r.action === "md_update") {
    const st = statusAfter(r);
    const money =
      (BOOKING_ENTITIES.includes(r.entity) || r.entity === "parties") &&
      MONEY_KEYS.some((k) => k in changesOf(r));
    const sens = base || money || (st !== null && SENSITIVE_STATUSES.includes(st));
    if (st && STATUS_KIND[st])
      return {
        kind: STATUS_KIND[st].kind,
        verb: pick(STATUS_KIND[st].verb, lang),
        sensitive: sens,
        known: true,
      };
    const act = activeAfter(r);
    if (act !== null)
      return {
        kind: "update",
        verb: act ? (lang === "en" ? "Activated" : "فعّل") : lang === "en" ? "Deactivated" : "أوقف",
        sensitive: sens,
        known: true,
      };
    if (st === "pending_confirmation")
      return {
        kind: "update",
        verb: lang === "en" ? "Sent for confirmation" : "بعت للتأكيد",
        sensitive: sens,
        known: true,
      };
    return {
      kind: "update",
      verb: lang === "en" ? "Updated" : "عدّل",
      sensitive: sens,
      known: true,
    };
  }
  const n = NAMED[r.action];
  if (n)
    return {
      kind: n.kind,
      verb: pick(n.verb, lang),
      sensitive:
        n.sensitive === true ||
        ["delete", "cancel", "reverse", "permission", "financial", "approve", "reject"].includes(
          n.kind,
        ) ||
        base,
      known: true,
    };
  return {
    kind: "other",
    verb: lang === "en" ? "Action on" : "إجراء على",
    sensitive: base,
    known: false,
  };
}

/* ─────────── server-side filters (PostgREST `or` strings), mirror `classify` ─────────── */

const list = (xs: readonly string[]) => `(${xs.join(",")})`;
const namedOf = (pred: (n: Named) => boolean) =>
  Object.entries(NAMED)
    .filter(([, n]) => pred(n))
    .map(([k]) => k);

/** `or(...)` for «حساسة» — same rule as `classify().sensitive` */
export function sensitiveOr(): string {
  const named = namedOf(
    (n) =>
      n.sensitive === true ||
      ["delete", "cancel", "reverse", "permission", "financial", "approve", "reject"].includes(
        n.kind,
      ),
  );
  const money = MONEY_KEYS.map((k) => `details->changes->${k}.not.is.null`).join(",");
  return [
    `entity.in.${list([...FIN_ENTITIES, ...SETTINGS_ENTITIES, ...USER_ENTITIES])}`,
    `action.in.${list(["md_delete", ...named])}`,
    `and(action.eq.md_update,details->changes->status->>after.in.${list(SENSITIVE_STATUSES)})`,
    `and(action.eq.md_update,details->changes->status.is.null,details->changes->stage->>after.in.${list(SENSITIVE_STATUSES)})`,
    `and(action.eq.md_update,entity.in.${list([...BOOKING_ENTITIES, "parties"])},or(${money}))`,
  ].join(",");
}

const STATUS_BY_KIND = (k: ActionKind) =>
  Object.entries(STATUS_KIND)
    .filter(([, v]) => v.kind === k)
    .map(([s]) => s);
const SPECIAL_STATUSES = Object.keys(STATUS_KIND);

/** `or(...)` for one kind of action — same rule as `classify().kind` */
export function kindOr(kind: ActionKind): string {
  const named = namedOf((n) => n.kind === kind);
  const parts: string[] = [];
  if (named.length) parts.push(`action.in.${list(named)}`);
  if (kind === "create") parts.push("action.eq.md_insert");
  if (kind === "delete") parts.push("action.eq.md_delete");
  if (kind === "update")
    parts.push(
      `and(action.eq.md_update,or(details->changes->status->>after.not.in.${list(SPECIAL_STATUSES)},and(details->changes->status.is.null,or(details->changes->stage.is.null,details->changes->stage->>after.not.in.${list(SPECIAL_STATUSES)}))))`,
    );
  const st = STATUS_BY_KIND(kind);
  if (st.length) {
    parts.push(`and(action.eq.md_update,details->changes->status->>after.in.${list(st)})`);
    parts.push(
      `and(action.eq.md_update,details->changes->status.is.null,details->changes->stage->>after.in.${list(st)})`,
    );
  }
  if (kind === "other") {
    const known = ["md_insert", "md_update", "md_delete", ...Object.keys(NAMED)];
    parts.push(`action.not.in.${list(known)}`);
  }
  return parts.join(",") || "id.eq.-1";
}

/* ───────────────────────── fields ───────────────────────── */

export const FIELDS: Record<string, Pair> = {
  status: ["الحالة", "Status"],
  name: ["الاسم", "Name"],
  code: ["الكود", "Code"],
  ref: ["الرقم", "Reference"],
  notes: ["ملاحظات", "Notes"],
  note: ["ملاحظة", "Note"],
  ops_notes: ["ملاحظات التشغيل", "Operations notes"],
  amount: ["المبلغ", "Amount"],
  currency: ["العملة", "Currency"],
  kind: ["النوع", "Type"],
  is_active: ["نشط", "Active"],
  phone: ["التليفون", "Phone"],
  email: ["الإيميل", "Email"],
  address: ["العنوان", "Address"],
  description: ["الوصف", "Description"],
  reason: ["السبب", "Reason"],
  caption: ["تعليق الصورة", "Caption"],
  path: ["الملف", "File"],
  sort_no: ["الترتيب", "Order"],
  tax_id: ["الرقم الضريبي", "Tax ID"],
  commercial_registration: ["السجل التجاري", "Commercial registration"],
  legal_name: ["الاسم القانوني", "Legal name"],
  default_currency: ["العملة الأساسية", "Default currency"],
  deal_mode: ["طريقة التعامل", "Deal mode"],
  contract_mode: ["طريقة التعاقد", "Contract mode"],
  supplier_types: ["أنواع المورد", "Supplier types"],
  is_supplier: ["مورد", "Supplier"],
  is_customer: ["عميل", "Customer"],
  company_type: ["نوع الشركة", "Company type"],
  payment_mode: ["كاش / كريديت", "Cash / credit"],
  credit_limit: ["حد الائتمان", "Credit limit"],
  org_kind: ["نوع العميل", "Customer kind"],
  payment_due_days: ["أيام سداد المورد", "Supplier payment days"],
  payment_terms_days: ["أيام السداد", "Payment terms (days)"],
  confirm_via: ["التأكيد عن طريق", "Confirmation via"],
  confirm_hours: ["ساعات التأكيد", "Confirmation hours"],
  is_individual: ["فرد", "Individual"],
  category_id: ["التصنيف", "Category"],
  max_adults: ["أقصى بالغين", "Max adults"],
  max_children: ["أقصى أطفال", "Max children"],
  weekday_price: ["سعر الليلة", "Night price"],
  weekend_price: ["سعر الويك إند", "Weekend price"],
  min_weekday_price: ["أقل سعر بيع لليلة", "Minimum night price"],
  min_weekend_price: ["أقل سعر بيع للويك إند", "Minimum weekend price"],
  child_price: ["سعر الطفل", "Child price"],
  child_weekend_price: ["سعر الطفل ويك إند", "Child weekend price"],
  child_min_price: ["أقل سعر للطفل", "Minimum child price"],
  child_min_weekend_price: ["أقل سعر للطفل ويك إند", "Minimum child weekend price"],
  child_bands: ["فئات أعمار الأطفال", "Child age bands"],
  child_policy: ["سياسة الأطفال", "Child policy"],
  child_order: ["ترتيب الأطفال", "Child order"],
  valid_from: ["من تاريخ", "Valid from"],
  valid_to: ["إلى تاريخ", "Valid to"],
  meal_plan: ["الوجبات", "Meal plan"],
  weekend_days: ["أيام الويك إند", "Weekend days"],
  stars: ["النجوم", "Stars"],
  map_url: ["لينك الخريطة", "Map link"],
  highlights: ["المميزات", "Highlights"],
  amenities: ["الخدمات", "Amenities"],
  rules: ["القواعد", "Rules"],
  check_in_time: ["ميعاد الدخول", "Check-in time"],
  check_out_time: ["ميعاد الخروج", "Check-out time"],
  cover_path: ["صورة الغلاف", "Cover photo"],
  web_extra: ["بيانات الموقع", "Website data"],
  latitude: ["خط العرض", "Latitude"],
  longitude: ["خط الطول", "Longitude"],
  role: ["الدور", "Role"],
  is_primary: ["أساسي", "Primary"],
  department: ["القسم", "Department"],
  receipt_path: ["صورة الإيصال", "Receipt image"],
  posted_at: ["وقت الاعتماد", "Posted at"],
  posted_by: ["اعتمده", "Posted by"],
  cash_account_id: ["الخزنة / الحساب", "Cash account"],
  to_cash_account_id: ["إلى خزنة / حساب", "To account"],
  counterparty_name: ["اسم الطرف", "Counterparty"],
  reversal_of: ["عكس للسند", "Reversal of"],
  doc_date: ["تاريخ السند", "Voucher date"],
  payment_method_id: ["طريقة الدفع", "Payment method"],
  transfer_ref: ["رقم التحويل", "Transfer number"],
  planned_allocations: ["التخصيص المخطط", "Planned allocations"],
  fx_rate: ["سعر الصرف", "Exchange rate"],
  cancel_reason: ["سبب الإلغاء", "Cancellation reason"],
  cancelled_at: ["وقت الإلغاء", "Cancelled at"],
  cancelled_by: ["ألغاه", "Cancelled by"],
  customer_due_date: ["ميعاد سداد العميل", "Customer due date"],
  release_reason: ["سبب الفك", "Release reason"],
  released_by: ["فكه", "Released by"],
  released_at: ["وقت الفك", "Released at"],
  details: ["التفاصيل", "Details"],
  part_no: ["رقم الجزء", "Part no."],
  confirmed_at: ["وقت التأكيد", "Confirmed at"],
  side: ["الجانب", "Side"],
  customer_pay_way: ["العميل هيدفع إزاي", "Customer pays by"],
  party_size: ["عدد الأفراد", "Party size"],
  sold_by: ["باعه", "Sold by"],
  sourced_by: ["جابه", "Brought by"],
  owner_id: ["مسؤول الحجز", "Booking owner"],
  guest_names: ["أسماء النزلاء", "Guest names"],
  sell_unit: ["سعر البيع", "Selling price"],
  cost_unit: ["التكلفة", "Cost"],
  service_date: ["تاريخ الخدمة", "Service date"],
  children: ["الأطفال", "Children"],
  adults: ["البالغين", "Adults"],
  persons: ["الأفراد", "Persons"],
  lead_guest: ["اسم النزيل الرئيسي", "Lead guest"],
  qty: ["العدد", "Quantity"],
  cost_note: ["ملاحظة التكلفة", "Cost note"],
  confirmation_no: ["رقم التأكيد", "Confirmation no."],
  cancel_fee: ["غرامة الإلغاء على العميل", "Customer cancellation fee"],
  cancel_fee_cost: ["غرامة الإلغاء من المورد", "Supplier cancellation fee"],
  service_kind: ["نوع الخدمة", "Service kind"],
  room_no: ["رقم الغرفة", "Room no."],
  full_name: ["الاسم بالكامل", "Full name"],
  guest_type: ["نوع النزيل", "Guest type"],
  age: ["السن", "Age"],
  archived_at: ["وقت الأرشفة", "Archived at"],
  archived_by: ["أرشفه", "Archived by"],
  archive_reason: ["سبب الأرشفة", "Archive reason"],
  holder_name: ["اسم صاحب الحساب", "Account holder"],
  custodian_id: ["مسؤول الخزنة", "Custodian"],
  account_number: ["رقم الحساب", "Account number"],
  iban: ["IBAN", "IBAN"],
  bank_name: ["البنك", "Bank"],
  late_entry_at: ["وقت التسجيل المتأخر", "Late entry at"],
  late_entry_note: ["سبب التسجيل المتأخر", "Late entry note"],
  late_entry_by: ["سجّله متأخر", "Late entry by"],
  closed_at: ["وقت القفل", "Closed at"],
  closed_by: ["قفله", "Closed by"],
  close_reason: ["سبب القفل", "Close reason"],
  title: ["العنوان", "Title"],
  schedules: ["المواعيد", "Schedules"],
  stops: ["المحطات", "Stops"],
  route_from: ["من", "From"],
  route_to: ["إلى", "To"],
  countries: ["الدول", "Countries"],
  supplier_schedule: ["مواعيد المورد", "Supplier schedule"],
  source: ["المصدر", "Source"],
  customer_party_id: ["العميل", "Customer"],
  supplier_party_id: ["المورد", "Supplier"],
  intermediary_party_id: ["الوسيط", "Intermediary"],
  party_id: ["الطرف", "Party"],
  reservation_id: ["الحجز", "Booking"],
  document_id: ["السند", "Voucher"],
  accommodation_id: ["الفندق", "Hotel"],
  destination_id: ["الوجهة", "Destination"],
  group_id: ["مجموعة الحجز", "Booking group"],
  cost_rate_id: ["موسم التكلفة", "Cost season"],
  room_type_id: ["نوع الغرفة", "Room type"],
  rate_id: ["الموسم", "Season"],
  next_number: ["الرقم التالي", "Next number"],
  is_demo: ["تجريبي", "Demo"],
  full_details: ["كل البيانات", "All data"],
  // details of a service line (`reservation_extras.details`)
  pax: ["الأفراد", "Pax"],
  trip: ["الرحلة", "Trip"],
  pickup: ["مكان الاستلام", "Pickup"],
  infants: ["الرضع", "Infants"],
  includes: ["يشمل", "Includes"],
  unit_cost: ["تكلفة الوحدة", "Unit cost"],
  unit_sell: ["سعر بيع الوحدة", "Unit price"],
  destination: ["الوجهة", "Destination"],
  meeting_point: ["مكان التجمع", "Meeting point"],
  check_in: ["الدخول", "Check-in"],
  check_out: ["الخروج", "Check-out"],
  hotel_name: ["اسم الفندق", "Hotel name"],
  margin_floor: ["الحد الأدنى للربح", "Minimum margin"],
  room_lines: ["الغرف", "Rooms"],
  return_date: ["ميعاد الرجوع", "Return date"],
  stage: ["المرحلة", "Stage"],
  sent_to_hotel_at: ["وقت الإرسال للفندق", "Sent to hotel at"],
  sent_to_hotel_by: ["بعته للفندق", "Sent to hotel by"],
  hotel_confirmed_at: ["وقت تأكيد الفندق", "Hotel confirmed at"],
  hotel_confirmed_by: ["سجّل تأكيد الفندق", "Hotel confirmed by"],
  checked_in_at: ["وقت التسكين", "Checked in at"],
  checked_in_by: ["سجّل التسكين", "Checked in by"],
  checked_out_at: ["وقت المغادرة", "Checked out at"],
  checked_out_by: ["سجّل المغادرة", "Checked out by"],
  no_show_at: ["وقت «لم يحضر»", "No-show at"],
  no_show_by: ["سجّل «لم يحضر»", "No-show by"],
  no_show_note: ["ملاحظة «لم يحضر»", "No-show note"],
  credit_approved_at: ["وقت الموافقة على الكريديت", "Credit approved at"],
  credit_approved_by: ["وافق على الكريديت", "Credit approved by"],
  credit_note: ["ملاحظة الكريديت", "Credit note"],
  supplier_due_date: ["ميعاد الدفع للمورد", "Supplier due date"],
  refund_document_id: ["سند الرد", "Refund voucher"],
  refunded_at: ["وقت الرد", "Refunded at"],
  occ_rooms: ["الغرف المسكّنة", "Rooms occupied"],
  occ_guests: ["النزلاء المسكّنين", "Guests occupied"],
  issues: ["المشاكل", "Issues"],
  line: ["السطر", "Line"],
  requested_by: ["طلبه", "Requested by"],
  requested_at: ["وقت الطلب", "Requested at"],
  decided_by: ["قرّر", "Decided by"],
  decided_at: ["وقت القرار", "Decided at"],
  decision: ["القرار", "Decision"],
  decision_note: ["ملاحظة القرار", "Decision note"],
  amend_why: ["سبب التعديل", "Amendment reason"],
  proposed: ["المقترح", "Proposed"],
  sell: ["البيع", "Selling price"],
  paid: ["المدفوع", "Paid"],
  proposed_customer_fee: ["غرامة العميل المقترحة", "Proposed customer fee"],
  way: ["الطريقة", "Way"],
  refund_amount: ["مبلغ الرد", "Refund amount"],
  purpose: ["الغرض", "Purpose"],
  category: ["التصنيف", "Category"],
  payee_name: ["اسم المستفيد", "Payee"],
  payee_bank: ["بنك المستفيد", "Payee bank"],
  payee_account: ["حساب المستفيد", "Payee account"],
  source_kind: ["الدفع من", "Paid from"],
  executed_by: ["نفّذه", "Executed by"],
  executed_at: ["وقت التنفيذ", "Executed at"],
  pay_by: ["ميعاد الدفع", "Pay by"],
  reviewed_at: ["وقت المراجعة", "Reviewed at"],
  reviewed_by: ["راجعه", "Reviewed by"],
  cheque_no: ["رقم الشيك", "Cheque no."],
  due_date: ["ميعاد الاستحقاق", "Due date"],
  drawer_name: ["الساحب", "Drawer"],
  payee: ["المستفيد", "Payee"],
  bounce_reason: ["سبب الارتداد", "Bounce reason"],
  cleared_on: ["يوم الصرف", "Cleared on"],
  deposited_on: ["يوم الإيداع", "Deposited on"],
  month: ["الشهر", "Month"],
};

/** columns that mean nothing to a manager — never shown */
export const HIDDEN = new Set([
  "id",
  "name_key",
  "cr_key",
  "tax_key",
  "idempotency_key",
  "legacy_ref",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "pricing_request_id",
  "source_request_id",
  "expense_account_id",
  "cost_center_id",
  "stay_id",
  "extra_id",
  "transfer_id",
  "parent",
  "masked",
  "base_sig",
  "amend_fn",
  "clear_key",
  "last_alert",
]);

/** cost / margin data — shown only to who may see supplier costs */
export const isCostKey = (k: string) =>
  /(^|_)(cost|costs|margin|profit|floor)(_|$)|^min_|_min_|supplier_(fee|paid)/.test(k);
const costEntity = (e: string) => /_costs$/.test(e) || e === "service_offer_costs";

export const fieldLabel = (k: string, lang: Lang) =>
  FIELDS[k] ? pick(FIELDS[k], lang) : k.replace(/_/g, " ");
export const fieldKnown = (k: string) => k in FIELDS;

const VALUES: Record<string, Pair> = {
  draft: ["مسودة", "Draft"],
  pending_confirmation: ["مستني التأكيد", "Pending confirmation"],
  confirmed: ["مؤكد", "Confirmed"],
  cancelled: ["ملغي", "Cancelled"],
  requested: ["مطلوب", "Requested"],
  posted: ["معتمد", "Posted"],
  reversed: ["معكوس", "Reversed"],
  active: ["نشط", "Active"],
  released: ["مفكوك", "Released"],
  archived: ["مؤرشف", "Archived"],
  approved: ["موافق عليه", "Approved"],
  rejected: ["مرفوض", "Rejected"],
  pending: ["مستني", "Pending"],
  receipt: ["سند قبض", "Receipt"],
  supplier_payment: ["دفع لمورد", "Supplier payment"],
  expense: ["مصروف", "Expense"],
  customer_refund: ["رد لعميل", "Customer refund"],
  supplier_refund: ["رد من مورد", "Supplier refund"],
  other_income: ["إيراد آخر", "Other income"],
  transfer: ["تحويل", "Transfer"],
  opening_balance: ["رصيد افتتاحي", "Opening balance"],
  direct_payment: ["دفع مباشر", "Direct payment"],
  cash: ["كاش", "Cash"],
  credit: ["كريديت", "Credit"],
  customer: ["عميل", "Customer"],
  supplier: ["مورد", "Supplier"],
  company: ["شركة", "Company"],
  authority: ["هيئة", "Authority"],
  individual: ["فرد", "Individual"],
  travel_agency: ["شركة سياحة", "Travel agency"],
  hotel: ["فندق", "Hotel"],
  cashbox: ["خزنة", "Cashbox"],
  bank: ["بنك", "Bank"],
  wallet: ["محفظة", "Wallet"],
  direct: ["مباشر", "Direct"],
  insurance: ["تأمين", "Insurance"],
  adult: ["بالغ", "Adult"],
  child: ["طفل", "Child"],
  awaiting: ["مستني", "Awaiting"],
  hotel_confirmation: ["مستني تأكيد الفندق", "Awaiting hotel confirmation"],
  checked_in: ["سكن", "Checked in"],
  executed: ["اتنفذ", "Executed"],
  done: ["اتقفل", "Closed"],
  cleared: ["اتسوّى", "Cleared"],
  registered: ["متسجل", "Registered"],
  in_hand: ["في الخزنة", "In hand"],
  deposited: ["اتودع", "Deposited"],
  endorsed: ["اتظهّر", "Endorsed"],
  bounced: ["مرتد", "Bounced"],
  legal: ["إجراء قانوني", "Legal action"],
  returned: ["اترجع", "Returned"],
  issued: ["اتصرف", "Issued"],
  customer_withdrawal: ["سحب رصيد عميل", "Customer withdrawal"],
  supplier_deposit: ["تحويل لمورد على حجز", "Supplier deposit"],
  supplier_balance: ["رصيد لمورد", "Supplier balance"],
  booking: ["حجز", "Booking"],
};
const ENUM_KEYS = new Set([
  "status",
  "stage",
  "purpose",
  "kind",
  "payment_mode",
  "side",
  "org_kind",
  "company_type",
  "customer_pay_way",
  "guest_type",
  "source",
  "deal_mode",
]);

export type Names = Record<string, string>; // uuid → readable name (people, parties, hotels, accounts…)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function formatValue(key: string, v: unknown, lang: Lang, names: Names = {}): string {
  const empty = "—";
  if (v === null || v === undefined || v === "") return empty;
  if (typeof v === "boolean")
    return v ? (lang === "en" ? "Yes" : "نعم") : lang === "en" ? "No" : "لا";
  if (typeof v === "number")
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
  if (typeof v === "string") {
    if (UUID.test(v)) return names[v] ?? (lang === "en" ? "(linked record)" : "(سجل مرتبط)");
    if (ENUM_KEYS.has(key) && VALUES[v]) return pick(VALUES[v], lang);
    if (ISO_TS.test(v)) {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime()))
        return d.toLocaleString(lang === "en" ? "en-GB" : "ar-EG", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Cairo",
        });
    }
    if (ISO_DAY.test(v)) {
      const d = new Date(`${v}T00:00:00Z`);
      return d.toLocaleDateString(lang === "en" ? "en-GB" : "ar-EG", {
        dateStyle: "medium",
        timeZone: "UTC",
      });
    }
    return v;
  }
  if (Array.isArray(v))
    return v.length ? v.map((x) => formatValue(key, x, lang, names)).join("، ") : empty;
  if (typeof v === "object") {
    const parts = Object.entries(v as Record<string, unknown>)
      .filter(([k, x]) => !HIDDEN.has(k) && x !== null && x !== "")
      .map(([k, x]) => `${fieldLabel(k, lang)}: ${formatValue(k, x, lang, names)}`);
    return parts.length ? parts.join(" · ") : empty;
  }
  return String(v);
}

export type DiffLine = {
  key: string;
  label: string;
  before: string;
  after: string;
  masked: boolean;
  /** plain column name kept only for fields without a business label (shown small) */
  raw?: string | undefined;
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Before / after lines of an update (stored values only). Objects are opened one level. */
export function diffLines(
  r: AuditRow,
  opts: { lang: Lang; names?: Names; canSeeCost: boolean },
): DiffLine[] {
  if (r.action !== "md_update") return [];
  const { lang, names = {}, canSeeCost } = opts;
  const out: DiffLine[] = [];
  const hideAll = !canSeeCost && costEntity(r.entity);
  const hidden = lang === "en" ? "Hidden" : "مخفي";
  const push = (key: string, label: string, b: unknown, a: unknown, raw?: string) => {
    const masked = hideAll || (!canSeeCost && isCostKey(key));
    out.push({
      key,
      label,
      before: masked ? hidden : formatValue(key, b, lang, names),
      after: masked ? hidden : formatValue(key, a, lang, names),
      masked,
      raw,
    });
  };
  for (const [k, v] of Object.entries(changesOf(r))) {
    if (HIDDEN.has(k) || !isObj(v) || !("after" in v || "before" in v)) continue;
    const b = v["before"];
    const a = v["after"];
    if (isObj(b) || isObj(a)) {
      const bo = isObj(b) ? b : {};
      const ao = isObj(a) ? a : {};
      for (const sub of new Set([...Object.keys(bo), ...Object.keys(ao)])) {
        if (HIDDEN.has(sub)) continue;
        if (JSON.stringify(bo[sub]) === JSON.stringify(ao[sub])) continue;
        push(
          `${k}.${sub}`,
          `${fieldLabel(k, lang)} › ${fieldLabel(sub, lang)}`,
          bo[sub],
          ao[sub],
          fieldKnown(sub) ? undefined : sub,
        );
        const last = out[out.length - 1];
        if (last && !canSeeCost && isCostKey(sub)) last.masked = true;
      }
      continue;
    }
    push(k, fieldLabel(k, lang), b, a, fieldKnown(k) ? undefined : k);
  }
  return out;
}

export type FactLine = {
  key: string;
  label: string;
  value: string;
  masked: boolean;
  raw?: string | undefined;
};

/** What a created / deleted record held, or the details a business action stored. */
export function factLines(
  r: AuditRow,
  opts: { lang: Lang; names?: Names; canSeeCost: boolean },
): FactLine[] {
  const { lang, names = {}, canSeeCost } = opts;
  const d = (r.details ?? {}) as Record<string, unknown>;
  const src: Record<string, unknown> =
    r.action === "md_insert"
      ? changesOf(r)
      : r.action === "md_delete"
        ? isObj(d["before"])
          ? d["before"]
          : changesOf(r)
        : r.action === "md_update"
          ? {}
          : d;
  const hideAll = !canSeeCost && costEntity(r.entity);
  const hidden = lang === "en" ? "Hidden" : "مخفي";
  return Object.entries(src)
    .filter(
      ([k, v]) => !HIDDEN.has(k) && v !== null && v !== "" && !(Array.isArray(v) && !v.length),
    )
    .filter(([k, v]) => !(typeof v === "string" && UUID.test(v) && !names[v] && !FIELDS[k]))
    .map(([k, v]) => {
      const masked = hideAll || (!canSeeCost && isCostKey(k));
      return {
        key: k,
        label: fieldLabel(k, lang),
        value: masked ? hidden : formatValue(k, v, lang, names),
        masked,
        raw: fieldKnown(k) ? undefined : k,
      };
    });
}

/* ───────────────────────── records & description ───────────────────────── */

export type RecordRef = {
  /** «R26-00039», «CRP-0073 مدرسة نيو سمارت», … */
  label: string;
  /** what it is («حجز», …) */
  noun: string;
  /** a second line, e.g. the guest or the parent booking */
  sub?: string | undefined;
  link?: { to: string; search: Record<string, string> };
};

/** Short readable name for a record without lookups (from what the row itself stored). */
export function ownLabel(r: AuditRow): string | null {
  const d = (r.details ?? {}) as Record<string, unknown>;
  const c = changesOf(r);
  const read = (o: Record<string, unknown>, k: string) => {
    const v = o[k];
    if (typeof v === "string" && v && !UUID.test(v)) return v;
    if (isObj(v) && typeof v["after"] === "string" && v["after"]) return v["after"];
    return null;
  };
  const code = read(c, "code") ?? read(d, "code");
  const name = read(c, "name") ?? read(c, "full_name") ?? read(d, "name") ?? read(c, "title");
  const ref = read(c, "ref") ?? read(d, "ref");
  if (ref) return ref;
  if (code && name) return `${code} ${name}`;
  const k0 = d["key"];
  const key = typeof k0 === "string" && !UUID.test(k0) && k0 !== "true" ? k0 : null;
  return code ?? name ?? key ?? null;
}

export function changedFieldsText(r: AuditRow, lang: Lang, max = 3): string {
  if (r.action !== "md_update") return "";
  const keys = Object.keys(changesOf(r)).filter((k) => !HIDDEN.has(k));
  if (!keys.length) return "";
  const shown = keys.slice(0, max).map((k) => fieldLabel(k, lang));
  const more = keys.length - shown.length;
  return shown.join("، ") + (more > 0 ? (lang === "en" ? ` +${more}` : ` و${more} غيرهم`) : "");
}

// Arabic descriptions are passive («تم …»): the employee is already in its own column.
// {n} = the record («حجز R26-00027»).
const AR_STATUS_TEXT: Record<string, string> = {
  cancelled: "تم إلغاء {n}",
  reversed: "تم عكس {n}",
  released: "تم فك {n}",
  archived: "تم أرشفة {n}",
  confirmed: "تم تأكيد {n}",
  posted: "تم اعتماد {n}",
  approved: "تمت الموافقة على {n}",
  rejected: "تم رفض {n}",
  executed: "تم تنفيذ {n}",
  done: "تم قفل {n}",
  bounced: "تم تسجيل ارتداد {n}",
  hotel_confirmation: "تم إرسال {n} للفندق",
  checked_in: "تم تسكين {n}",
  pending_confirmation: "تم إرسال {n} للتأكيد",
};
// a stage row is about the booking itself
const AR_DESC_NOUN: Record<string, string> = { hotel_bookings: "حجز" };

/** «تم تعديل بيانات حجز R26-00027 — الحالة، سعر البيع» (English: «Updated booking R26-00027 — Status»). */
export function describe(r: AuditRow, rec: RecordRef | null, lang: Lang): string {
  const c = classify(r, lang);
  const recText = rec?.label ? ` ${rec.label}` : "";
  const fields = changedFieldsText(r, lang);
  if (NAMED[r.action]) return `${c.verb}${recText ? ` —${recText}` : ""}`;
  if (!c.known) return `${c.verb} ${nounOf(r.entity, lang)}${recText}`;
  if (lang === "en") {
    const head = `${c.verb} ${nounOf(r.entity, lang)}${recText}`;
    return c.kind === "update" && fields ? `${head} — ${fields}` : head;
  }
  const n = `${AR_DESC_NOUN[r.entity] ?? nounOf(r.entity, lang)}${recText}`;
  if (r.action === "md_insert") return `تم إنشاء ${n}`;
  if (r.action === "md_delete") return `تم حذف ${n}`;
  const st = statusAfter(r);
  if (st && AR_STATUS_TEXT[st]) return AR_STATUS_TEXT[st].replace("{n}", n);
  const act = activeAfter(r);
  if (act !== null) return `تم ${act ? "تفعيل" : "إيقاف"} ${n}`;
  return `تم تعديل بيانات ${n}${fields ? ` — ${fields}` : ""}`;
}

/* ─────────── the reference page's cards (server filters; same tables as the module map) ─────────── */

/** «سندات أو فواتير»: vouchers created or changed */
export const DOCS_OR = "and(entity.eq.fin_documents,action.in.(md_insert,md_update,md_delete))";
/** «طلبات التعديل»: price / amendment approval requests (audited since 20261211135723) */
export const REQUESTS_OR = "entity.eq.price_approvals";
/** «عمليات محاسبية»: anything in the finance module + named financial operations */
export function financeOr(): string {
  return [
    `entity.in.${list(entitiesOf("finance"))}`,
    `action.in.${list(namedOf((n) => n.kind === "financial"))}`,
  ].join(",");
}
export const inFinance = (r: AuditRow) =>
  moduleOf(r.entity) === "finance" || NAMED[r.action]?.kind === "financial";

/** tables whose record word or module name contains the typed text (search «بالوصف») */
export function entitiesMatching(text: string): string[] {
  const q = fold(text);
  if (q.length < 2) return [];
  return Object.entries(ENTITIES)
    .filter(([, e]) =>
      [e.noun[0], e.noun[1], MODULES[e.module][0], MODULES[e.module][1]].some((w) =>
        fold(w).includes(q),
      ),
    )
    .map(([k]) => k);
}

/* ───────────────────────── people ───────────────────────── */

export type Person = { id: string; name: string; avatar: string | null; roles: string[] };

export const actorName = (id: string | null, people: Record<string, Person>, lang: Lang) =>
  id === null
    ? lang === "en"
      ? "System (automatic)"
      : "النظام (تلقائي)"
    : (people[id]?.name ?? (lang === "en" ? "Former employee" : "موظف غير معروف"));

/* ───────────────────────── period ───────────────────────── */

/** Cairo day → [start, end) ISO instants */
export function cairoDayRange(day: string): [string, string] {
  // Egypt is UTC+2 in winter and UTC+3 in summer: ask Intl for the offset of that day at noon
  const noon = new Date(`${day}T12:00:00Z`);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    timeZoneName: "shortOffset",
  }).formatToParts(noon);
  const off = fmt.find((p) => p.type === "timeZoneName")?.value ?? "GMT+2";
  const m = /GMT([+-]\d+)/.exec(off);
  const h = m ? Number(m[1]) : 2;
  const start = new Date(Date.parse(`${day}T00:00:00Z`) - h * 3600000);
  return [start.toISOString(), new Date(start.getTime() + 86400000).toISOString()];
}

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;

/** The period before [from, to] of the same length; null when the log did not exist then (no fake comparison). */
export function previousPeriod(
  from: string,
  to: string,
  firstLogDay: string | null,
): { from: string; to: string } | null {
  if (!firstLogDay) return null;
  const n = daysBetween(from, to);
  const pFrom = addDays(from, -n);
  const pTo = addDays(from, -1);
  return pFrom >= firstLogDay ? { from: pFrom, to: pTo } : null;
}

/** % change, null when there is nothing to compare with */
export function delta(now: number, before: number | null): number | null {
  if (before === null || before === 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/* ───────────────────────── search text ───────────────────────── */

const AR_FOLD: Array<[RegExp, string]> = [
  [/[أإآا]/g, "ا"],
  [/ى/g, "ي"],
  [/ة/g, "ه"],
  [/[ً-ْ]/g, ""],
];
export const fold = (s: string) =>
  AR_FOLD.reduce((x, [re, to]) => x.replace(re, to), s.toLowerCase().trim());

/** a typed search that looks like a reference / code (R26-00039, RC26-00028, CRP-0073) */
export const looksLikeRef = (s: string) => /^[a-z]{1,4}\d{0,2}-?\d{2,}/i.test(s.trim());
