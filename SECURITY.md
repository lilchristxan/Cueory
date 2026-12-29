# Security

## Reporting a problem

If you find a security or privacy problem in Cueory, please use GitHub's private **Report a vulnerability** form
(this repository's **Security and quality** tab), or email **hello@cueory.app**. Please don't open a public issue. We
aim to reply within 7 days.

## Rules every change must follow

1. **Row-level security on every table.** No table is created without RLS enabled and explicit policies.
2. **Protected data stays on the server.** Answer keys, correct choices, reserved checks, reviewer results and admin
   data never reach the browser except through permission-checked RPC functions (`security definer`, fixed
   `search_path`, explicit `auth.uid()` and role checks). They are never committed to a public repository.
3. **No secrets in code, commits or chat.** Secrets live only in GitHub Actions secrets, Cloudflare settings and
   Supabase settings. The browser only ever gets public keys (for example Supabase's *publishable* key). CI scans every
   commit with gitleaks.
4. **Strict headers.** Every page has a content security policy (hash-based, no `unsafe-inline`/`unsafe-eval`; the one
   allowance is `'wasm-unsafe-eval'`, which lets site search compile WebAssembly only (D-49); forms may post only to our
   own site and our newsletter provider), `frame-ancestors 'none'`, HSTS, `nosniff`, a strict
   referrer policy and a locked-down permissions policy. See `public/_headers` and `astro.config.mjs`. The full policy
   is sent as an HTTP header as well as Astro's `<meta>`: the build copies it, with every page's hashes, into
   `dist/_headers` (`src/security/cspheader.ts`, issue #746).
5. **Validate input everywhere**, on the server as well as in the browser.
6. **Rate limits** on sign-in, sign-up and every form. Sign-in and sign-up use Supabase Auth's default rate limits,
   kept on purpose (D-111). Our own database functions limit each person inside the database: answer checks
   (`check_answer`), reports (`submit_flag`), study events (`record_study_events`) and display-name changes
   (`update_display_name`). `daily_puzzle` is the one function signed-out visitors may call, and it can't count them:
   there is no account, and we don't keep visitors' IP addresses. It only reads, and gives one small puzzle at a time,
   only for a date that is today somewhere. The newsletter form relies on Kit's own abuse protection and double opt-in.
   The admin functions have no limit yet (see [the admin console plan](docs/ADMIN-CONSOLE.md)).
7. **Automated checks stay on:** Dependabot alerts and updates, code scanning, secret scanning, and CI on every pull
   request. The repository is public (D-75), so GitHub's CodeQL and secret scanning with push protection run for
   free, and Semgrep Community Edition and gitleaks keep running in CI as a second layer.
   - **Public means visible to anyone:** never commit secrets, real answer keys, unreleased content or personal data.
     Real content lives in Christian's private content store and the database.
   - **Outside pull requests never merge themselves:** the staging auto-merge skips pull requests from forks, and
     only Christian merges into `main`.
8. **Two-factor authentication** is required on the admin account and on every account that controls the business
   (GitHub, Cloudflare, Kit, Google, and from Task 2 Supabase and Resend). For the site's admin account the database
   enforces it: `is_admin()` needs an `aal2` session and a currently verified authenticator factor, so admin
   functions refuse a session without two-factor.
9. **Business accounts use Christian's business Gmail**, never an address on `cueory.app`, so a domain or email
   problem can't lock him out. Email DNS records (MX, SPF, DKIM, DMARC) are never changed without asking him.
10. **Locked staging.** The staging site (and every preview) is behind Cloudflare Access, limited to Christian's email.
    Every admin action is checked in the database (`is_admin()` inside each admin function). Cloudflare Access in
    front of `/admin` on the live site is decided (docs/ADMIN-CONSOLE.md, decision 3, 2026-11-05) but not set up yet;
    it must be in place before any admin page is public.
11. **Review.** Codex reviews every pull request. Christian approves anything touching auth, database policies,
    payments, workflows, deployment or secrets. Nobody merges their own pull request into `main`.

## Backups — setup pending

A nightly encrypted production database backup is **planned, not yet verified as operational**.
The proposed workflow is in `.github/workflows/prod-backup.yml` on `staging` but is not present on the
default `main` branch. GitHub's scheduled workflows run from the default branch, so the draft
does not currently provide a scheduled production backup.

Before relying on backups or storing student records, verify that the founder-approved workflow
is installed on `main`, an encrypted off-site upload has completed, and a controlled restore
has succeeded. See [the backup proposal](docs/BACKUPS.md) and [operations](docs/OPERATIONS.md).
