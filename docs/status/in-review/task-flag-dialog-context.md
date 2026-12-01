status: in review (draft PR into staging, labeled needs-christian; staging is frozen, so nothing merges until he says so).

Flag or comment is now a modal dialog (dimmed page, X top right, send icon bottom right, focus in the textbox, focus returns to the flag). Every flag records the exact page address (origin + path + plain #anchor; query and sign-in fragments are stripped) and a short, listed set of device details collected only when the student sends. A collapsed "What we send" list shows the actual values first.

Needs Christian's hands:
1. Approve the privacy change (/privacy now says flags store the page address and device details) and the new database migration `supabase/migrations/20261201030000_flag_page_context.sql` (new columns `page_url`, `context` on `flags`; new functions `submit_flag_with_context`, `my_flag_details`, `admin_flag_details`; no existing function changed). The migration is NOT applied anywhere. Apply to staging before this page goes live; until then the page falls back to plain `submit_flag` and the extra details are simply not stored.
2. The "Effective 19 November 2026" date on /privacy is unchanged; bump it if you want the change dated.

Not done (follow-ups): show page address and device details in the /admin/flags inbox (uses `admin_flag_details`), and include them in export-my-data (uses `my_flag_details`). The database tests (`supabase/tests/database/*`) could not be run here (no Supabase/Postgres test stack); locked_by_default_test.sql's allow-list was extended for the three new functions.

decision: D-pending: update CLAUDE.md rule 2 (Privacy) so the list of what we store also says: "when a student sends a flag, the exact page address (no query string or sign-in data) and a short list of device details (app version, time and time zone, browser, operating system, device type, window and screen size, pixel ratio, theme, reduced motion, text size, language, online and signed-in status), kept with the flag, shown to the student before sending, and deleted with the account." Christian to approve; this PR does not edit CLAUDE.md.
