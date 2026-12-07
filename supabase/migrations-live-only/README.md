# Production-only migrations (kept, never replayed)

Production's migration history (`supabase_migrations.schema_migrations`) has 12 migrations that were applied
without a file in `supabase/migrations/` (21–29 Nov 2026). They are copied here **byte for byte** from production's
own history (`statements[1]`, read-only), named with **production's version** (its apply time), so the repo can
rebuild what production runs. `MD5SUMS` holds the MD5 of each file; it equals production's
`md5(statements[1])` (checked 2026-12-07), and `src/test/ops-safety.test.ts` re-checks the files against it.

How each was recovered:

| Version | Name | Source | What it changes |
|---|---|---|---|
| 20261122004312 | ub_create_pass_sell_unit | production history | guarded text replace in `ops_private.ub_create`: passes `sell_unit` |
| 20261122014034 | amend_refund_request_fix_shape | production history | guarded replace in `ops_private.hb_amend_refund` |
| 20261122014621 | amend_refund_pledge_wording | production history | wording in `ops_private.hb_amend_refund` |
| 20261122021903 | room_noshow_decide_due | production history | due date / way in `hb_room_noshow_decide`, pay date required in `hb_room_noshow_request` |
| 20261122021919 | room_noshow_decide_owes_fix | production history | variable rename `decide_owes` in `hb_room_noshow_decide` |
| 20261122162014 | payables_exclude_supplier_collect | production history | `tr_deposit_room` + `supplier_payables` leave out the planned supplier collection (both later replaced in `migrations/`) |
| 20261122162141 | customer_due_hotel_plans_collect | production history | renames `booking_set_customer_due` → `_base` and adds the wrapper |
| 20261124044733 | add_readonly_group_supplier_settlement | git blob e321708 (`supabase/patches/group_supplier_settlement.sql`, an older version) | group supplier settlement (read-only) |
| 20261124050101 | add_supplier_group_settlements_batch | git blob 4d98533 (`supabase/patches/supplier_group_settlements.sql`, older) | batch view per supplier |
| 20261124050247 | activate_grouped_booking_single_receipt | `supabase/patches/group_single_receipt.sql` (identical) | `ops_private.booking_group_pay_base`: one receipt per payment |
| 20261124050335 | align_supplier_settlement_access_with_profile | git blobs 2f40817 + 5e6203d joined (commit 461571c) | permission alignment of both settlement functions |
| 20261129233614 | strategy_notices | production history | `strat_notices` table, `not_executed` alert, `notify_due`, cron `vx-strategy-notify` |

Rules: never move these into `supabase/migrations/` (the CLI would run them again); never edit them (they are a
record of what production ran). See AGENTS.md «Production database».
