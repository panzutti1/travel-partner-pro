# Phase 2 — master data: implementation and verification

## Design decisions
- **One party file per entity.** `parties.is_customer` / `is_supplier` + `supplier_types` (`hotel`, `transport`, `agency`, `other`). The Excel "DR" column (buying rooms through another agency) is modelled as an agency supplier; customer and supplier balances stay separate in the finance phases.
- **Hotels are a directory** (`accommodations`), separate from the supplier account that is paid. `supplier_party_id` optionally links the hotel's own account; buying through an agency is chosen per booking line in Phase 3. `contract_mode` = `contracted` | `on_request` (on-request hotels go through the contracting team's pricing request in Phase 3).
- **Codes:** party code = category prefix + counter (`TA-0001`), generated under a row lock; hotel code `H-0001`. Both immutable. Category prefix/next number are editable in settings and affect new codes only.
- **Duplicates:** unique `name_key` (trimmed, spaces collapsed, lower-case, أ/إ/آ→ا، ة→ه، ى→ي) on parties, hotels, cash accounts and reference names; the form also shows similar existing names while typing.
- **No deletes:** API roles have no DELETE privilege; records are set inactive/archived and keep their history.
- **Audit:** every insert/update writes `audit_log` (`md_insert`/`md_update`, actor, before/after of changed fields).
- **Legacy tables untouched:** `clients`, `hotels`, `hotel_rates`, `bank_accounts` etc. remain quarantined.

## Permissions
| Permission | Granted to |
|---|---|
| `customers.view` | sales, general manager, operations, finance, viewer, system administrator |
| `customers.create/edit` | sales, system administrator |
| `suppliers.view` | purchasing, general manager, operations, finance, viewer, system administrator |
| `suppliers.create/edit` | purchasing, system administrator |
| `hotels.manage` (new) | purchasing, system administrator |
| `cash_accounts.view` (new) | finance, general manager, system administrator |
| `cash_accounts.manage` (new) | finance, system administrator |
| `settings.edit` (reference data) | system administrator |

A party that is both customer and supplier can only be edited by someone holding both edit rights. Hotel directory and reference lists are readable by every active workspace user (no prices or bank details in them).

## Seeded reference data
Currencies EGP, USD · room types DBL, TBL, SGL, FAM · payment methods (cash, bank transfer, bank deposit, Vodafone Cash, InstaPay, Visa, cash collected at hotel) · categories TA (tourism companies), IND (individuals), CRP (institutions), HTL (hotels), TRN (transport). Destinations, vehicle types, cash accounts, customers, suppliers and hotels are **not** seeded — entered by the company.

## Verification
- `supabase/tests/phase2_master_data.sql`: 35/35 passed on the live database (rolled back), covering role visibility, create/edit rights per side, dual-role parties, code generation and immutability, Arabic duplicate detection, delete block, actor spoofing, hotel–supplier link rules, cash-account isolation, search (Arabic spelling, phone digits, type filter, paging, wildcard escaping), audit content and anonymous denial. Currency lock verified separately.
- `supabase/tests/phase1.sql` still applies (Phase 1 rules unchanged).
- Supabase security advisor: no new findings (only leaked-password protection, deferred).
- **Not run here:** TypeScript, lint, vitest, production build — npm registry unreachable from the agent environment. New files were syntax-checked with the TypeScript parser only.
