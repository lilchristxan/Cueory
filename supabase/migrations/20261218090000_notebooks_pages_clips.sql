-- Notebooks, pages and saved clips (docs/proposals/notebook-clips.md, approved by Christian on 2026-12-18).
--
-- What a signed-in student writes in the Notebook, and what they save into it from Cueory's own study pages, kept with
-- their account so it is there on any device. Three tables, each holding only the student's own notes (CLAUDE.md rule 2):
--   notebooks  one row per notebook: one per course and one "Saved from anatomy lab", made the first time a page is
--              saved into them (save_page), not by a trigger on sign-up, so nothing changes in the auth schema.
--   pages      one row per page: its title, the editor's JSON, one level of child pages, and when it went to the Trash.
--   clips      one row per saved piece of text or picture, with the study page it came from (provenance).
-- No answer keys, no real questions, no uploads (a picture is a path to a file on cueory.app, never its bytes), and
-- nothing about the person beyond the account id.
--
-- Retention: kept until the student deletes it or deletes their account (on delete cascade from auth.users;
-- delete_my_account removes auth.users, so all three go in the same transaction). Export-my-data reads all three.
-- Each student reads, writes and deletes only their own rows; signed-out visitors get nothing. Writes from the website go
-- through save_page and save_clip, two small security invoker functions, so row-level security still decides every row.
-- Grants, row-level security and policies are all in this file together (D-73).
-- Nothing here is applied to any hosted project except through the normal staging path.

-- ---------------------------------------------------------------- notebooks

create table public.notebooks (
  id uuid primary key default gen_random_uuid(),
  -- Filled in with the signed-in student; the policies check a student only ever writes their own.
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null constraint notebooks_kind check (kind in ('course', 'lab', 'custom')),
  -- The course a course notebook belongs to ('fundamentals', 'med-surg-1'): set for a course notebook, and only then.
  course_id text
    constraint notebooks_course_id_shape check (char_length(course_id) <= 80 and course_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null
    constraint notebooks_title_length check (char_length(title) between 1 and 200)
    constraint notebooks_title_printable check (title !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notebooks_course_id_when_course check ((kind = 'course') = (course_id is not null)),
  -- Lets pages name their notebook together with its owner, so a page can only ever sit in its own owner's notebook.
  constraint notebooks_id_owner unique (id, user_id)
);

-- One course notebook per course and one lab notebook per student (the proposal's unique (user_id, kind, course_id)
-- for course and lab; a lab notebook has no course, so it gets its own index).
create unique index notebooks_one_per_course on public.notebooks (user_id, course_id) where kind = 'course';
create unique index notebooks_one_lab on public.notebooks (user_id) where kind = 'lab';
-- A student's notebooks, and the foreign key to auth.users.
create index notebooks_user_idx on public.notebooks (user_id);

comment on table public.notebooks is
  'A student''s notebooks: one per course and one for the anatomy lab, kept until they delete them or their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- pages

create table public.pages (
  -- Made by the browser (crypto.randomUUID), so a page has its id before it is first saved.
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  notebook_id uuid not null,
  -- The page this one sits under. One level only: the guard below refuses a child of a child.
  parent_id uuid,
  -- The editor keeps titles to 120 characters; 200 leaves room and still refuses anything else.
  title text not null
    constraint pages_title_length check (char_length(title) <= 200)
    constraint pages_title_printable check (title !~ '[[:cntrl:]]'),
  -- The editor's JSON (TipTap), at most 1 MB as text.
  doc jsonb not null
    constraint pages_doc_object check (jsonb_typeof(doc) = 'object')
    constraint pages_doc_size check (octet_length(doc::text) <= 1048576),
  -- When the page went to the Trash; null while it is not there.
  trashed_at timestamptz,
  -- Counts the page's changes. Set by pages_guard only, so save_page can refuse a save made from an older copy.
  revision integer not null default 1 constraint pages_revision_positive check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pages_not_own_parent check (parent_id is distinct from id),
  constraint pages_id_owner unique (id, user_id),
  -- The notebook and the parent page are always the same student's (the owner is part of each key).
  constraint pages_notebook_fk foreign key (notebook_id, user_id)
    references public.notebooks (id, user_id) on delete cascade,
  constraint pages_parent_fk foreign key (parent_id, user_id)
    references public.pages (id, user_id) on delete cascade
);

-- A notebook's pages for one student (the proposal's index; it also serves the notebook foreign key and auth.users).
create index pages_user_notebook_idx on public.pages (user_id, notebook_id);
-- A page's child pages (serves the parent foreign key).
create index pages_parent_idx on public.pages (parent_id, user_id) where parent_id is not null;

comment on table public.pages is
  'Notebook pages: title, the editor''s JSON and one level of child pages, kept until the student deletes them or their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- clips

create table public.clips (
  -- Made by the browser (crypto.randomUUID) when the clip is saved, so sending it again after a lost answer is one row.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page_id uuid not null,
  kind text not null constraint clips_kind check (kind in ('text', 'image')),
  -- The text the student selected, up to 5,000 characters (MAX_CLIP_TEXT in src/islands/notebook/clips.ts).
  text_content text
    constraint clips_text_length check (char_length(text_content) between 1 and 5000),
  -- A picture is a path to a file on cueory.app (never an address on another site, never the picture itself).
  image_path text
    constraint clips_image_path_shape
      check (char_length(image_path) between 1 and 500 and image_path ~ '^/[A-Za-z0-9._~/%:@!$&''()*+,;=-]*$' and image_path !~ '^//'),
  -- The study page it came from, as a path on this site, and that page's title.
  source_path text not null
    constraint clips_source_path_shape
      check (char_length(source_path) between 1 and 200 and source_path ~ '^/[A-Za-z0-9._~/%:@!$&''()*+,;=-]*$' and source_path !~ '^//'),
  source_title text not null
    constraint clips_source_title_length check (char_length(source_title) between 1 and 200)
    constraint clips_source_title_printable check (source_title !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  constraint clips_text_or_image check (
    (kind = 'text' and text_content is not null and image_path is null)
    or (kind = 'image' and image_path is not null and text_content is null)
  ),
  -- The page is always the same student's.
  constraint clips_page_fk foreign key (page_id, user_id) references public.pages (id, user_id) on delete cascade
);

-- The proposal's two indexes: a student's clips by page (also the page foreign key and auth.users), and a page's clips
-- in the order they were saved.
create index clips_user_page_idx on public.clips (user_id, page_id);
create index clips_page_time_idx on public.clips (page_id, created_at);

comment on table public.clips is
  'Text and pictures a student saved from Cueory''s study pages, with where each came from, kept until they delete them or their account. A student reads and writes only their own.';

-- ---------------------------------------------------------------- rules the database checks on every write

-- Caps, so one account can't fill the free database: 50 notebooks, 2,000 pages, 25 MB of page text in all, and 20,000
-- clips per student. Counted from the tables themselves; the lock is per student, so two saves at once can't both
-- slip under a cap. security invoker (the default): row-level security still applies inside.
create function public.notebooks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Which student, which kind and which course never change.
    if new.user_id <> old.user_id or new.kind <> old.kind or new.course_id is distinct from old.course_id then
      raise exception 'a notebook keeps its owner and kind' using errcode = '23514';
    end if;
    new.updated_at := now();
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('notebooks:' || new.user_id::text, 0));
  if (select count(*) from public.notebooks n where n.user_id = new.user_id) >= 50 then
    raise exception 'no more than 50 notebooks' using errcode = '54000';
  end if;
  return new;
end;
$$;

create trigger notebooks_guard
  before insert or update on public.notebooks
  for each row execute function public.notebooks_guard();

create function public.pages_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent record;
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id or new.id <> old.id then
      raise exception 'a page keeps its owner' using errcode = '23514';
    end if;
    new.updated_at := now();
    -- A child page that only followed its parent to another notebook has not changed for the student.
    new.revision := old.revision + case
      when new.title is distinct from old.title
        or new.doc is distinct from old.doc
        or new.parent_id is distinct from old.parent_id
        or (new.trashed_at is null) <> (old.trashed_at is null)
        or (new.parent_id is null and new.notebook_id <> old.notebook_id) then 1
      else 0
    end;
  else
    new.revision := 1;
  end if;

  -- One level of child pages, as the editor enforces: the parent is a top-level page in the same notebook, and a page
  -- that has child pages can't itself go under another page.
  if new.parent_id is not null then
    select p.notebook_id, p.parent_id into parent from public.pages p where p.id = new.parent_id and p.user_id = new.user_id;
    if not found then
      raise exception 'that page was not found' using errcode = '23503';
    end if;
    if parent.parent_id is not null then
      raise exception 'a page can only go one level under another' using errcode = '23514';
    end if;
    if parent.notebook_id <> new.notebook_id then
      raise exception 'a page sits in the same notebook as the page it is under' using errcode = '23514';
    end if;
    if exists (select 1 from public.pages c where c.parent_id = new.id and c.user_id = new.user_id) then
      raise exception 'a page can only go one level under another' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'INSERT' or new.doc is distinct from old.doc then
    perform pg_advisory_xact_lock(hashtextextended('pages:' || new.user_id::text, 0));
    -- An insert under an id that is already there (save_page's "do nothing") is not a new page.
    if tg_op = 'INSERT'
       and not exists (select 1 from public.pages p where p.id = new.id)
       and (select count(*) from public.pages p where p.user_id = new.user_id) >= 2000 then
      raise exception 'no more than 2000 pages' using errcode = '54000';
    end if;
    if coalesce((select sum(pg_column_size(p.doc)) from public.pages p where p.user_id = new.user_id and p.id <> new.id), 0)
       + pg_column_size(new.doc) > 26214400 then
      raise exception 'the notebook is full (25 MB of pages)' using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

create trigger pages_guard
  before insert or update on public.pages
  for each row execute function public.pages_guard();

create function public.clips_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('clips:' || new.user_id::text, 0));
  -- A clip sent again (save_clip's insert that finds its id already there) is not a new clip.
  if not exists (select 1 from public.clips c where c.id = new.id)
     and (select count(*) from public.clips c where c.user_id = new.user_id) >= 20000 then
    raise exception 'no more than 20000 saved clips' using errcode = '54000';
  end if;
  return new;
end;
$$;

create trigger clips_guard
  before insert on public.clips
  for each row execute function public.clips_guard();

-- Nobody calls these directly (D-73).
revoke execute on function public.notebooks_guard() from public, anon, authenticated;
revoke execute on function public.pages_guard() from public, anon, authenticated;
revoke execute on function public.clips_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------- who may do what

-- A student reads their own rows, adds rows, changes only the columns that are theirs to change (never which student,
-- never an id), and deletes their own rows. A saved clip is a record of where text came from, so it is never changed,
-- only deleted. Signed-out visitors get nothing. The service role is for export and admin work.
grant select, delete on table public.notebooks to authenticated;
grant insert (user_id, kind, course_id, title) on table public.notebooks to authenticated;
grant update (title) on table public.notebooks to authenticated;
grant select, insert, update, delete on table public.notebooks to service_role;

grant select, delete on table public.pages to authenticated;
grant insert (id, user_id, notebook_id, parent_id, title, doc, trashed_at) on table public.pages to authenticated;
grant update (notebook_id, parent_id, title, doc, trashed_at) on table public.pages to authenticated;
grant select, insert, update, delete on table public.pages to service_role;

grant select, delete on table public.clips to authenticated;
grant insert (id, user_id, page_id, kind, text_content, image_path, source_path, source_title) on table public.clips to authenticated;
grant select, insert, update, delete on table public.clips to service_role;

alter table public.notebooks enable row level security;
alter table public.pages enable row level security;
alter table public.clips enable row level security;

-- The same opt-in two-factor rule as every other student table (20261104170500_enforce_opt_in_mfa.sql).
create policy "opt-in MFA required for notebooks" on public.notebooks
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));
create policy "opt-in MFA required for pages" on public.pages
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));
create policy "opt-in MFA required for clips" on public.clips
  as restrictive for all to authenticated
  using ((select app_private.mfa_access_allowed()))
  with check ((select app_private.mfa_access_allowed()));

create policy "students read their own notebooks"
  on public.notebooks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own notebooks"
  on public.notebooks for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "students change their own notebooks"
  on public.notebooks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "students delete their own notebooks"
  on public.notebooks for delete to authenticated
  using ((select auth.uid()) = user_id);

-- A page also needs its notebook to be the student's own. The parent page is checked by pages_parent_fk, whose key
-- includes the owner (a policy on pages can't read pages itself without recursing).
create policy "students read their own pages"
  on public.pages for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own pages"
  on public.pages for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.notebooks n where n.id = notebook_id and n.user_id = (select auth.uid()))
  );
create policy "students change their own pages"
  on public.pages for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.notebooks n where n.id = notebook_id and n.user_id = (select auth.uid()))
  );
create policy "students delete their own pages"
  on public.pages for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "students read their own clips"
  on public.clips for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "students add their own clips"
  on public.clips for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.pages p where p.id = page_id and p.user_id = (select auth.uid()))
  );
create policy "students delete their own clips"
  on public.clips for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- save_page

-- Saves one page for the signed-in student: adds it the first time, changes it after, and answers with its revision. The
-- course or lab notebook it names is made on first use, with the title the page passes. A child page always lives in its
-- parent's notebook, and moving a top-level page to another notebook takes its child pages with it, so the two can never
-- disagree.
-- base_revision is the revision the browser last read or saved (null for a page it has never saved). If the stored page
-- has moved on, or is gone, the save is refused with NB409 and changes nothing, so an old tab never writes over newer
-- notes. A save identical to what is stored is already saved: sending it again after a lost answer is not a conflict.
-- security invoker with an empty search_path and schema-qualified names: row-level security decides every row it reads
-- or writes, exactly as if the student wrote them directly (the proposal's recommended route).
create function public.save_page(
  id uuid,
  notebook_kind text,
  course_id text,
  notebook_title text,
  parent_id uuid,
  title text,
  doc jsonb,
  trashed boolean,
  base_revision integer default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
-- Unqualified names are columns; the arguments are always written with the function's name (save_page.id).
#variable_conflict use_column
declare
  uid uuid := (select auth.uid());
  nb uuid;
  stored public.pages;
  new_revision integer;
begin
  if uid is null then
    raise exception 'sign in to save your notes' using errcode = '28000';
  end if;
  if save_page.id is null or save_page.title is null or save_page.doc is null or save_page.trashed is null then
    raise exception 'that page could not be saved' using errcode = '22023';
  end if;
  if save_page.notebook_kind is null or save_page.notebook_kind not in ('course', 'lab')
     or (save_page.notebook_kind = 'course') <> (save_page.course_id is not null) then
    raise exception 'that notebook was not found' using errcode = '22023';
  end if;

  -- One save at a time per student: the same lock, taken before any row, as pages_guard's.
  perform pg_advisory_xact_lock(hashtextextended('pages:' || uid::text, 0));
  -- Row-level security shows only the student's own pages, so another student's page is simply not found.
  select p.* into stored from public.pages p where p.id = save_page.id and p.user_id = uid for update;
  if stored.id is null and save_page.base_revision is not null then
    raise exception 'this page was changed somewhere else' using errcode = 'NB409';
  end if;

  if save_page.parent_id is not null then
    select p.notebook_id into nb from public.pages p where p.id = save_page.parent_id;
  else
    select n.id into nb from public.notebooks n
      where n.user_id = uid and n.kind = save_page.notebook_kind
        and n.course_id is not distinct from save_page.course_id;
  end if;

  if stored.id is not null then
    if stored.notebook_id is not distinct from nb
       and stored.parent_id is not distinct from save_page.parent_id
       and stored.title = save_page.title
       and stored.doc = save_page.doc
       and (stored.trashed_at is not null) = save_page.trashed then
      return stored.revision;
    end if;
    if stored.revision is distinct from save_page.base_revision then
      raise exception 'this page was changed somewhere else' using errcode = 'NB409';
    end if;
  end if;

  if nb is null then
    if save_page.parent_id is not null then
      raise exception 'that page was not found' using errcode = '22023';
    end if;
    if save_page.notebook_kind = 'course' then
      insert into public.notebooks (user_id, kind, course_id, title)
        values (uid, 'course', save_page.course_id, save_page.notebook_title)
        on conflict (user_id, course_id) where kind = 'course' do nothing
        returning notebooks.id into nb;
    else
      insert into public.notebooks (user_id, kind, course_id, title)
        values (uid, 'lab', null, save_page.notebook_title)
        on conflict (user_id) where kind = 'lab' do nothing
        returning notebooks.id into nb;
    end if;
    if nb is null then
      -- Made by another save a moment ago.
      select n.id into nb from public.notebooks n
        where n.user_id = uid and n.kind = save_page.notebook_kind
          and n.course_id is not distinct from save_page.course_id;
    end if;
  end if;

  if stored.id is null then
    insert into public.pages (id, user_id, notebook_id, parent_id, title, doc, trashed_at)
      values (save_page.id, uid, nb, save_page.parent_id, save_page.title, save_page.doc,
              case when save_page.trashed then now() end)
      on conflict on constraint pages_pkey do nothing
      returning pages.revision into new_revision;
    if new_revision is null then
      -- The id is another student's page.
      raise exception 'that page could not be saved' using errcode = '42501';
    end if;
    return new_revision;
  end if;

  update public.pages p
    set notebook_id = nb,
        parent_id = save_page.parent_id,
        title = save_page.title,
        doc = save_page.doc,
        -- The first time it went to the Trash is kept while it stays there.
        trashed_at = case when save_page.trashed then coalesce(p.trashed_at, now()) end
    where p.id = save_page.id and p.user_id = uid
    returning p.revision into new_revision;

  -- A top-level page that moved notebook brings its child pages along.
  if save_page.parent_id is null then
    update public.pages c set notebook_id = nb
      where c.parent_id = save_page.id and c.user_id = uid and c.notebook_id <> nb;
  end if;
  return new_revision;
end;
$$;

comment on function public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer) is
  'Saves one notebook page for the signed-in student (docs/proposals/notebook-clips.md). security invoker: row-level security applies.';

revoke execute on function public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer) from public, anon, authenticated;
grant execute on function public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer) to authenticated;

-- ---------------------------------------------------------------- save_clip

-- Records one saved clip on one of the student's own pages, after the page itself is saved. Returns the clip's id. The
-- browser names the clip (id), so a clip sent again after a lost answer is stored once: the same id on the same page of the
-- same student is that clip, and any other row with that id (someone else's, or another page's) is refused with the same
-- answer as a bad clip, so an id can't be used to find or take over another student's clip.
create function public.save_clip(
  id uuid,
  page_id uuid,
  kind text,
  text_content text,
  image_path text,
  source_path text,
  source_title text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
-- Unqualified names are columns; the arguments are always written with the function's name (save_page.id).
#variable_conflict use_column
declare
  uid uuid := (select auth.uid());
  new_id uuid;
begin
  if uid is null then
    raise exception 'sign in to save your notes' using errcode = '28000';
  end if;
  if save_clip.id is null then
    raise exception 'that clip could not be saved' using errcode = '22023';
  end if;
  if save_clip.page_id is null
     or not exists (select 1 from public.pages p where p.id = save_clip.page_id and p.user_id = uid) then
    raise exception 'that page was not found' using errcode = '22023';
  end if;
  if save_clip.kind is null or save_clip.kind not in ('text', 'image') then
    raise exception 'that clip could not be saved' using errcode = '22023';
  end if;

  insert into public.clips (id, user_id, page_id, kind, text_content, image_path, source_path, source_title)
    values (save_clip.id, uid, save_clip.page_id, save_clip.kind, save_clip.text_content, save_clip.image_path,
            save_clip.source_path, save_clip.source_title)
    on conflict on constraint clips_pkey do nothing
    returning clips.id into new_id;
  if new_id is null then
    -- Already there: it must be this student's clip on this page (row-level security shows only their own rows).
    select c.id into new_id from public.clips c
      where c.id = save_clip.id and c.user_id = uid and c.page_id = save_clip.page_id;
    if new_id is null then
      raise exception 'that clip could not be saved' using errcode = '22023';
    end if;
  end if;
  return new_id;
end;
$$;

comment on function public.save_clip(uuid, uuid, text, text, text, text, text) is
  'Records a clip a signed-in student saved onto one of their own pages (docs/proposals/notebook-clips.md). security invoker: row-level security applies.';

revoke execute on function public.save_clip(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_clip(uuid, uuid, text, text, text, text, text) to authenticated;
