status: in review (draft PR into staging, labeled needs-christian; staging is frozen, so nothing merges until he says so).

Flag or comment is now a modal dialog (dimmed page, X top right, send icon bottom right, focus in the textbox, focus returns to the flag). Every flag records the exact page address (origin + path + plain #anchor; query and sign-in fragments are stripped) and a short, listed set of device details read on the student's own device when the form opens (to list them) and sent only when the student sends. A collapsed "What we send" list shows the actual values first.

Needs Christian's hands:
1. Approve the privacy change (/privacy now says flags store the page address and device details) and the new database migration `supabase/migrations/20261205090000_flag_page_context.sql` (new columns `page_url`, `context` on `flags`; new functions `submit_flag_with_context`, `my_flag_details`, `admin_flag_details`; no existing function changed). The migration is NOT applied anywhere. Apply to staging before this page goes live; until then the page falls back to plain `submit_flag` and the extra details are simply not stored.
2. The "Effective 19 November 2026" date on /privacy is unchanged; bump it if you want the change dated.

Export-my-data now includes them (`my_flag_details`, merged into each report; JSON and reports.csv). If `my_flag_details` is missing (migration not applied yet) the export still works and writes null page address and details; any other error refuses the export. On a phone, the dialog is a top-layer modal (above the board's bottom dock) and its height follows the visual viewport (FlagForm sets `--flag-visible-height`), so the send icon stays above an on-screen keyboard; check on a real iPhone. The report form loads on first open (`FlagBody.tsx`), so the flag button on every page stays within the page budgets. The migration was renamed from 20261201030000 to 20261205090000 so it sorts after `20261202090000_crm_stats_sponsor_kit`. Not done (follow-up): show page address and device details in the /admin/flags inbox (uses `admin_flag_details`). The database tests (`supabase/tests/database/*`) could not be run here (no Supabase/Postgres test stack); locked_by_default_test.sql's allow-list was extended for the three new functions.

Founder does by hand (after he approves and this merges into staging; nothing here is automatic):
1. Confirm cueory-staging has every migration through `20261202090000_crm_stats_sponsor_kit`.
2. Open `supabase/migrations/20261205090000_flag_page_context.sql`, copy the whole file, paste it into the Supabase SQL Editor for cueory-staging and run it once. It cannot be run twice (the second run fails at the new columns). Its header lists the exact undo statements.
3. On staging, send a flag while signed in, then export your data and check the page address and the device details appear.
4. Check that a magic-link return page sends a clean address (no token or code in the page address under "What we send").
5. On a real iPhone, check the send button stays above the keyboard.
6. Production only after his separate approval.

decision: D-pending: update CLAUDE.md rule 2 (Privacy) so the list of what we store also says: "when a student sends a flag or comment, the comment, the exact page address (no query string or sign-in data) and a short list of device details (app version, time and time zone, browser, operating system, device type, window and screen size, pixel ratio, theme, reduced motion, text size, language, online and signed-in status), kept with the flag, shown to the student before sending, and deleted with the account." Christian to approve; this PR does not edit CLAUDE.md.
