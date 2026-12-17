-- "Flag or comment": the exact page address and the sender's device details travel with every report (task-flag/dialog-context).
--
-- When a student sends a report, the page sends two more things so a problem can be found and fixed: the exact page
-- address (origin, path and a plain #section anchor; never a query string or sign-in data) and a short list of device
-- details (browser, system, window size, theme and so on, listed to the student before they send). They are kept with
-- the report in two new columns. The privacy page says so (CLAUDE.md rule 2).
--
-- Nothing about who may read changes (D-73, D-88). The `flags` table stays closed to every website role: the only way
-- in is a security definer function, the only way to read the new columns is an admin function (two-factor admin only)
-- or the student's own export. This file adds, and does not change, the existing submit_flag, my_flags and
-- admin_list_flags, so their tests and contracts stay as they are.
--
-- Where each rule is enforced: the table CHECKs below hold the page address's shape, size and path, and the device
-- details' keys, size and values (flat; every value a string of at most 80 characters with no control character, a
-- number or true/false), so a writer that skips the function is held to them too (and no website role can write the
-- table at all: see the table_privs checks in supabase/tests/database/flag_context_test.sql). The address's path must
-- also be the report's own `page` (flags_page_url_matches_page), so a caller cannot file a report under another page or
-- another site's path. The function checks the same things first, to give a clear refusal.
--
-- To undo (the columns are new and nothing else uses them; this discards every stored page address and device detail):
--   drop function public.admin_flag_details(uuid[]);
--   drop function public.my_flag_details();
--   drop function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb);
--   alter table public.flags drop column context, drop column page_url;
-- Run once only: re-running this file fails at `add column` (the columns already exist).
--
-- NOT applied by the agent that wrote it: Christian approves anything touching database policies and the privacy rule.
-- Apply it to staging first, before the page that calls submit_flag_with_context goes live (until then the page falls
-- back to plain submit_flag and the extra details are simply not stored).

alter table public.flags
  -- origin + path + optional plain anchor. The path allows letters, digits and . _ ~ / % : - only (narrower than flags.page),
  -- so no "?", "=", "&" or ";" can match: no query string or token fragment is stored.
  add column page_url text
    constraint flags_page_url_shape
      check (char_length(page_url) <= 400
             and page_url ~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?/[A-Za-z0-9._~/%:-]*(#[A-Za-z0-9][A-Za-z0-9_.:-]{0,79})?$'),
  -- A flat object of short values under these keys only (the page's list: FLAG_CONTEXT_KEYS in flagshape.ts).
  add column context jsonb
    constraint flags_context_shape
      check (jsonb_typeof(context) = 'object'
             and octet_length(context::text) <= 1200
             and context - array['app', 'sent_at', 'browser', 'os', 'device', 'viewport', 'screen', 'dpr', 'theme',
                                 'reduced_motion', 'root_font_px', 'language', 'online', 'signed_in']::text[] = '{}'::jsonb
             -- Flat and short: no nesting, no null; strings of at most 80 characters with no control character (U+0000 to
             -- U+001F, U+007F to U+009F). `strict` stops an array being read as its elements.
             and not jsonb_path_exists(context, 'strict $.* ? (@.type() == "object" || @.type() == "array" || @.type() == "null" || (@.type() == "string" && (@ like_regex "^.{81,}$" || @ like_regex "[\\u0000-\\u001f\\u007f-\\u009f]")))'));

-- The address is this report's own page: its path (before any #anchor) is `page`, ignoring one trailing slash or ".html".
alter table public.flags
  add constraint flags_page_url_matches_page
    check (page_url is null
           or regexp_replace(regexp_replace(coalesce(substring(page_url from '^https?://[^/]+(/[^#]*)'), ''), '\.html$', ''), '(.)/$', '\1')
              = regexp_replace(regexp_replace(page, '\.html$', ''), '(.)/$', '\1'));

comment on column public.flags.page_url is
  'The exact page the report was sent from: origin, path and a plain anchor; never a query string or sign-in data.';
comment on column public.flags.context is
  'Device details sent with the report so a problem can be diagnosed (browser, system, window size, theme...). Admin data.';

-- No new grants: the table is still closed to anon and authenticated, and the restrictive "no website role reads or
-- writes flags" policy still covers the new columns. Row-level security stays on.

-- ------------------------------------------------------- submit_flag_with_context

-- Everything submit_flag checks (signed in, confirmed email, two-factor, page, reason, comment, item, limits) is done
-- by calling it, so the two can never drift apart; this function only adds the two new checks first and stores the
-- extra columns on the row submit_flag just wrote, in the same transaction. auth.uid() is the caller's in both.
create function public.submit_flag_with_context(
  page text,
  item_id uuid,
  item_version_id uuid,
  reason text,
  comment text default null,
  page_url text default null,
  context jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  new_id uuid;
begin
  if uid is null then
    raise exception 'sign in to send a report' using errcode = '28000';
  end if;

  if submit_flag_with_context.page_url is not null and (
       char_length(submit_flag_with_context.page_url) > 400
       or submit_flag_with_context.page_url !~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?/[A-Za-z0-9._~/%:-]*(#[A-Za-z0-9][A-Za-z0-9_.:-]{0,79})?$'
     ) then
    raise exception 'the page address could not be read' using errcode = '22023';
  end if;

  if submit_flag_with_context.context is not null and (
       jsonb_typeof(submit_flag_with_context.context) <> 'object'
       or octet_length(submit_flag_with_context.context::text) > 1200
       or submit_flag_with_context.context - array['app', 'sent_at', 'browser', 'os', 'device', 'viewport', 'screen', 'dpr',
            'theme', 'reduced_motion', 'root_font_px', 'language', 'online', 'signed_in']::text[] <> '{}'::jsonb
       -- Flat and short: the same rule as the table's CHECK (see above).
       or jsonb_path_exists(submit_flag_with_context.context, 'strict $.* ? (@.type() == "object" || @.type() == "array" || @.type() == "null" || (@.type() == "string" && (@ like_regex "^.{81,}$" || @ like_regex "[\\u0000-\\u001f\\u007f-\\u009f]")))')
     ) then
    raise exception 'the device details could not be read' using errcode = '22023';
  end if;

  -- The address must be this report's own page: its path (before any #anchor) is `page`, ignoring one trailing slash or
  -- ".html", so a caller cannot file a report under a different page or another site's path.
  if submit_flag_with_context.page_url is not null and
     regexp_replace(regexp_replace(coalesce(substring(submit_flag_with_context.page_url from '^https?://[^/]+(/[^#]*)'), ''), '\.html$', ''), '(.)/$', '\1')
       is distinct from
     regexp_replace(regexp_replace(coalesce(submit_flag_with_context.page, ''), '\.html$', ''), '(.)/$', '\1') then
    raise exception 'the page address does not match the page' using errcode = '22023';
  end if;

  -- All of submit_flag's checks and limits; it raises its own refusals and counts this report toward the limits.
  new_id := public.submit_flag(
    submit_flag_with_context.page, submit_flag_with_context.item_id, submit_flag_with_context.item_version_id,
    submit_flag_with_context.reason, submit_flag_with_context.comment);

  update public.flags f
    set page_url = submit_flag_with_context.page_url, context = submit_flag_with_context.context
    where f.id = new_id and f.user_id = uid;

  return new_id;
end;
$$;

comment on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb) is
  'Sends a "Flag or comment" report with its exact page address and device details, through submit_flag''s checks and limits.';

revoke execute on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb) to authenticated;

-- ------------------------------------------------------------ my_flag_details

-- The student's own page address and device details, for export-my-data (CLAUDE.md rule 2: they can see what we keep).
create function public.my_flag_details()
returns table (
  id uuid,
  page_url text,
  context jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, f.page_url, f.context
  from public.flags f
  where f.user_id = (select auth.uid())
    and (select app_private.mfa_access_allowed())
  order by f.created_at desc, f.id;
$$;

comment on function public.my_flag_details() is
  'A signed-in student''s own report page addresses and device details, for export-my-data.';

revoke execute on function public.my_flag_details() from public, anon, authenticated;
grant execute on function public.my_flag_details() to authenticated;

-- ---------------------------------------------------------- admin_flag_details

-- The page address and device details for up to 200 reports, for the /admin/flags inbox. Admin with two-factor only,
-- checked the same way as admin_list_flags.
create function public.admin_flag_details(flag_ids uuid[])
returns table (
  id uuid,
  page_url text,
  context jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;
  if admin_flag_details.flag_ids is null or cardinality(admin_flag_details.flag_ids) not between 1 and 200 then
    raise exception 'ask for between 1 and 200 reports' using errcode = '22023';
  end if;

  return query
    select f.id, f.page_url, f.context
    from public.flags f
    where f.id = any (admin_flag_details.flag_ids);
end;
$$;

comment on function public.admin_flag_details(uuid[]) is
  'Page address and device details for up to 200 "Flag or comment" reports; admin with two-factor only.';

revoke execute on function public.admin_flag_details(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_flag_details(uuid[]) to authenticated;
