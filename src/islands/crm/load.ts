/** One screen's worth of numbers, asked of a `CrmSource` and turned into what the screen draws. Testable with a fake source. */
import type { Days } from './interpret';
import type { CrmSource } from './source';
import { audienceView, daysToAsk, engagementView, kitView, messagesView, moneyView, overviewView, trafficView, type KitView, type ScreenId, type ScreenView } from './view';

export type Loaded =
  | { kind: 'screen'; view: ScreenView }
  | { kind: 'kit'; kit: KitView }
  | { kind: 'refused' }
  | { kind: 'failed' };

export async function loadScreen(source: CrmSource, screen: ScreenId, chosen: Days): Promise<Loaded> {
  const days = daysToAsk(screen, chosen) ?? 30;
  try {
    switch (screen) {
      case 'overview': return unwrap(await source.call('crm_stats_overview', { p_days: days as 30 | 90 }), overviewView);
      case 'audience': return unwrap(await source.call('crm_stats_audience', { p_days: days }), audienceView);
      case 'engagement': return unwrap(await source.call('crm_stats_engagement', { p_days: days }), engagementView);
      case 'traffic': return unwrap(await source.call('crm_stats_traffic', { p_days: days }), trafficView);
      case 'messages': return unwrap(await source.call('crm_stats_messages', {}), messagesView);
      case 'money': return unwrap(await source.call('crm_money_by_month', { p_months: 12 }), moneyView);
      case 'sponsor-kit': {
        const r = await source.call('crm_sponsor_kit', { p_days: days as 30 | 90 });
        return r.kind === 'ok' ? { kind: 'kit', kit: kitView(r.value) } : { kind: r.kind };
      }
    }
  } catch {
    // A shape the screen cannot draw is a failure, never a half-drawn page.
    return { kind: 'failed' };
  }
}

function unwrap<T>(r: { kind: 'ok'; value: T } | { kind: 'refused' } | { kind: 'failed' }, build: (v: T) => ScreenView): Loaded {
  return r.kind === 'ok' ? { kind: 'screen', view: build(r.value) } : { kind: r.kind };
}
