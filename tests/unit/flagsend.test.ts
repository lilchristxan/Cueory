import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { site } from '../../src/config/site';
import { PATIENT_INFO_WARNING } from '../../src/islands/flag';
import { SignedOutReportHelp } from '../../src/islands/FlagForm';
import { makeSend, type FlagRpc } from '../../src/islands/flagsend';
import type { FlagReport } from '../../src/islands/flag';
import type { FlagArgs } from '../../src/islands/flagsubmit';
import { buildFlagContext } from '../../src/islands/flagcontext';

const id = '11111111-1111-4111-8111-111111111111';
const itemId = '22222222-2222-4222-8222-222222222222';
const versionId = '33333333-3333-4333-8333-333333333333';
const good: FlagReport = { page: '/learn/study-skills', reason: 'typo', comment: 'a spelling issue' };

/** A fake RPC in these tests never needs a network connection. */
function stub(result: { data: unknown; error: unknown } = { data: id, error: null }) {
  const rpc = vi.fn(async (_name: string, _args: FlagArgs) => result);
  return { rpc, send: makeSend(rpc as unknown as FlagRpc) };
}

describe('makeSend for submit_flag', () => {
  it('sends a validated page-only report with exactly the database arguments', async () => {
    const { rpc, send } = stub();
    expect(await send(good)).toBe('sent');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('submit_flag_with_context', {
      page: '/learn/study-skills', item_id: null, item_version_id: null,
      reason: 'typo', comment: 'a spelling issue', page_url: null, context: null,
    });
  });

  it('preserves a real question UUID pair without changing the report', async () => {
    const { rpc, send } = stub();
    const report = Object.freeze({ ...good, itemId, itemVersionId: versionId });
    expect(await send(report)).toBe('sent');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('submit_flag_with_context', {
      page: good.page, item_id: itemId, item_version_id: versionId,
      reason: good.reason, comment: good.comment, page_url: null, context: null,
    });
    expect(report).toEqual({ ...good, itemId, itemVersionId: versionId });
  });

  it('does not send an invalid report, incomplete item context, or a sample slug to a UUID RPC', async () => {
    const { rpc, send } = stub();
    expect(await send({ ...good, page: '//other.example' })).toBe('failed');
    expect(await send({ ...good, reason: 'unknown' as FlagReport['reason'] })).toBe('failed');
    expect(await send({ ...good, itemId })).toBe('failed');
    expect(await send({ ...good, itemId: 'sample_item', itemVersionId: versionId })).toBe('failed');
    expect(await send({ ...good, itemId, itemVersionId: 'not-a-uuid' })).toBe('failed');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends the exact page address and device details with the report', async () => {
    const { rpc, send } = stub();
    const context = buildFlagContext({
      now: new Date('2026-12-01T09:22:05Z'), timezoneOffsetMinutes: 420, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile/15E148 Safari/604.1',
      viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, pixelRatio: 3, prefersDark: false, reducedMotion: false,
      rootFontPx: 16, language: 'en-US', online: true, signedIn: true, buildId: 'abc123',
    });
    expect(await send({ ...good, pageUrl: 'https://cueory.app/learn/study-skills#top', context })).toBe('sent');
    expect(rpc).toHaveBeenCalledWith('submit_flag_with_context', {
      page: '/learn/study-skills', item_id: null, item_version_id: null, reason: 'typo', comment: 'a spelling issue',
      page_url: 'https://cueory.app/learn/study-skills#top', context,
    });
  });

  it('refuses a page address with a query or a token before anything is sent', async () => {
    const { rpc, send } = stub();
    expect(await send({ ...good, pageUrl: 'https://cueory.app/signin?code=abc' })).toBe('failed');
    expect(await send({ ...good, pageUrl: 'https://cueory.app/x#access_token=abc' })).toBe('failed');
    expect(await send({ ...good, context: { app: 'x' } as never })).toBe('failed');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('falls back to plain submit_flag when the database does not have the new function yet', async () => {
    const rpc = vi.fn(async (name: string, _args?: unknown) => name === 'submit_flag_with_context'
      ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
      : { data: id, error: null });
    // Not 'sent': the page address and device details were not saved, and the form must not say they were.
    expect(await makeSend(rpc as unknown as FlagRpc)({ ...good, pageUrl: 'https://cueory.app/x' })).toBe('sent-basic');
    expect(rpc.mock.calls.map(call => call[0])).toEqual(['submit_flag_with_context', 'submit_flag']);
    expect(rpc.mock.calls[1]![1]).toEqual({ page: '/learn/study-skills', item_id: null, item_version_id: null, reason: 'typo', comment: 'a spelling issue' });
  });

  it('maps the database rate limit to too-many through studentMessage', async () => {
    const { send } = stub({ data: null, error: { code: '54000', message: 'that is a lot of reports; please try again later' } });
    expect(await send(good)).toBe('too-many');
  });

  it.each([
    ['sign in to send a report', 'Please sign in to send a report.'],
    ['confirm your email to use this', 'Please confirm your email to send a report — look for the link in your inbox.'],
    ['that question was not found', 'That question could not be found — it may have been removed.'],
  ])('passes a known refusal (%s) on as its plain sentence', async (raw, sentence) => {
    expect(await stub({ data: null, error: { message: raw } }).send(good)).toEqual({ message: sentence });
  });

  it.each([
    { data: null, error: { code: '23505', message: 'internal database details' } },
    { data: null, error: null },
    { data: false, error: null },
    { data: 'not-an-id', error: null },
  ])('returns failed rather than claiming an unsuccessful report was sent', async reply => {
    expect(await stub(reply).send(good)).toBe('failed');
  });

  it('does not expose network exceptions', async () => {
    const rpc = (async () => { throw new Error('a private connection error'); }) as unknown as FlagRpc;
    expect(await makeSend(rpc)(good)).toBe('failed');
  });
});

describe('signed-out report help', () => {
  it('shows the configured email address as a mailto link without a send button', () => {
    const html = renderToStaticMarkup(createElement(SignedOutReportHelp, { page: '/play/pillo' }));
    expect(html).toContain('Email us at');
    expect(html).toContain("we&#x27;ll read it");
    expect(html).not.toContain('account');
    expect(html).toContain('href="mailto:' + site.contactEmail + '?subject=');
    expect(html).toContain('play%2Fpillo');
    expect(html).toContain(site.contactEmail);
    expect(html).toContain(PATIENT_INFO_WARNING.split("'")[1]); // the text after the apostrophe, which React escapes
    expect(html).not.toMatch(/<button\b/i);
    expect(html).not.toContain('type="submit"');
  });
});
