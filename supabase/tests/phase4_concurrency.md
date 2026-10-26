# Phase 4 — concurrency test (parallel database sessions)

The rollback-only test (`phase4_finance.sql`) runs in one session, so it cannot prove behaviour
under simultaneous requests. This test uses `pg_cron` (already installed) to start several jobs
in the same second. Each job is its own database session that signs in as a test finance user
(`request.jwt.claim.sub`), switches to the `authenticated` role and calls the public RPC exactly
as the app does. Jobs repeat every second until they are unscheduled. Because every request uses
a fixed idempotency key, repeats are harmless, and they also test retries.

Fixture (committed, then removed): a finance test user, a customer, a hotel, a cashbox and a
reservation with one line due **1,000 EGP**.

## Run 2026-10-26, round 1 (before the fix)

| Scenario | Parallel jobs | Expected | Result |
|---|---|---|---|
| A — the same receipt (same key) submitted 5× at once | 5 | 1 document | **1 document** ✅ |
| B — 5 different receipts of 400, each allocated to the 1,000 reservation | 5 | 2 succeed (800), 3 rejected | **2 succeeded, 3 rejected** ✅ |
| C+D — 3 refunds of 100 and 2 allocations of the same 100 credit | 5 | only one use of the 100 | **a refund AND an allocation both succeeded** ❌ |

Round 1 found a real logic bug. Refunds draw on the customer's shared unallocated credit, but an
allocation only checked the document's own remainder, so the same 100 could be both refunded and
allocated. Any sequence of calls would hit it, not only concurrent ones. Reconciliation
(`customer_credit_not_negative`) flagged it immediately.

Fix: `20261026002135_phase4g_allocation_uses_shared_credit.sql`. An allocation must now also fit
inside the party's pool (customer credit / supplier advance). This runs under the same party lock
that refunds take.

## Run 2026-10-26, round 2 (after the fix, fresh customer/account)

All jobs of a wave started within ~30 ms of each other and kept retrying for 3–6 seconds.

| Scenario | Runs (ok / rejected) | Final state | Verdict |
|---|---|---|---|
| A2 — same receipt 5× at once (key reused) | 30 / 0 | 1 document | ✅ no duplicates |
| B2 — 5 receipts × 400 allocated to a 1,000 reservation | 12 / 18 | 2 receipts, 800 allocated | ✅ no over-allocation |
| C2 — 3 refunds × 100 against credit 100 | 3 / 6 | 1 refund | ✅ |
| D2 — 2 allocations of that same 100 | 0 / 6 | 0 allocations (credit already refunded) | ✅ no double use |
| E2 — 3 supplier payments × 400 from a cashbox holding 900 | 6 / 3 | 2 payments; cashbox 900 − 100 − 800 = **0** | ✅ never negative |

Final customer credit was 0.00 and the cashbox balance was 0.00. After the run the fixture was
deleted (guards disabled only inside that cleanup transaction), and the numbering counters were
reset.

## How to repeat

1. Create the fixture as the table owner: a test user with the `finance` role, a customer, a hotel
   and accommodation, a cashbox, and a reservation with one 1,000 line in `pending_confirmation`.
2. `cron.schedule('<name>', '1 seconds', $$SELECT set_config('request.jwt.claim.sub','<user>',false); SET ROLE authenticated; SELECT public.fin_...;$$)`
   for each parallel request, then `cron.unschedule` after a few seconds.
3. Read `cron.job_run_details` (status, start_time) and assert the final state, then run `fin_reconcile()`.
4. Remove the fixture.
