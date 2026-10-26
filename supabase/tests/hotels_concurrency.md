# Hotel allotment — last-room race (parallel sessions)

Same method as `phase4_concurrency.md`: `pg_cron` jobs, each one a separate database session signed in
as a test **sales** user (no overbooking right). In a single statement, each job creates a reservation
and adds 1 DBL for 2026-12-01 to a hotel whose allotment for that night is **1 room**.

Run 2026-10-26:

| Item | Result |
|---|---|
| Parallel jobs | 6 (all started within 0.2 s); 12 attempts in total |
| Succeeded | **1** |
| Rejected | 11 — `لا توجد غرف متاحة كافية: DBL ليلة 2026-12-01 (المتاح 0، المطلوب 1)` |
| Stays on the hotel | **1** |
| Reservations left by failed attempts | **0** (create + add-stay run in one transaction) |

How it holds: `take_allotment` locks the night's allotment rows (`FOR UPDATE`, stable order) before
counting what is already booked. The second session waits, then counts the first one's committed
room and is refused. The fixture was deleted afterwards and the counters were reset.
