# Proposal: Account-Bound `update_display_name`, `submit_flag`, and `submit_flag_with_context` (Supersedes PR #796)

Status: Proposal only. Nothing was applied to any database, pushed, or edited in `lilchristxan/Cueory`.
Reference commits checked on 2026-12-17: `origin/staging` (`682837650`) and PR #796 (`7ead4273f`).

## 1. The Exact Risk (in plain words)

When a student signs out and signs into a different account in Tab 2, Tab 1 can still sit open showing Account A's page. Because `update_display_name`, `submit_flag`, and `submit_flag_with_context` all read `auth.uid()` from the browser's current session token, a request sent from Tab 1 uses Tab 2's token:

- A display name typed on Account A's account page overwrites Account B's `public.profiles.display_name`.
- A "Flag or comment" report written while looking at Account A is stored under Account B's `user_id` in `public.flags`, counting against Account B's hourly/daily report limits and appearing in Account B's data export.

Why PR #796 cannot be applied as written:

1. **Breaks `submit_flag_with_context` on staging:** `supabase/migrations/20261205090000_flag_page_context.sql` (added after PR #796) created `public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)`, which internally calls the 5-argument `public.submit_flag(page, item_id, item_version_id, reason, comment)`. PR #796 drops that 5-argument function without updating `submit_flag_with_context`, so every flag submission with context would fail with a missing-function error.
2. **Misses a second client caller:** `origin/staging` now also calls `update_display_name` from `src/islands/accountsettings-core.ts` (line 48), which did not exist when PR #796 was written.
3. **Leaves `submit_flag_with_context` unbound:** even if the wrapper were updated to pass a dummy value, `submit_flag_with_context` itself must accept `expected_user_id` and reject mismatches before calling `submit_flag`.

## 2. Design

Follow the same pattern already used by `public.delete_my_account(expected_user_id)` and proposed in PR #796:

1. Every write RPC takes `expected_user_id uuid` (the account id the page is currently showing).
2. Inside each `SECURITY DEFINER` function, immediately after checking `uid is null` and before any validation, lock, read, or write:
   ```sql
   if <fn>.expected_user_id is distinct from uid then
     raise exception 'the account signed in on this device changed; nothing was ...' using errcode = '28000';
   end if;
   ```
   Using `is distinct from` ensures a `NULL` `expected_user_id` is also rejected.
3. `public.submit_flag_with_context` accepts `expected_user_id uuid` as its 8th parameter (defaulting is avoided on the strict contract so callers must explicitly pass it), performs the `expected_user_id is distinct from uid` check itself before validating `page_url`/`context`, and forwards `expected_user_id` to the 6-argument `public.submit_flag`.
4. All three functions keep:
   - `security definer`
   - `set search_path = ''`
   - schema-qualified references (`auth.uid()`, `auth.jwt()`, `auth.users`, `app_private.mfa_access_allowed()`, `public.profiles`, `public.flags`, `public.item_versions`, `public.display_name_ok`)
   - existing `revoke execute ... from public, anon, authenticated;` and `grant execute ... to authenticated;`
   - existing MFA (`app_private.mfa_access_allowed()`), confirmed/non-anonymous checks (`submit_flag`), input validation, and advisory-lock rate limits
   - existing RLS unchanged (`public.flags` keeps RLS enabled with the restrictive policy `"no website role reads or writes flags"` for `anon, authenticated`; table grants to `service_role` only).
5. In the final contract, drop the old unbound signatures so no stale caller can silently bypass the identity check:
   - `public.update_display_name(text)`
   - `public.submit_flag(text, uuid, uuid, text, text)`
   - `public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)`

If you prefer zero-downtime rollout instead of a coordinated cutover, split the drops into a follow-up migration after the updated site is live (see Section 6).

## 3. Draft SQL (`DRAFT` - DO NOT RUN)

> **DRAFT ONLY.** Do not apply directly. Review with Christian before turning this into a timestamped migration in `supabase/migrations/`. Note that function bodies below mirror `20261104170500_enforce_opt_in_mfa.sql` and `20261205090000_flag_page_context.sql` on `origin/staging` (`682837650`).

```sql
-- DRAFT (NOT TO BE RUN): Rebased proposal for PR #796 against origin/staging (682837650).
-- Binds update_display_name, submit_flag, and submit_flag_with_context to expected_user_id.
-- Keeps search_path = '', existing grants (D-73), MFA/confirmed-account rules, and RLS unchanged.

-- Single atomic cutover only. For the zero-downtime rollout in section 6, leave these three drop lines out of
-- Migration A and put them in Migration B (contract).
drop function if exists public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb);
drop function if exists public.submit_flag(text, uuid, uuid, text, text);
drop function if exists public.update_display_name(text);

-- 1. update_display_name(new_name, expected_user_id)
create function public.update_display_name(new_name text, expected_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean_name text;
  window_start timestamptz;
  changes integer;
  hourly_limit constant integer := 10;
begin
  if uid is null then
    raise exception 'sign in to change your display name' using errcode = '28000';
  end if;

  if update_display_name.expected_user_id is distinct from uid then
    raise exception 'the account signed in on this device changed; nothing was saved' using errcode = '28000';
  end if;

  if not (select app_private.mfa_access_allowed()) then
    raise exception 'complete two-factor sign-in to continue' using errcode = '28000';
  end if;

  clean_name := btrim(update_display_name.new_name, ' ');
  if not public.display_name_ok(clean_name) then
    raise exception 'a display name is 1 to 50 characters of plain text' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('display-name:' || uid::text, 0));
  select p.name_change_window_start, p.name_changes_in_window into window_start, changes
    from public.profiles p where p.id = uid;
  if not found then
    raise exception 'your profile was not found' using errcode = 'P0002';
  end if;

  if window_start is null or window_start <= now() - interval '1 hour' then
    window_start := now();
    changes := 1;
  elsif changes >= hourly_limit then
    raise exception 'that is a lot of name changes; please try again later' using errcode = '54000';
  else
    changes := changes + 1;
  end if;

  update public.profiles p
    set display_name = clean_name, name_change_window_start = window_start, name_changes_in_window = changes
    where p.id = uid;
  return clean_name;
end;
$$;

comment on function public.update_display_name(text, uuid) is
  'Changes the signed-in student''s own display name, after checking and limiting it; expected_user_id must equal auth.uid().';

revoke execute on function public.update_display_name(text, uuid) from public, anon, authenticated;
grant execute on function public.update_display_name(text, uuid) to authenticated;

-- 2. submit_flag(page, item_id, item_version_id, reason, comment, expected_user_id)
create function public.submit_flag(
  page text,
  item_id uuid,
  item_version_id uuid,
  reason text,
  comment text,
  expected_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean_comment text;
  new_id uuid;
  hourly_limit constant integer := 5;
  daily_limit constant integer := 20;
begin
  if uid is null then
    raise exception 'sign in to send a report' using errcode = '28000';
  end if;

  if submit_flag.expected_user_id is distinct from uid then
    raise exception 'the account signed in on this device changed; nothing was sent' using errcode = '28000';
  end if;

  if not exists (
       select 1 from auth.users u
       where u.id = uid and u.email_confirmed_at is not null and u.is_anonymous is not true
     ) or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'confirm your email to use this' using errcode = '28000';
  end if;

  if not (select app_private.mfa_access_allowed()) then
    raise exception 'complete two-factor sign-in to continue' using errcode = '28000';
  end if;

  if submit_flag.page is null or char_length(submit_flag.page) not between 1 and 200
     or submit_flag.page !~ '^/[A-Za-z0-9._~/%:@!$&''()*+,;=-]*$' or submit_flag.page ~ '^//' then
    raise exception 'the page must be an address on this site' using errcode = '22023';
  end if;

  if submit_flag.reason is null
     or submit_flag.reason <> all (array['wrong-fact', 'typo', 'confusing', 'broken', 'other']) then
    raise exception 'pick what is wrong from the list' using errcode = '22023';
  end if;

  clean_comment := nullif(btrim(submit_flag.comment), '');
  if clean_comment is not null and (char_length(clean_comment) > 1000 or clean_comment ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]') then
    raise exception 'the comment is up to 1,000 characters of plain text' using errcode = '22023';
  end if;

  if (submit_flag.item_id is null) <> (submit_flag.item_version_id is null) then
    raise exception 'that question was not found' using errcode = '22023';
  end if;
  if submit_flag.item_id is not null and not exists (
    select 1 from public.item_versions v
    where v.id = submit_flag.item_version_id and v.item_id = submit_flag.item_id
  ) then
    raise exception 'that question was not found' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('flag:' || uid::text, 0));
  if (select count(*) from public.flags f where f.user_id = uid and f.created_at > now() - interval '1 hour') >= hourly_limit
     or (select count(*) from public.flags f where f.user_id = uid and f.created_at > now() - interval '1 day') >= daily_limit then
    raise exception 'that is a lot of reports; please try again later' using errcode = '54000';
  end if;

  insert into public.flags (user_id, page, item_id, item_version_id, reason, comment)
    values (uid, submit_flag.page, submit_flag.item_id, submit_flag.item_version_id, submit_flag.reason, clean_comment)
    returning id into new_id;
  return new_id;
end;
$$;

comment on function public.submit_flag(text, uuid, uuid, text, text, uuid) is
  'Sends a "Flag or comment" report for a signed-in student, after checking and limiting it; expected_user_id must equal auth.uid().';

revoke execute on function public.submit_flag(text, uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.submit_flag(text, uuid, uuid, text, text, uuid) to authenticated;

-- 3. submit_flag_with_context(..., page_url, context, expected_user_id)
create function public.submit_flag_with_context(
  page text,
  item_id uuid,
  item_version_id uuid,
  reason text,
  comment text,
  page_url text,
  context jsonb,
  expected_user_id uuid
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

  if submit_flag_with_context.expected_user_id is distinct from uid then
    raise exception 'the account signed in on this device changed; nothing was sent' using errcode = '28000';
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
       or jsonb_path_exists(submit_flag_with_context.context, 'strict $.* ? (@.type() == "object" || @.type() == "array" || @.type() == "null" || (@.type() == "string" && (@ like_regex "^.{81,}$" || @ like_regex "[\\u0000-\\u001f\\u007f-\\u009f]")))')
     ) then
    raise exception 'the device details could not be read' using errcode = '22023';
  end if;

  if submit_flag_with_context.page_url is not null and
     regexp_replace(regexp_replace(coalesce(substring(submit_flag_with_context.page_url from '^https?://[^/]+(/[^#]*)'), ''), '\.html$', ''), '(.)/$', '\1')
       is distinct from
     regexp_replace(regexp_replace(coalesce(submit_flag_with_context.page, ''), '\.html$', ''), '(.)/$', '\1') then
    raise exception 'the page address does not match the page' using errcode = '22023';
  end if;

  new_id := public.submit_flag(
    submit_flag_with_context.page,
    submit_flag_with_context.item_id,
    submit_flag_with_context.item_version_id,
    submit_flag_with_context.reason,
    submit_flag_with_context.comment,
    submit_flag_with_context.expected_user_id
  );

  update public.flags f
    set page_url = submit_flag_with_context.page_url,
        context = submit_flag_with_context.context
    where f.id = new_id and f.user_id = uid;

  return new_id;
end;
$$;

comment on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb, uuid) is
  'Sends a "Flag or comment" report with its exact page address and device details through submit_flag; expected_user_id must equal auth.uid().';

revoke execute on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb, uuid) to authenticated;

-- RLS note: no policy or table-grant changes are needed.
-- public.flags keeps RLS enabled and its restrictive "no website role reads or writes flags" policy
-- for anon and authenticated (20261101120000_flags_and_submit_flag.sql), plus table CHECK constraints
-- from 20261205090000_flag_page_context.sql.
```

## 4. Client Changes Needed

Update every caller on `origin/staging`:

- **`src/islands/accountsettings.ts`**:
  - Change `AccountClient.rpc` signature for `update_display_name` to `{ new_name: string; expected_user_id: string }`.
  - Change `writeName(name, expectedUserId)` to pass `expected_user_id: expectedUserId`.
- **`src/islands/accountsettings-core.ts`** (missed in PR #796 because it was added later):
  - Update `adaptersFor(client).writeName(name, expectedUserId)` at line 48 to pass `{ new_name: name, expected_user_id: expectedUserId }`.
- **`src/islands/AccountSettings.tsx`**:
  - Pass the account id currently rendered on the page into `writeName` / `saveName`.
- **`src/islands/flagsubmit.ts`**:
  - Add `expected_user_id: string` to `FlagArgs` (or pass via `FlagContextArgs` / `FlagArgs` consistently so both `submit_flag` and `submit_flag_with_context` require it).
- **`src/islands/flagsend.ts`**:
  - Include `expected_user_id` on both the `submit_flag_with_context` call (line 57) and the `MISSING_FUNCTION` fallback `submit_flag` call (line 61).
  - Double-check fallback behavior: `PGRST202`/`42883` fallback should only trigger when `submit_flag_with_context` does not exist yet, never on `28000` (account-changed refusal).
- **`src/islands/flagconnect.ts`**:
  - Capture `expected_user_id` synchronously when the flag dialog opens (the account it is showing), before any `await`, and pass it through `makeFlagSend` into `makeSend`. Never re-read the active session's user id after an async boundary: reading it after awaiting the Supabase client is the account-switch race that broke #796 (`flagconnect.ts`).
- **`src/islands/FlagMount.tsx`**:
  - Pass the shown signed-in user id into the flag send callback so a later tab switch cannot change which id is sent.
- **`src/islands/rpcerrors.ts`**:
  - Add friendly student-facing mappings for:
    - `'the account signed in on this device changed; nothing was saved'` (`update_display_name`)
    - `'the account signed in on this device changed; nothing was sent'` (`submit_flag` / `submit_flag_with_context`)
- **`scripts/ratelimit-check.mjs`**:
  - Pass `expected_user_id` in the `submit_flag` (line 196) and `update_display_name` (line 200) calls.

## 5. Tests to Add / Update

Database (pgTAP under `supabase/tests/database/`):
- `update_display_name_test.sql`: update existing calls to 2 args; assert mismatching `expected_user_id` and `NULL` `expected_user_id` both raise `28000` and leave `display_name` and rate-limit counters untouched; confirm `anon` cannot execute.
- `flags_test.sql`: update calls to 6 args; assert mismatching and `NULL` `expected_user_id` raise `28000`, insert zero rows, and do not consume Account B's rate limit.
- `flag_context_test.sql`: update calls to 8 args; assert:
  - matching `expected_user_id` writes both `submit_flag` row and `page_url`/`context` columns
  - mismatching and `NULL` `expected_user_id` raise `28000` before `page_url`/`context` validation and before calling `submit_flag`
  - old 5-arg `submit_flag` and 7-arg `submit_flag_with_context` are absent (in the contract migration)
  - `anon` and `public` cannot execute any of the three functions; RLS policy on `public.flags` remains intact.
- `confirmed_accounts_only_test.sql` and `opt_in_mfa_test.sql`: update signatures to include `expected_user_id` while keeping confirmed-email and MFA assertions intact.
- `display_name_rules_test.sql`: update calls to 2 args.

Unit (Vitest under `tests/unit/`):
- `accountsettings.test.ts`: verify `writeName` passes `expected_user_id` and handles the identity-changed error message.
- `flagsubmit.test.ts`, `flagsend.test.ts`, `flagconnect.test.ts`: verify both `submit_flag_with_context` and fallback `submit_flag` receive `expected_user_id`, and that a `28000` identity-changed refusal never triggers the fallback to `submit_flag`.
- `rpcerrors.test.ts`: assert the two new refusal strings map to calm student messages.
- `rpc-contract.test.ts`: assert client argument names match the new SQL signatures for all three functions.

End-to-end (Playwright under `tests/e2e/`):
- `account.spec.ts`: simulate another tab switching sign-in before Save; confirm the account-changed message is shown and Account B's display name is unchanged.
- `flag-send.spec.ts`: assert the RPC payload includes `expected_user_id` for both `submit_flag_with_context` and fallback paths.

## 6. Safe Rollout Order

For zero downtime (recommended over dropping old signatures before the new site is live):

1. **Migration A (Expand):** add the new `expected_user_id` overloads for `update_display_name`, `submit_flag`, and `submit_flag_with_context` (with `revoke`/`grant` on all three), temporarily keeping the old 1-arg / 5-arg / 7-arg signatures so already-open tabs keep working during deploy.
2. **Deploy the web app:** release the client changes listed in Section 4 so every new page load sends `expected_user_id`.
3. **Verify in staging:** run the updated pgTAP suite, unit tests, e2e tests, and `scripts/ratelimit-check.mjs`, and confirm via logs/metrics that calls hit the new signatures.
4. **Migration B (Contract):** drop the old unbound signatures (`update_display_name(text)`, `submit_flag(text, uuid, uuid, text, text)`, `submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)`) once stale tabs have rotated out, closing the bypass permanently.

If you prefer a single atomic migration (like PR #796), apply the draft SQL in Section 3 and deploy the site in the same release window, accepting that open browser tabs loaded before deploy will fail name changes and flag submissions until refreshed.
