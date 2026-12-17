import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261129093700_crm_schema.sql', import.meta.url),
  'utf8',
);
const pgTapTest = readFileSync(
  new URL('../../supabase/tests/database/crm_schema_test.sql', import.meta.url),
  'utf8',
);

const CRM_TABLES = ['messages', 'money_entries', 'metric_daily', 'ingest_runs', 'audit_log'] as const;
const ADMIN_RPCS = [
  'crm_overview',
  'crm_metric_series',
  'crm_list_messages',
  'crm_list_money',
  'crm_money_by_month',
  'crm_add_money',
  'crm_set_message_status',
] as const;
const INGEST_RPCS = [
  'crm_ingest_money',
  'crm_ingest_message',
  'crm_ingest_metric',
  'crm_ingest_log',
] as const;

function fnDecl(name: string) {
  const match = new RegExp(
    `create\\s+function\\s+public\\.${name}\\s*\\(([\\s\\S]*?)\\)\\s*returns([\\s\\S]*?)as\\s*\\$\\$([\\s\\S]*?)\\$\\$;`,
    'i',
  ).exec(migration);
  if (!match) throw new Error(`Missing function public.${name}`);
  return { args: match[1]!, header: match[2]!, body: match[3]! };
}

describe('CRM Phase 1 migration contract', () => {
  it('creates the private crm schema and revokes schema/table/sequence/function privileges from website roles', () => {
    expect(migration).toMatch(/create schema if not exists crm;/i);
    expect(migration).toMatch(/revoke all on schema crm from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(/revoke all on all tables in schema crm from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(/revoke all on all sequences in schema crm from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(/revoke all on all functions in schema crm from public, anon, authenticated, service_role;/i);
    expect(migration).not.toMatch(/grant\s+[^;]*\bcrm\b[^;]*\bto\s+(public|anon|authenticated)\b/i);
  });

  it.each(CRM_TABLES)('enables RLS and adds an explicit restrictive deny-all policy for crm.%s', (table) => {
    expect(migration).toMatch(new RegExp(`create table crm\\.${table}\\s*\\(`, 'i'));
    expect(migration).toMatch(new RegExp(`alter table crm\\.${table}\\s+enable row level security;`, 'i'));
    expect(migration).toMatch(
      new RegExp(
        `create policy "[^"]+"\\s+on crm\\.${table}\\s+as restrictive\\s+for all\\s+to anon, authenticated\\s+using \\(false\\)\\s+with check \\(false\\);`,
        'i',
      ),
    );
  });

  it('stores money_entries in strictly positive whole cents with explicit direction and requires external_id on non-manual rows', () => {
    expect(migration).toMatch(/direction\s+text not null constraint crm_money_direction check \(direction in \('in', 'out'\)\)/i);
    expect(migration).toMatch(/amount_cents\s+bigint not null constraint crm_money_amount_positive check \(amount_cents > 0 and amount_cents < 100000000\)/i);
    expect(migration).toMatch(/constraint crm_messages_external_id_required check \(source = 'manual' or \(external_id is not null and btrim\(external_id\) <> ''\)\)/i);
    expect(migration).toMatch(/constraint crm_money_external_id_required check \(source = 'manual' or \(external_id is not null and btrim\(external_id\) <> ''\)\)/i);
  });

  it('keeps currencies separate in money summaries, uses calendar-month overview bounds, and cursor-pages crm_list_money', () => {
    const overview = fnDecl('crm_overview');
    expect(overview.body).toMatch(/'money_this_month'/);
    expect(overview.body).toMatch(/date_trunc\('month', current_date\)::date/);
    expect(overview.body).toMatch(/group by e\.currency/i);

    const byMonth = fnDecl('crm_money_by_month');
    expect(byMonth.header).toMatch(/currency text/i);
    expect(byMonth.body).toMatch(/group by 1, 2/i);

    const listMoney = fnDecl('crm_list_money');
    expect(listMoney.args).toMatch(/p_after_on date default null/i);
    expect(listMoney.args).toMatch(/p_after_id uuid default null/i);
    expect(listMoney.body).toMatch(/order by e\.occurred_on, e\.id/i);
  });

  it('resolves 2-year audit_log retention inside the append-only triggers without disabling triggers or using GUC bypasses', () => {
    const sqlNoComments = migration.replace(/--[^\n]*/g, '');
    expect(sqlNoComments).not.toMatch(/disable trigger/i);
    expect(sqlNoComments).not.toMatch(/current_setting\(/i);
    expect(migration).toMatch(/if tg_op = 'DELETE' and old\.at < now\(\) - interval '2 years' then/i);
    expect(migration).toMatch(/create trigger audit_no_update\s+before update or delete on crm\.audit_log/i);
    expect(migration).toMatch(/create trigger audit_no_truncate\s+before truncate on crm\.audit_log/i);
    expect(migration).toMatch(/revoke execute on function crm\.prune_audit_log\(\) from public, anon, authenticated, service_role;/i);
  });

  it.each(ADMIN_RPCS)('locks admin RPC public.%s behind public.is_admin() first and grants only to authenticated', (name) => {
    const fn = fnDecl(name);
    expect(fn.header).toMatch(/security definer/i);
    expect(fn.header).toMatch(/set search_path = ''/i);
    const trimmedBody = fn.body.replace(/^\s*(declare[\s\S]*?)?\bbegin\s+/i, '');
    expect(trimmedBody.startsWith('if not public.is_admin() then')).toBe(true);
    expect(fn.body).toMatch(/raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';/);
    expect(migration).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon, authenticated, service_role;`, 'i'));
    expect(migration).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`, 'i'));
  });

  it('writes an append-only audit_log row in admin writes and atomic inbox reads, and fails on missing message status update', () => {
    const listMessages = fnDecl('crm_list_messages');
    expect(listMessages.header).toMatch(/\bvolatile\b/i);
    expect(listMessages.body).toMatch(/insert into crm\.audit_log[\s\S]*'messages_view'/i);

    expect(fnDecl('crm_add_money').body).toMatch(/insert into crm\.audit_log/i);

    const statusBody = fnDecl('crm_set_message_status').body;
    expect(statusBody).toMatch(/if not found then\s+raise exception 'message not found' using errcode = 'P0002';/i);
    expect(statusBody).toMatch(/insert into crm\.audit_log/i);
  });

  it.each(INGEST_RPCS)('restricts ingestion RPC public.%s to service_role only', (name) => {
    const fn = fnDecl(name);
    expect(fn.header).toMatch(/security definer/i);
    expect(fn.header).toMatch(/set search_path = ''/i);
    expect(migration).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\)[^;]*?from public, anon, authenticated, service_role;`, 'i'));
    expect(migration).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\)[^;]*?to service_role;`, 'i'));
    expect(migration).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\)[^;]*?to (public|anon|authenticated)\\b`, 'i'));
  });

  it('includes pgTAP tests proving anon and non-admin callers can read nothing and call none of the CRM functions', () => {
    expect(pgTapTest).toContain('set local role anon;');
    expect(pgTapTest).toContain('set local role authenticated;');
    for (const table of CRM_TABLES) {
      expect(pgTapTest).toContain(`from crm.${table}`);
    }
    for (const fn of [...ADMIN_RPCS, ...INGEST_RPCS]) {
      expect(pgTapTest).toContain(`anon cannot call ${fn}`);
      expect(pgTapTest).toContain(`non-admin aal1 cannot call ${fn}`);
      expect(pgTapTest).toMatch(new RegExp(`select throws_ok\\([^;]*\\bpublic\\.${fn}\\([^;]*'non-admin aal2`, 'i'));
    }
    expect(pgTapTest).toContain('prune_audit_log deletes only rows older than 2 years');
    expect(pgTapTest).toContain('messages_view');
    expect(pgTapTest).toContain('crm_money_by_month aggregates per month and per currency without mixing currencies');
    expect(pgTapTest).toContain('cursor-paged crm_list_money walks all 4 entries');
  });
});
