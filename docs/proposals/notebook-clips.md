# Proposal: keeping notebooks, pages and saved clips (for Christian's approval)

Status: approved by Christian on 2026-12-18 ("i approve the notebook database"). Built in
`supabase/migrations/20261218090000_notebooks_pages_clips.sql` and `src/islands/notebook/notebookstore.ts`.

## Today

The Notebook keeps nothing. Pages live in the open tab; `notebookstore.ts` is a stub (`persists: false`). The Notes side
panel and "Save to notes" work only for signed-in students and edit those in-tab pages, so a saved clip is lost when the
tab closes. This proposal is what makes saves last.

## What it stores

Only study notes the student wrote or clipped, tied to their account. No answer keys, no real questions, no third-party
text beyond what the student selected from Cueory's own study pages, no personal data beyond the account id.

## Tables (all in `public`, all with row-level security on)

`notebooks`: one row per notebook.
- `id uuid primary key`, `user_id uuid not null references auth.users on delete cascade`
- `kind text not null check (kind in ('course','lab','custom'))`
- `course_id text null` (for example `fundamentals`, `med-surg-1`; set when `kind = 'course'`)
- `title text not null`, `created_at`, `updated_at`
- Defaults: each student gets a course notebook per course and one `lab` notebook titled "Saved from anatomy lab", created
  on first use (not by a trigger on sign-up, so no auth schema change). Unique on `(user_id, kind, course_id)` for
  `course` and `lab`.

`pages`: one row per notebook page (one level of child pages, as the editor already enforces).
- `id uuid primary key`, `user_id uuid not null references auth.users on delete cascade`
- `notebook_id uuid not null references notebooks on delete cascade`
- `parent_id uuid null references pages` (a check keeps it to one level), `title text not null`
- `doc jsonb not null` (the editor's JSON), `trashed_at timestamptz null`, `created_at`, `updated_at`
- Size limit on `doc` (for example 1 MB) enforced by a check.

`clips`: one row per saved piece, kept as provenance so a page can say where text came from and a clip can be found again.
- `id uuid primary key`, `user_id uuid not null references auth.users on delete cascade`
- `page_id uuid not null references pages on delete cascade`
- `kind text not null check (kind in ('text','image'))`
- `text_content text null` (limit 5,000 characters, matching the app), `image_path text null` (a path on cueory.app only)
- `source_path text not null` (for example `/learn/study-skills/cards`), `source_title text not null`
- `created_at`
- Lab bookmarks: `source_path` under `/anatomy` routes to the `lab` notebook by default. A later pull request can add a
  `structure_id text null` column once the anatomy lab's bookmark model is agreed.

Indexes: `(user_id, notebook_id)`, `(user_id, page_id)`, `(page_id, created_at)`.

## Row-level security

Every table: RLS enabled, no policy for `anon`. For `authenticated`, one policy per command, each `using` and
`with check` `user_id = (select auth.uid())`. Child rows also check ownership of the parent, for example a `pages` insert
requires `exists (select 1 from notebooks n where n.id = notebook_id and n.user_id = (select auth.uid()))`. No student can
read, write or move another student's rows. No answer keys or admin data are involved, so no extra RPC is needed for
reads; writes go through the existing client with these policies, or through small `security invoker` functions if you
prefer the repository's RPC-only rule (`save_page`, `save_clip`), which is the recommended route.

## Account rules it must meet

- Delete-my-account: `on delete cascade` from `auth.users` removes all three tables' rows.
- Export-my-data: the export function adds notebooks, pages and clips to the JSON it already builds.
- Privacy page: one sentence to add, "your notes and the text and pictures you save from study pages".
- Free tier: text only, capped sizes; pictures are links to Cueory's own files, never uploads, so no Storage use.

## Rollout

1. Approve this design (or change it).
2. One pull request with the migration (staging project first), the store implementation behind `notebookstore.ts`, and
   tests that prove RLS (a second test user cannot read or write the first user's rows).
3. Turn `persists` on. The panel and "Save to notes" need no change.
