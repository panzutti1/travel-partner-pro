# Hotel contract intake preview

Open **Corporate (B2B) → استيراد عقد PDF** as a user with `corporate.manage`. Enter a public Drive file link or upload the PDF. Select a source hotel, explicitly confirm a Valley X hotel, and map each source room and meal to the internal and/or Corporate records. Current internal prices are shown as overlapping season candidates with their scope, dates and any daily-override flag. They are not booking quotes. All proposed prices require an approved pricing rule.

## Deployment to a test environment

Apply the included staging migration and deploy the `hotel-contract-preview` Supabase Edge Function before opening the UI. The function validates the signed-in user and corporate permission, and uses the user's RLS context. No service role is needed. No job is scheduled. Test both upload and the public Drive link in the target runtime.

## Acceptance evidence from the supplied PDF

The real document contains 13 hotels, not 12. Page 8 lists Aqua Park, Aqua Blu, and Aqua Vista. The parser was exercised locally against positioned text produced by the bundled PDF.js reader. The original supplier PDF and extracted dataset are not committed.

| PDF page | Hotels |
| --- | --- |
| 2 | White Beach |
| 3 | Blu Spa |
| 4 | Dana Beach |
| 5 | Citadel |
| 6 | Palace |
| 7 | Beach Albatros |
| 8 | Aqua Park, Aqua Blu, Aqua Vista |
| 9 | Makadi |
| 10 | Water Valley |
| 11 | Jungle Aqua Park |
| 12 | Alf Leila Wa Leila |

The run found 311 price periods, 11 commission statements and 26 gala amounts. It flagged 85 child or occupancy clauses for scope review. It retained two explicit room-specific child rules, for Jungle Aqua Park Bungalow PV and Water Valley Premium Family Suite. Child and occupancy clauses are evidence for review, not executable pricing rules.

White Beach STD PV matched EGP 11,500 for 21–24 December 2026, 4–21 January 2027 and 6 February–8 March 2027. The holiday band matched EGP 19,000 for 25 December–3 January. Page 8's similarly named room rows remained separate. Gala prices have separate evidence marked non-commissionable.

The staging migration was exercised inside a rolled-back transaction. Repeated inserts returned one batch, anonymous staging grants were absent, and authenticated callers had no batch update grant. No rate or reservation writes were made. The public Drive probe failed to resolve the download host from the local sandbox. Target Edge deployment, real Drive access there, and browser interaction still require verification.

## After approval

Validate the cost, internal sell and B2B pricing formulas, then add a scheduled reader, rule application and a transactionally applied change set with before/after audit. Do not archive missing rows based solely on a new file, and do not modify confirmed bookings. Use the same explicit mapping and evidence model.
