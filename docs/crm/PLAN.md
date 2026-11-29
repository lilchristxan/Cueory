# Cueory CRM — plan (DRAFT, waits for Christian)

This is a plan only. Nothing here is built, and `schema-draft.sql` is a draft: it is not a migration and must never be applied without Christian's approval.

# Cueory CRM: plan and foundation (draft for Christian, 2026-11-29)

Nothing here is built or applied. No repo changes, no pushes. Files: this plan, `crm/schema-draft.sql` (draft database), `crm/index.html` + PNGs (rough look only; we polish together in the morning).

## 1. What it shows (five screens, one number each)

| Screen | Focal number | Data source | Exists today? |
| --- | --- | --- | --- |
| **Overview** | Net this month (in minus out), plus 4 small numbers and a 30-day trend | the other four | No |
| **People** | Launch-list signups (total, this week, by source). Accounts later: counts only, by account id (D-163) | Kit API; Supabase counts | Kit form/landing page yes; accounts built on staging |
| **Messages** | New (unread) messages | hello@cueory.app emails, Ko-fi notes, "Flag or comment" reports | Flags inbox exists (`/admin/flags`); email and Ko-fi do not |
| **Money** | In / out / net per month, with signs and words | Ko-fi gifts (in); Cloudflare $5/mo, domain, other (out) | No |
| **Traffic** | Visits this week, top pages, campaign links (`/from/<source>`) | Cloudflare Web Analytics | Beacon installed (CSP mentions it); `/from/<source>` links exist on staging (#1272); Web Analytics counts each address |

Privacy: counts, categories and amounts only. No emails of supporters or signups are stored in the CRM. Ko-fi sends the supporter's name, email and note; we keep the note and an optional display name, drop the email. `/privacy` must be updated before Ko-fi notes are stored (rule 2 lists what we may store). Open question 3.

## 2. How each source gets in at $0 (checked against official docs)

| Source | Method | Verified | Not verified (say so) |
| --- | --- | --- | --- |
| **Ko-fi** | Ko-fi POSTs to a URL you set on its webhooks page: form field `data` holding JSON with `verification_token`, `message_id`, `kofi_transaction_id`, `timestamp`, `type` (Donation, Subscription, Shop Order, Commission), `amount` (string), `currency`, `message`, `is_public`, `from_name`, `email`. Endpoint = one Supabase Edge Function that checks the token (constant-time compare), then calls `crm_ingest_money` / `crm_ingest_message`. | Payload and token: apis.io summary of Ko-fi's docs | Ko-fi has **no signature (HMAC)**, only a shared token in the body, so the token must stay secret. Retries and expected reply code were not documented in what I could reach; ignore duplicates by `kofi_transaction_id` (the draft does). Ko-fi's own page is the authority; check it when building. |
| **Kit** | Scheduled daily pull: `GET https://api.kit.com/v4/subscribers`, header `X-Kit-Api-Key`, `include_total_count=true`, `created_after` filter, cursor paging (max 1000 per page). Store only counts per day. | Kit developer docs (endpoint, auth, filters, paging) | Free-plan access to the API key and rate limits not stated on the page. Check in Kit settings; fallback is a monthly CSV export entered by hand. |
| **Cloudflare Web Analytics** | Daily pull from the GraphQL Analytics API: `POST https://api.cloudflare.com/client/v4/graphql`, token with Account > Account Analytics > Read. The Web Analytics dataset is `rumPageloadEventsAdaptiveGroups` from my memory. | Endpoint, token permission (docs) | **Dataset name and fields for Web Analytics were NOT confirmed in the docs I could reach** (the dataset list had no "rum" entry). Before building, run one test query. If it fails, fallback is a weekly manual number from the Cloudflare dashboard. Also unconfirmed: auto-install of the beacon on Workers sites (it is already in our CSP, so likely set up). |
| **Costs out** | Manual entry form (Phase 2): amount, category, date, note, optional "repeat monthly". Pre-fill the known ones ($5 Workers Paid, domain). | n/a | |
| **Emails to hello@cueory.app** | Phase 2. Cloudflare Email Routing can run an Email Worker on incoming mail, which could POST to a Supabase Edge Function. | Not checked against docs | Needs a docs check and a decision on the hello@ forwarding (D-77 left it undecided). Fallback: a "log a message" form where you paste the key ones. |
| **Site counts** (accounts, flags) | Daily database job reads counts into `metric_daily`. | Supabase scheduled functions use `pg_cron` + `pg_net` with secrets in Vault (docs) | Free-plan availability of pg_cron not stated on that page. Fallback: a Cloudflare Worker cron trigger (`triggers.crons` in wrangler; free-plan count limit not confirmed) or computing counts live on page open. |

Scheduling: the site is static (no server), so pulls run as Supabase Edge Functions on a pg_cron schedule, or as a small separate Cloudflare Worker with a cron trigger. I recommend Supabase: one place, secrets stay out of the repo, and the CRM data lives next to `is_admin()`. Edge Functions: the platform gives them the service key by default (to confirm at build); the Ko-fi function must have JWT checking off, so its only guard is the token.

## 3. Where it lives

Recommended: **`/admin` on the Cueory site**, behind **Cloudflare Access** (decided 2026-11-05, ADMIN-CONSOLE decision 3; not yet set up on the live hostname per SECURITY.md rule 10), plus the existing database check (`is_admin()`: your admin row and two-factor). Two locks: Cloudflare Access gates the page; the database gates the data. The page is static; it calls permission-checked functions (`crm_overview`, `crm_metric_series`, `crm_list_messages`, `crm_list_money`, `crm_money_by_month`; writes `crm_add_money`, `crm_set_message_status`, each writing an audit row). Nothing reaches the browser without `is_admin()`. The CRM tables sit in a private `crm` schema with RLS on and no policies, so even a logged-in student cannot read them.

Alternative: a private artifact dashboard with pasted numbers. Fastest to look at, but no live data and no audit trail; fine as a throwaway preview only.

Touches `needs-christian` paths: database migration (policies), Cloudflare Access (deployment/settings), the Edge Functions' secrets, any GitHub workflow if we schedule from Actions (we avoid that), and the `/privacy` text.

## 4. Build phases

1. **Phase 1, read-only:** schema + Overview, People, Traffic, Money (read) with Kit and Cloudflare daily pulls; Cloudflare Access on `/admin`.
2. **Phase 2:** Ko-fi webhook into Money and Messages; manual cost entry; email messages inbox.
3. **Phase 3:** mark replied, private notes, search, CSV export of money for taxes.

## 5. What Christian does (one action per step, in order)

1. Say "go ahead" on Phase 1 and approve the schema draft (reply in chat).
2. Cloudflare dashboard > Zero Trust > Access > Applications > add self-hosted app for `cueory.app/admin` > policy "Allow" with only your business Gmail. You should see the app listed as active. (Claude gives exact clicks.)
3. Cloudflare > My Profile > API Tokens > Create Token > Custom: Account, Account Analytics, Read. Copy it once into the secret box Claude points you to (never into chat).
4. Kit > Settings > Developer > copy your API key into the same secret box (menu names to confirm when we do it).
5. Supabase `cueory-staging` > SQL editor > paste the migration Claude gives you > Run (then the same on `cueory-prod` later).
6. Ko-fi (Phase 2) > Settings > Webhooks > paste the webhook URL Claude gives you and copy the verification token into the secret box.
7. Open the pull request labeled `needs-christian` and merge it into `staging` after checks pass.

## 6. Open questions

1. Is $0 held? Yes by design: Supabase free, Cloudflare Access free (50 users), Workers/Edge Functions free tiers. No new paid service.
2. Do you want Ko-fi supporter names stored at all, or only amount + note?
3. May I update `/privacy` to say supporter messages and notes are kept in the owner-only admin?
4. What do you do with hello@cueory.app mail today (D-77 undecided)? That decides how email reaches the inbox.
5. Audit-log 2-year prune vs append-only trigger: needs one design choice (flagged at the bottom of the SQL).
6. Which real costs besides $5 Workers and the domain should be pre-filled?
