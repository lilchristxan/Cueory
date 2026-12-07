-- Adaptive progress (docs/design/adaptive-account-data.md, D-pending "progress storage").
--
-- What a signed-in student has shown on the adaptive module path, keyed to curriculum draft 4 ids
-- (content/curriculum/blocks-v4.csv and objectives-pilot-v4.csv): a module like 'M05', a lesson block like 'M05-L02',
-- an objective like 'M05-L02-O01'. Three small tables, each holding only study progress (CLAUDE.md rule 2):
--   adaptive_block_progress     one row per student and lesson block: the stage reached, whether they chose to go deeper,
--                               and when they last worked on it (src/islands/adaptive-learning/module-path.ts, course-guide.ts).
--   adaptive_objective_progress one row per student and objective: right and wrong counts, whether the last answer was
--                               right, and when (the same shape as the saved concept progress in progress.ts).
--   adaptive_study_days         one row per student and day studied, which is all the streak and daily goal need
--                               (momentum.ts streak(): a list of days).
-- No question text, answer, rationale, typed response, device or navigation history is kept: ids, counts and dates only.
--
-- Retention: kept until the student resets it (deletes their own rows) or deletes their account (on delete cascade;
-- delete_my_account removes auth.users, so these go in the same transaction). Export-my-data reads all three.
-- Each student reads, writes and deletes only their own rows; signed-out visitors get nothing; the service role is for
-- export and admin work only. Grants, row-level security and policies are all in this file together (D-73).
-- Nothing here is applied to any hosted project until Christian approves it.

-- ---------------------------------------------------------------- adaptive_block_progress

create table public.adaptive_block_progress (
  id uuid primary key default gen_random_uuid(),
  -- Filled in with the signed-in student; a student can only write rows for themselves (the policies check it).
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A draft 4 lesson block id: 'M05-L02', 'MH1-L02', 'MM1-L03', 'X1-L01' (scripts/check-curriculum.mjs BLOCK_ID_REGEX).
  block_id text not null constraint adaptive_block_progress_block_id
    check (block_id ~ '^(M[0-9]{2}|MH[0-9]|MM[0-9]|X1)-L[0-9]{2}$'),
  -- The module the block belongs to ('M05'), worked out from block_id so the two can never disagree.
  module_id text generated always as (substring(block_id from '^(.+)-L[0-9]{2}$')) stored,
  -- The stage reached: the Stage type in module-path.ts.
  stage text not null constraint adaptive_block_progress_stage
    check (stage in ('input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete')),
  -- The student's own choice to go on to analysis and evaluation (ModuleProgress.wantsDeeper).
  wants_deeper boolean not null default false,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint adaptive_block_progress_once unique (user_id, block_id)
);

-- A student's whole course picture is one read by owner (the unique index serves it); one module's blocks is the
-- same owner plus the module.
create index adaptive_block_progress_module_idx on public.adaptive_block_progress (user_id, module_id);

comment on table public.adaptive_block_progress is
  'Stage reached per lesson block (curriculum draft 4 ids), kept until the student resets it or deletes their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- adaptive_objective_progress

create table public.adaptive_objective_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A draft 4 objective id: 'M05-L02-O01'.
  objective_id text not null constraint adaptive_objective_progress_objective_id
    check (objective_id ~ '^(M[0-9]{2}|MH[0-9]|MM[0-9]|X1)-L[0-9]{2}-O[0-9]{2}$'),
  -- The lesson block the objective belongs to, worked out from objective_id.
  block_id text generated always as (substring(objective_id from '^(.+)-O[0-9]{2}$')) stored,
  right_count integer not null default 0 constraint adaptive_objective_progress_right check (right_count between 0 and 1000000),
  wrong_count integer not null default 0 constraint adaptive_objective_progress_wrong check (wrong_count between 0 and 1000000),
  -- Whether the most recent answer was right; a row always has at least one answer of the kind it names.
  last_correct boolean not null,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint adaptive_objective_progress_once unique (user_id, objective_id),
  constraint adaptive_objective_progress_last_matches
    check ((last_correct and right_count > 0) or (not last_correct and wrong_count > 0))
);

-- One lesson's objectives for one student.
create index adaptive_objective_progress_block_idx on public.adaptive_objective_progress (user_id, block_id);

comment on table public.adaptive_objective_progress is
  'Right and wrong counts per objective (curriculum draft 4 ids), kept until the student resets it or deletes their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- adaptive_study_days

create table public.adaptive_study_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A calendar day as the student's device counts it.
  day date not null,
  created_at timestamptz not null default now(),
  constraint adaptive_study_days_once unique (user_id, day)
);

comment on table public.adaptive_study_days is
  'The days a student studied, for the streak and daily goal, kept until the student resets it or deletes their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- rules the database checks on every write

-- Shapes that depend on today's date or on a count can't be plain check constraints, so one trigger per table checks
-- them. The student's day can be a day ahead of or behind the database's clock, so each date rule has two days of slack.
create function public.adaptive_block_progress_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.last_activity_at > now() + interval '2 days' then
    raise exception 'the last activity cannot be in the future' using errcode = '23514';
  end if;
  -- A course has a few hundred lesson blocks, not thousands. Only a genuinely new block counts, so an upsert of a block
  -- the student already has stays allowed at the cap. The lock is per student, so two inserts at once can't both pass.
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('adaptive_block_progress:' || new.user_id::text, 0));
    if not exists (select 1 from public.adaptive_block_progress p where p.user_id = new.user_id and p.block_id = new.block_id)
       and (select count(*) from public.adaptive_block_progress p where p.user_id = new.user_id) >= 500 then
      raise exception 'no more than 500 lesson blocks' using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

create trigger adaptive_block_progress_guard
  before insert or update on public.adaptive_block_progress
  for each row execute function public.adaptive_block_progress_guard();

create function public.adaptive_objective_progress_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.last_activity_at > now() + interval '2 days' then
    raise exception 'the last activity cannot be in the future' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('adaptive_objective_progress:' || new.user_id::text, 0));
    if not exists (select 1 from public.adaptive_objective_progress p where p.user_id = new.user_id and p.objective_id = new.objective_id)
       and (select count(*) from public.adaptive_objective_progress p where p.user_id = new.user_id) >= 3000 then
      raise exception 'no more than 3000 objectives' using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

create trigger adaptive_objective_progress_guard
  before insert or update on public.adaptive_objective_progress
  for each row execute function public.adaptive_objective_progress_guard();

-- A study day is a real recent day: at most two days ahead, and no more than ten years back (streak() looks back
-- 3650 days). That window also caps how many rows one student can have.
create function public.adaptive_study_days_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.day > current_date + 2 then
    raise exception 'a study day cannot be in the future' using errcode = '23514';
  end if;
  if new.day < current_date - 3650 then
    raise exception 'a study day is too long ago to keep' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger adaptive_study_days_guard
  before insert or update on public.adaptive_study_days
  for each row execute function public.adaptive_study_days_guard();

-- Nobody calls these directly (D-73).
revoke execute on function public.adaptive_block_progress_guard() from public, anon, authenticated;
revoke execute on function public.adaptive_objective_progress_guard() from public, anon, authenticated;
revoke execute on function public.adaptive_study_days_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------- who may do what

-- A student reads their own rows, adds rows, changes the progress columns (never which student or which id), and
-- deletes their own rows: that is "reset my adaptive progress". Signed-out visitors get nothing. The service role is
-- for export and admin work; there is no admin policy, because nothing here is read by an admin screen.
grant select on table public.adaptive_block_progress to authenticated;
grant insert (user_id, block_id, stage, wants_deeper, last_activity_at) on table public.adaptive_block_progress to authenticated;
grant update (stage, wants_deeper, last_activity_at) on table public.adaptive_block_progress to authenticated;
grant delete on table public.adaptive_block_progress to authenticated;
grant select, insert, update, delete on table public.adaptive_block_progress to service_role;

grant select on table public.adaptive_objective_progress to authenticated;
grant insert (user_id, objective_id, right_count, wrong_count, last_correct, last_activity_at) on table public.adaptive_objective_progress to authenticated;
grant update (right_count, wrong_count, last_correct, last_activity_at) on table public.adaptive_objective_progress to authenticated;
grant delete on table public.adaptive_objective_progress to authenticated;
grant select, insert, update, delete on table public.adaptive_objective_progress to service_role;

grant select on table public.adaptive_study_days to authenticated;
grant insert (user_id, day) on table public.adaptive_study_days to authenticated;
grant delete on table public.adaptive_study_days to authenticated;
grant select, insert, update, delete on table public.adaptive_study_days to service_role;

alter table public.adaptive_block_progress enable row level security;
alter table public.adaptive_objective_progress enable row level security;
alter table public.adaptive_study_days enable row level security;

-- The same opt-in two-factor rule as every other student table (20261104170500_enforce_opt_in_mfa.sql).
create policy "opt-in MFA required for adaptive_block_progress" on public.adaptive_block_progress
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));

create policy "opt-in MFA required for adaptive_objective_progress" on public.adaptive_objective_progress
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));

create policy "opt-in MFA required for adaptive_study_days" on public.adaptive_study_days
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));

create policy "students read their own block progress"
  on public.adaptive_block_progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own block progress"
  on public.adaptive_block_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "students change their own block progress"
  on public.adaptive_block_progress for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "students delete their own block progress"
  on public.adaptive_block_progress for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "students read their own objective progress"
  on public.adaptive_objective_progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own objective progress"
  on public.adaptive_objective_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "students change their own objective progress"
  on public.adaptive_objective_progress for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "students delete their own objective progress"
  on public.adaptive_objective_progress for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "students read their own study days"
  on public.adaptive_study_days for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own study days"
  on public.adaptive_study_days for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "students delete their own study days"
  on public.adaptive_study_days for delete to authenticated
  using ((select auth.uid()) = user_id);
