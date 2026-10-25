<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Phase 1 architecture
- Use the generated typed Supabase SDK for authentication and the new access foundation; legacy fetch data helpers remain only for quarantined modules to avoid duplicate session ownership.
- Keep the protected workspace under the client-only `_authenticated` layout; every server function independently authorizes the caller, because route protection is not an API security boundary.
- Store roles/grants separately from profiles; keep privileged database helpers in `access_private` behind public invoker wrappers to prevent public API exposure.
- Preserve legacy modules and records but deny legacy data/function access until their approved phase restores safe projections and permissions; old roles never authorize the new workspace.
- Load the admin client only within an authenticated, permission-checked server handler; secrets must not enter browser code or audit records.
- Explicitly appointed CEO access uses audited role assignments and concrete grants; the database approval exception is scoped to the verified account UUID plus both leadership roles, never to a browser value or email-only match, to prevent unintended elevation.

## Phase 2 architecture (master data)
- New master-data tables live beside the quarantined legacy ones; never reuse `clients`/`hotels`/`bank_accounts` for new work.
- Screens talk to Supabase directly with the typed browser client; RLS and `md_private` triggers are the security boundary (codes, actors, audit, duplicate keys). Keep business rules in the database, mirror them in zod only for UX.
- Party/hotel codes are trigger-generated: always insert with `code: ''` and never offer code edits.
- No hard deletes: deactivate/archive. Add new tables to the `md_stamp`/`md_audit` trigger pattern.
