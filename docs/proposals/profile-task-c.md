# Proposal: Profile Task C — photo uploads, study-time tracking, and course mastery (#1514)

Status: proposal only. No code and no migration exist. Nothing here ships until Christian approves it (`CLAUDE.md` rule 3: database tables, RLS policies, storage buckets, and `/privacy` wording require his approval).

## Today

`/profile` (`src/pages/profile.astro`, `src/islands/ProfilePage.tsx`) renders strictly from existing data (`profiles.display_name`, `exam_plans`, local `cueory-progress`, and daily game stats). The avatar and cover camera buttons are disabled "available soon" controls, study-day tracking is a placeholder until study-time data exists, and course mastery shows existing card/game progress without a server-backed quiz/module-test formula.

---

## 1. Photo uploads (profile avatar and cover image)

### Data stored
- Two image object keys per signed-in user: one avatar image (`avatar_path`) and one cover image (`cover_path`).
- Client-side validation and preprocessing before upload: accept `image/jpeg`, `image/png`, `image/webp` only; decode and re-encode to WebP via `<canvas>` to strip EXIF/location metadata; resize/compress (avatar max `512x512`, cover max `1600x400`); enforce max `2 MB` per object (`2,097,152` bytes). No SVG/HTML uploads (eliminates stored XSS via active content).

### Tables & Storage
- Add nullable columns to `public.profiles`:
  - `avatar_path text null check (avatar_path is null or avatar_path = id::text || '/avatar.webp')`
  - `cover_path text null check (cover_path is null or cover_path = id::text || '/cover.webp')`
  - Optional nullable `school text null check (school is null or char_length(school) <= 120)` if Christian wants the nursing-school line enabled alongside Task C.
- Create one private Supabase Storage bucket `profile-media` with `public = false`, `file_size_limit = 2097152`, and `allowed_mime_types = ['image/webp']` (the stored file is always the re-encoded WebP).
- Read URLs: short-lived signed URLs created only for the authenticated owner's session (`createSignedUrl(..., 3600)`), never unauthenticated public URLs.

### RLS & lifecycle
- `public.profiles`: existing owner-only RLS (`auth.uid() = id` for `SELECT`/`UPDATE`), no public read policy added.
- `storage.objects` (`profile-media`): `SELECT`, `INSERT`, `UPDATE`, `DELETE` policies scoped strictly to `bucket_id = 'profile-media' AND (storage.foldername(name))[1] = auth.uid()::text`. The `INSERT` and `UPDATE` policies also require `name in (auth.uid()::text || '/avatar.webp', auth.uid()::text || '/cover.webp')`, so the server allows exactly two objects per account and no other name can be written.
- Uploads always use those two fixed names with `upsert: true`, so a new photo replaces the old object in place and nothing is left behind. The client re-encodes every image to WebP, so the file name never changes with the format. Storage use is therefore capped server-side at `2 × 2 MB = 4 MB` per account, whatever the client does.
- **Download my data** (`/account` export): include `avatar_path` / `cover_path` metadata and signed download links (or omit raw binaries if exporting JSON/CSV, or offer direct image download).
- **Delete my account**: purge `<user_id>/*` in `profile-media` before deleting `auth.users` so no orphaned files remain in storage.

### Proposed `/privacy` wording
> *If you choose to upload a profile picture or cover photo, we keep those image files on your account so your profile shows them across your devices. We strip photo metadata before saving them. Removing a photo or deleting your account deletes the files.*

### $0 cost analysis
- Uses the existing **Supabase Free tier** (`1 GB` file storage, `5 GB` cached/uncached egress). Re-encoding avatars/covers client-side to compressed WebP/JPEG (~`50–250 KB` per user) fits several thousand users cleanly within `1 GB` at **$0/month**, with no third-party CDN or image-processing service.

---

## 2. Study-time tracking (30-minute study-days board)

### Data stored
- One integer counter per `(user_id, study_date)`: `active_seconds` (capped at `86400` per calendar day in the student's local day `YYYY-MM-DD`). No URL history, keystrokes, or granular timestamps beyond daily totals.
- Active heartbeat rules on the client: count only while the tab is visible (`document.visibilityState === 'visible'`) and user interaction occurred within the last `60` seconds; flush deltas every `60` seconds (and on `pagehide` if supported) via RPC.
- Qualifying study day threshold for the profile board: `active_seconds >= 1800` (`30` minutes).

### Tables & RPC
- `public.study_days`:
  - `user_id uuid not null references auth.users(id) on delete cascade`
  - `study_date date not null`
  - `active_seconds integer not null default 0 check (active_seconds >= 0 and active_seconds <= 86400)`
  - `updated_at timestamptz not null default now()`
  - `primary key (user_id, study_date)`
- `public.study_time_budget` (one row per user, server-written only):
  - `user_id uuid primary key references auth.users(id) on delete cascade`
  - `last_credited_at timestamptz not null`
- Server RPC `public.record_study_seconds(p_study_date date, p_delta_seconds integer)`:
  - `security definer`, `set search_path = public`.
  - Requires `auth.uid()` (refuses anonymous callers).
  - Limits `p_study_date` to `[current_date - 1, current_date + 1]` (prevents backdating or forging streaks).
  - Atomic per-user elapsed-time budget: in one transaction, lock the caller's `study_time_budget` row (`insert ... on conflict do nothing`, then `select ... for update`), compute `elapsed = floor(extract(epoch from now() - last_credited_at))`, and credit only `least(p_delta_seconds, 120, elapsed)` seconds (`0` if negative). A user's first call has no budget row yet, so it credits `0` and only starts the clock.
  - Advances `last_credited_at` to `now()` whenever it credits, so the same wall-clock seconds can never be credited twice.
  - Rejected and excess increments: if `p_delta_seconds` is null or `<= 0`, the call rejects it (`0` credited, no upsert). Any excess above `least(120, elapsed)` or above the `86400` daily cap is silently discarded (never queued or carried over), and the RPC returns the integer number of seconds actually credited so the client does not retry discarded time.
  - Upserts `(auth.uid(), p_study_date)` adding the credited seconds, capped at `86400`.
  - Effect: total credited time can never exceed real elapsed server time. Fifteen immediate calls of `120` seconds credit `0` seconds, not 30 minutes, and several visible tabs or devices share one budget instead of each counting the same minute.

### RLS & lifecycle
- Enable RLS on `public.study_days`.
- Owner-only `SELECT` and `DELETE` (`auth.uid() = user_id`). Direct client `INSERT`/`UPDATE` denied so increments go only through `record_study_seconds`.
- Enable RLS on `public.study_time_budget` with no client policies; only `record_study_seconds` reads or writes it.
- `user_id ... on delete cascade` (on both tables) cleans up all rows on account deletion; included as `study_days` CSV/JSON in Download my data.

### Proposed `/privacy` wording
> *While you are signed in and actively studying, we count your daily study minutes so your profile's study-days board stays up to date across your devices. We store only daily minute totals, not a log of every page click. Deleting your account removes these totals.*

### $0 cost analysis
- One compact row per `(user_id, study_date)` (~`48 bytes` + index): 100 active days for 1,000 users is `< 10 MB` inside Supabase Free tier's `500 MB` Postgres limit. Flushing once per minute keeps edge/API requests well within free quotas at **$0/month**.

---

## 3. Course mastery formula and score tracking

### Data stored
- Attempt summaries per course and module: `course_id`, `module_slug`, `kind` (`'quiz'` or `'module_test'`), `score`, `total`, `completed_at`. Never store raw question text or answer keys in user rows.

### Tables
- `public.assessment_attempts`:
  - `id uuid primary key default gen_random_uuid()`
  - `user_id uuid not null references auth.users(id) on delete cascade`
  - `course text not null`
  - `module_slug text not null`
  - `kind text not null check (kind in ('quiz', 'module_test'))`
  - `score integer not null check (score >= 0)`
  - `total integer not null check (total > 0 and score <= total)`
  - `completed_at timestamptz not null default now()`
  - Index on `(user_id, course, completed_at desc)`.

### Mastery formula (transparent, client-computable from user-owned rows)
For each course in `courses`:
- **Objective mastery (`O`, `0..1`):** mean of per-objective scores over every objective id the course's curriculum lists. `adaptive_objective_progress` stores only counters, so each objective's score is computed from its row as `o = right_count / greatest(right_count + wrong_count, 3)`: plain accuracy, except that fewer than 3 answers cannot reach `1`. An objective with no row scores `0`. This replaces the event replay in `src/scripts/unitmastery.ts` for the profile figure only, so it works from server rows on any device.
- **Practice quiz score (`Q`, `0..1`):** the sum, over every module in the course, of the accuracy (`score / total`) of the student's **latest** `quiz` attempt in that module, divided by the total number of modules in the course. A module with no attempt adds `0`.
- **Module test score (`T`, `0..1`):** the sum, over every module in the course, of the accuracy (`score / total`) of the student's **latest** `module_test` attempt in that module, divided by the total number of modules in the course. A module with no attempt adds `0`.
- **Overall course mastery % (`0–100`):**
  - `round(100 * (0.40 * O + 0.25 * Q + 0.35 * T))`
  - Rationale: module tests (`35%`) and adaptive objective mastery (`40%`) carry the primary mastery signal because they reflect cumulative synthesis and recall, while lesson quizzes (`25%`) reward steady practice without letting early retries alone inflate mastery to 100%.

### RLS & lifecycle
- Enable RLS on `public.assessment_attempts`.
- Owner-only `SELECT` and `DELETE` (`auth.uid() = user_id`); no direct `INSERT` or `UPDATE` from the browser.
- Attempts are written only through a `SECURITY DEFINER` RPC (for example `record_assessment_attempt(p_kind, p_ref, p_answers)`) with `search_path = ''` and execute granted to `authenticated` only. It scores the submitted answers on the server against the answer keys, so a student cannot store a score they did not earn, and it rate-limits writes like `record_study_seconds`. Rows are removed on account deletion via `on delete cascade`.
- Exported in Download my data alongside study progress.

### Proposed `/privacy` wording
> *When you complete a lesson quiz or module test while signed in, we save your score and total count so we can compute your course mastery rings. Deleting your account removes these score records.*

### $0 cost analysis
- Computed on the client from already-fetched user-owned rows (`adaptive_objective_progress` + `assessment_attempts`) or a lightweight SQL view—zero background workers, zero AI inference, and negligible storage/egress, staying **$0/month** on Cloudflare Workers + Supabase Free tier.
