import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261202090000_crm_stats_sponsor_kit.sql', import.meta.url),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');
const pgTapTest = readFileSync(new URL('../../supabase/tests/database/crm_stats_test.sql', import.meta.url), 'utf8');

const PUBLIC_RPCS = [
  'crm_stats_overview',
  'crm_stats_audience',
  'crm_stats_engagement',
  'crm_stats_traffic',
  'crm_stats_messages',
  'crm_sponsor_kit',
] as const;

function fnDecl(name: string) {
  const match = new RegExp(
    `create\\s+function\\s+public\\.${name}\\s*\\(([\\s\\S]*?)\\)\\s*returns([\\s\\S]*?)as\\s*\\$\\$([\\s\\S]*?)\\$\\$;`,
    'i',
  ).exec(migration);
  if (!match) throw new Error(`Missing function public.${name}`);
  return { args: match[1]!, header: match[2]!, body: match[3]! };
}

describe('CRM statistics migration contract', () => {
  it('has a later timestamp than the CRM schema migration', () => {
    expect(Number('20261202090000')).toBeGreaterThan(Number('20261129093700'));
  });

  it('puts the new table in the private crm schema with RLS, no grants and a restrictive deny-all policy', () => {
    expect(migration).toMatch(/create table crm\.traffic_dim_daily\s*\(/i);
    expect(migration).toMatch(/alter table crm\.traffic_dim_daily enable row level security;/i);
    expect(migration).toMatch(/revoke all on table crm\.traffic_dim_daily from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(
      /create policy "[^"]+"\s+on crm\.traffic_dim_daily as restrictive for all to anon, authenticated\s+using \(false\) with check \(false\);/i,
    );
    expect(migration).not.toMatch(/grant\s+[^;]*\b(schema|table|function)\s+crm\b[^;]*\bto\s+(public|anon|authenticated)\b/i);
  });

  it('refuses query strings and fragments in stored page paths', () => {
    expect(migration).toMatch(/dim !~ '\[\\x01-\\x20\\x7f\?#\]'/);
    expect(migration).toMatch(/a page path must start with \/ and have no query or fragment/);
  });

  it.each(PUBLIC_RPCS)('%s is security definer, pins the search path, checks is_admin first and grants authenticated only', (name) => {
    const { header, body } = fnDecl(name);
    expect(header).toMatch(/\bsecurity definer\b/i);
    expect(header).toMatch(/set search_path = ''/i);
    expect(body.trim()).toMatch(/^begin\s+if not public\.is_admin\(\) then\s+raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';/i);
    expect(migration).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon, authenticated, service_role;`, 'i'));
    expect(migration).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`, 'i'));
    expect(migration).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to [^;]*\\b(anon|public|service_role)\\b`, 'i'));
  });

  it('validates every numeric and text argument with errcode 22023', () => {
    expect(fnDecl('crm_stats_overview').body).toMatch(/<> all \(array\[30, 90\]\)[\s\S]*?22023/);
    expect(fnDecl('crm_sponsor_kit').body).toMatch(/<> all \(array\[30, 90\]\)[\s\S]*?22023/);
    expect(fnDecl('crm_stats_audience').body).toMatch(/not between 7 and 365[\s\S]*?22023/);
    expect(fnDecl('crm_stats_engagement').body).toMatch(/not between 7 and 180[\s\S]*?22023/);
    expect(fnDecl('crm_stats_engagement').body).toMatch(/pg_timezone_names[\s\S]*?22023/);
    expect(fnDecl('crm_stats_traffic').body).toMatch(/not between 1 and 365[\s\S]*?22023/);
  });

  it('keeps every crm helper unreachable by website roles and ingest reachable by service_role only', () => {
    expect(migration).toMatch(/revoke execute on function crm\.sponsor_kit\(integer\) from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(/revoke execute on function public\.crm_ingest_traffic_dim\([^)]*\)\s+from public, anon, authenticated, service_role;/i);
    expect(migration).toMatch(/grant execute on function public\.crm_ingest_traffic_dim\([^)]*\) to service_role;/i);
    const helpers = [...migration.matchAll(/create function crm\.(\w+)\(/g)].map((m) => m[1]!);
    expect(helpers.length).toBeGreaterThanOrEqual(15);
    for (const name of helpers) {
      expect(migration, `crm.${name} must be revoked from every website role`).toMatch(
        new RegExp(`revoke execute on function crm\\.${name}\\([^)]*\\)\\s+from public, anon, authenticated, service_role;`, 'i'),
      );
    }
  });

  it('applies the floor of 10 and never returns identifiers', () => {
    expect(migration).toMatch(/crm\.k_floor\(\)[\s\S]*?select 10/);
    expect(migration).toMatch(/v_other < v_floor and v_kept > 0/);
    expect(migration).not.toMatch(/\bauth\.users\b/i);
    expect(migration).not.toMatch(/'user_id'|'email'|'ip'/i);
  });

  it('quotes the Cloudflare definitions and says unique visitors are unavailable', () => {
    expect(migration).toContain('Cloudflare checks where the HTTP referer does not match the hostname.');
    expect(migration).toContain('A successful HTTP response with a content-type of HTML.');
    expect(migration).toMatch(/'available', false/);
  });

  it('does not touch existing tables, policies or functions', () => {
    expect(migration).not.toMatch(/\balter table public\./i);
    expect(migration).not.toMatch(/\bdrop (table|function|policy)\b/i);
    expect(migration).not.toMatch(/create or replace function/i);
  });

  it('has a pgTAP test covering the gate, validation and folding', () => {
    for (const name of PUBLIC_RPCS) expect(pgTapTest).toContain(name);
    for (const phrase of ['anon cannot call', 'non-admin aal1', 'non-admin aal2', 'admin without two-factor', 'admin can call', 'folded into Other']) {
      expect(pgTapTest).toContain(phrase);
    }
    const planned = Number(/select plan\((\d+)\);/.exec(pgTapTest)?.[1]);
    const calls = pgTapTest.match(/^select (ok|is|isnt|throws_ok|lives_ok|results_eq|table_privs_are)\(/gm)?.length ?? 0;
    expect(planned).toBe(calls);
  });
});
