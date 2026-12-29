import { describe, expect, it } from 'vitest';
import {
  buildAllVitalTrends,
  buildVitalTrend,
  classifyVitalFlag,
  getActiveOrders,
  getChartSnapshotAt,
  getMarByMedication,
  getMedicationTimeline,
  isValidIsoTimestamp,
  parseChart,
  recordMarAdministration,
  recordVitalReading,
  SAMPLE_PATIENT_CHART,
  validateChart,
  type PatientChart,
} from '../../src/islands/chart';

function cloneSample(): PatientChart {
  return structuredClone(SAMPLE_PATIENT_CHART);
}

describe('chart model (r5)', () => {
  describe('SAMPLE_PATIENT_CHART', () => {
    it('passes schema validation and is clearly labeled as a sample', () => {
      const result = validateChart(SAMPLE_PATIENT_CHART);
      expect(result).toEqual({ valid: true, errors: [] });
      expect(SAMPLE_PATIENT_CHART.status).toBe('sample');
      expect(SAMPLE_PATIENT_CHART.isSample).toBe(true);
      expect(SAMPLE_PATIENT_CHART.title.toLowerCase()).toContain('sample');
    });
  });

  describe('isValidIsoTimestamp', () => {
    it('accepts valid ISO-8601 timestamps with timezone', () => {
      expect(isValidIsoTimestamp('2026-01-01T08:00:00Z')).toBe(true);
      expect(isValidIsoTimestamp('2026-01-01T08:00:00.250Z')).toBe(true);
      expect(isValidIsoTimestamp('2026-01-01T08:00:00-05:00')).toBe(true);
    });

    it('rejects missing timezone, empty strings, and invalid dates', () => {
      expect(isValidIsoTimestamp('')).toBe(false);
      expect(isValidIsoTimestamp('2026-01-01')).toBe(false);
      expect(isValidIsoTimestamp('2026-01-01T08:00:00')).toBe(false);
      expect(isValidIsoTimestamp('2026-13-45T08:00:00Z')).toBe(false);
      expect(isValidIsoTimestamp(12345)).toBe(false);
    });

    it('rejects calendar dates that do not exist', () => {
      expect(isValidIsoTimestamp('2026-02-30T08:00:00Z')).toBe(false);
      expect(isValidIsoTimestamp('2026-02-29T08:00:00Z')).toBe(false);
      expect(isValidIsoTimestamp('2026-04-31T08:00:00-05:00')).toBe(false);
      expect(isValidIsoTimestamp('2028-02-29T08:00:00Z')).toBe(true);
    });
  });

  describe('validateChart and parseChart', () => {
    it('rejects non-object inputs', () => {
      expect(validateChart(null).valid).toBe(false);
      expect(validateChart([]).valid).toBe(false);
      expect(() => parseChart('not-a-chart')).toThrow(/Invalid patient chart/);
    });

    it('enforces sample labeling when status is sample', () => {
      const unlabeled = cloneSample();
      unlabeled.title = 'Chart A';
      unlabeled.patientLabel = 'Patient 01';
      const result = validateChart(unlabeled);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain(
        'sample charts must be clearly labeled with "sample" in title or patientLabel',
      );

      const wrongFlag = cloneSample();
      wrongFlag.isSample = false;
      expect(validateChart(wrongFlag).errors).toContain('isSample must be true when status is "sample"');
    });

    it('detects duplicate IDs across vitals, orders, and MAR', () => {
      const chart = cloneSample();
      chart.vitals.push({ ...chart.vitals[0]! });
      chart.orders.push({ ...chart.orders[0]! });
      chart.mar.push({ ...chart.mar[0]! });

      const result = validateChart(chart);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('vitals[5].id "sv-1" is duplicated');
      expect(result.errors).toContain('orders[3].id "ord-1" is duplicated');
      expect(result.errors).toContain('mar[3].id "mar-1" is duplicated');
    });

    it('rejects invalid referenceRanges where min exceeds max', () => {
      const chart = cloneSample();
      chart.referenceRanges = { 'sample-vital-a': { unit: 'sample-uA', min: 50, max: 10 } };
      const result = validateChart(chart);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('referenceRanges.sample-vital-a.min cannot exceed referenceRanges.sample-vital-a.max');
    });

    it('rejects mixed units within a vital series or against its reference range', () => {
      const mixed = cloneSample();
      delete mixed.referenceRanges;
      mixed.vitals[2]!.unit = 'sample-other';
      expect(validateChart(mixed).errors).toEqual([
        'vitals[2].unit "sample-other" does not match unit "sample-uA" for vitalKey "sample-vital-a"',
      ]);

      const offRange = cloneSample();
      offRange.referenceRanges!['sample-vital-b']!.unit = 'sample-other';
      expect(validateChart(offRange).errors).toContain(
        'vitals[3].unit "sample-uB" does not match unit "sample-other" for vitalKey "sample-vital-b"',
      );
    });

    it('requires updatedAt on completed, held, and discontinued orders', () => {
      for (const status of ['completed', 'held', 'discontinued'] as const) {
        const chart = cloneSample();
        chart.orders[0]!.status = status;
        expect(validateChart(chart).errors).toEqual([`orders[0].updatedAt is required when status is "${status}"`]);
      }
    });

    it('rejects orders with updatedAt earlier than orderedAt', () => {
      const chart = cloneSample();
      chart.orders[0]!.updatedAt = '2026-01-01T07:00:00Z';
      const result = validateChart(chart);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('orders[0].updatedAt cannot precede orders[0].orderedAt');
    });

    it('requires administeredAt for given/prn-given MAR entries and valid orderId references', () => {
      const chart = cloneSample();
      chart.mar[1]!.status = 'given';
      chart.mar[1]!.orderId = 'missing-order';
      const result = validateChart(chart);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('mar[1].administeredAt is required when status is "given"');
      expect(result.errors).toContain('mar[1].orderId "missing-order" does not match any order');
    });
  });

  describe('vital classification and trends', () => {
    it('classifies values against optional reference ranges', () => {
      const range = { unit: 'sample-uA', min: 10, max: 30 };
      expect(classifyVitalFlag(5, range)).toBe('low');
      expect(classifyVitalFlag(20, range)).toBe('normal');
      expect(classifyVitalFlag(35, range)).toBe('high');
      expect(classifyVitalFlag(99)).toBeUndefined();
    });

    it('gives no flag to a vital that has no reference range', () => {
      expect(classifyVitalFlag(99, { unit: 'sample-uA' })).toBeUndefined();
      const reading = { ...SAMPLE_PATIENT_CHART.vitals[0]!, flag: undefined };
      const trend = buildVitalTrend([reading], 'sample-vital-a');
      expect(trend!.points[0]!.flag).toBeUndefined();
    });

    it('keeps a stored flag that comes from the second number of a two-number vital', () => {
      const chart = cloneSample();
      chart.vitals[0] = { ...chart.vitals[0]!, value: 20, secondaryValue: 99, flag: 'high' };
      expect(validateChart(chart).errors).toEqual([]);
    });

    it('rejects a stored flag that contradicts its reference range', () => {
      for (const [value, flag] of [
        [50, 'normal'],
        [20, 'high'],
        [20, 'low'],
        [20, 'critical'],
        [5, 'high'],
      ] as const) {
        const chart = cloneSample();
        chart.vitals[0] = { ...chart.vitals[0]!, value, flag };
        expect(validateChart(chart).errors).toContain(
          `vitals[0].flag "${flag}" contradicts referenceRanges.sample-vital-a`,
        );
      }

      const critical = cloneSample();
      critical.vitals[0] = { ...critical.vitals[0]!, value: 50, flag: 'critical' };
      expect(validateChart(critical).valid).toBe(true);

      const noRange = cloneSample();
      delete noRange.referenceRanges;
      noRange.vitals[0]!.flag = 'high';
      expect(validateChart(noRange).valid).toBe(true);
    });

    it('builds chronological trend summaries even when readings are out of order', () => {
      const unsorted = [
        SAMPLE_PATIENT_CHART.vitals[2]!,
        SAMPLE_PATIENT_CHART.vitals[0]!,
        SAMPLE_PATIENT_CHART.vitals[1]!,
      ];
      const trend = buildVitalTrend(unsorted, 'sample-vital-a');
      expect(trend).not.toBeNull();
      expect(trend!.points.map((p) => p.id)).toEqual(['sv-1', 'sv-2', 'sv-3']);
      expect(trend!.min).toBe(18);
      expect(trend!.max).toBe(34);
      expect(trend!.previous?.value).toBe(24);
      expect(trend!.latest?.value).toBe(34);
      expect(trend!.delta).toBe(10);
      expect(trend!.direction).toBe('up');
    });

    it('supports steadyTolerance, downward direction, and time window filtering', () => {
      const steady = buildVitalTrend(SAMPLE_PATIENT_CHART.vitals, 'sample-vital-b');
      expect(steady?.delta).toBe(0);
      expect(steady?.direction).toBe('steady');

      const withTolerance = buildVitalTrend(SAMPLE_PATIENT_CHART.vitals, 'sample-vital-a', {
        steadyTolerance: 10,
      });
      expect(withTolerance?.direction).toBe('steady');

      const windowed = buildVitalTrend(SAMPLE_PATIENT_CHART.vitals, 'sample-vital-a', {
        from: '2026-01-01T09:00:00Z',
        to: '2026-01-01T11:00:00Z',
      });
      expect(windowed?.points.map((p) => p.id)).toEqual(['sv-2']);
      expect(windowed?.previous).toBeNull();
      expect(windowed?.delta).toBeNull();
      expect(windowed?.direction).toBeNull();

      expect(buildVitalTrend(SAMPLE_PATIENT_CHART.vitals, 'nonexistent')).toBeNull();
    });

    it('builds all vital trends and derives flags from chart referenceRanges when omitted', () => {
      const chart = cloneSample();
      chart.vitals[0] = {
        id: 'sv-low',
        vitalKey: 'sample-vital-a',
        label: 'Sample vital A',
        value: 5,
        unit: 'sample-uA',
        recordedAt: '2026-01-01T08:00:00Z',
      };
      const trends = buildAllVitalTrends(chart);
      expect(Object.keys(trends)).toEqual(['sample-vital-a', 'sample-vital-b']);
      expect(trends['sample-vital-a']!.points[0]!.flag).toBe('low');
    });
  });

  describe('orders, MAR, snapshots, and immutable updates', () => {
    it('filters active orders and retrieves medication timelines', () => {
      const activeAll = getActiveOrders(SAMPLE_PATIENT_CHART.orders);
      expect(activeAll.map((o) => o.id)).toEqual(['ord-1', 'ord-2']);

      const activeMed = getActiveOrders(SAMPLE_PATIENT_CHART.orders, 'medication');
      expect(activeMed.map((o) => o.id)).toEqual(['ord-1']);

      const marEntries = getMarByMedication(SAMPLE_PATIENT_CHART.mar, 'sample-med-a');
      expect(marEntries.map((m) => m.id)).toEqual(['mar-1', 'mar-2']);

      const timeline = getMedicationTimeline(SAMPLE_PATIENT_CHART, 'sample-med-a');
      expect(timeline.order?.id).toBe('ord-1');
      expect(timeline.entries).toHaveLength(2);
    });

    it('computes point-in-time chart snapshots', () => {
      const snapshot = getChartSnapshotAt(SAMPLE_PATIENT_CHART, '2026-01-01T10:30:00Z');
      expect(snapshot.latestVitals['sample-vital-a']?.id).toBe('sv-2');
      expect(snapshot.latestVitals['sample-vital-b']?.id).toBe('sv-4');
      expect(snapshot.orders.map((o) => o.id)).toEqual(['ord-1', 'ord-3', 'ord-2']);
      expect(snapshot.mar.map((m) => m.id)).toEqual(['mar-1']);

      expect(() => getChartSnapshotAt(SAMPLE_PATIENT_CHART, 'bad-time')).toThrow(/Invalid snapshot timestamp/);
    });

    it('does not reveal a later order update in a snapshot', () => {
      const before = getChartSnapshotAt(SAMPLE_PATIENT_CHART, '2026-01-01T09:00:00Z');
      const order = before.orders.find((o) => o.id === 'ord-3');
      expect(order?.status).toBe('active');
      expect(order?.updatedAt).toBeUndefined();

      const after = getChartSnapshotAt(SAMPLE_PATIENT_CHART, '2026-01-01T09:30:00Z');
      expect(after.orders.find((o) => o.id === 'ord-3')).toEqual(SAMPLE_PATIENT_CHART.orders[2]);
      expect(SAMPLE_PATIENT_CHART.orders[2]!.status).toBe('completed');
    });

    it('shows a dose that is due but given later as not yet given', () => {
      const chart = cloneSample();
      chart.mar[0]!.administeredAt = '2026-01-01T10:00:00Z';

      const before = getChartSnapshotAt(chart, '2026-01-01T09:00:00Z');
      expect(before.mar.map((m) => m.id)).toEqual(['mar-1']);
      expect(before.mar[0]!.status).toBe('scheduled');
      expect(before.mar[0]!.administeredAt).toBeUndefined();
      expect(before.mar[0]!.note).toBeUndefined();

      const after = getChartSnapshotAt(chart, '2026-01-01T10:00:00Z');
      expect(after.mar[0]).toEqual(chart.mar[0]);
      expect(chart.mar[0]!.status).toBe('given');
    });

    it('does not reveal a held, refused, or missed outcome before it was recorded', () => {
      for (const status of ['held', 'refused', 'missed'] as const) {
        const chart = recordMarAdministration(cloneSample(), 'mar-2', {
          status,
          outcomeAt: '2026-01-01T16:00:00Z',
          note: 'Sample outcome note',
        });

        const before = getChartSnapshotAt(chart, '2026-01-01T14:00:00Z').mar.find((m) => m.id === 'mar-2');
        expect(before?.status).toBe('scheduled');
        expect(before?.outcomeAt).toBeUndefined();
        expect(before?.note).toBeUndefined();

        const after = getChartSnapshotAt(chart, '2026-01-01T16:00:00Z').mar.find((m) => m.id === 'mar-2');
        expect(after).toEqual(chart.mar.find((m) => m.id === 'mar-2'));
        expect(after?.status).toBe(status);
      }
    });

    it('requires a recorded time for held, refused, and missed entries', () => {
      for (const status of ['held', 'refused', 'missed'] as const) {
        const chart = cloneSample();
        chart.mar[1]!.status = status;
        expect(validateChart(chart).errors).toContain(
          `mar[1].outcomeAt or administeredAt is required when status is "${status}"`,
        );
        chart.mar[1]!.administeredAt = '2026-01-01T14:10:00Z';
        expect(validateChart(chart).errors).toEqual([]);
      }

      const badTime = cloneSample();
      badTime.mar[1]!.outcomeAt = 'later';
      expect(validateChart(badTime).errors).toContain('mar[1].outcomeAt must be a valid ISO-8601 timestamp');
    });

    it('drops a stale outcome time when a held dose is later given', () => {
      const held = recordMarAdministration(cloneSample(), 'mar-2', {
        status: 'held',
        outcomeAt: '2026-01-01T14:00:00Z',
      });
      const given = recordMarAdministration(held, 'mar-2', {
        status: 'given',
        administeredAt: '2026-01-01T15:00:00Z',
      });
      expect(given.mar[1]!.outcomeAt).toBeUndefined();
    });

    it('drops the previous status times and note on a status change', () => {
      expect(() => recordMarAdministration(cloneSample(), 'mar-1', { status: 'held' })).toThrow(
        /outcomeAt or administeredAt is required/,
      );

      const reset = recordMarAdministration(cloneSample(), 'mar-1', { status: 'scheduled' }).mar[0]!;
      expect(reset.status).toBe('scheduled');
      expect(reset.administeredAt).toBeUndefined();
      expect(reset.note).toBeUndefined();

      const held = recordMarAdministration(cloneSample(), 'mar-1', {
        status: 'held',
        outcomeAt: '2026-01-01T08:30:00Z',
      }).mar[0]!;
      expect(held.administeredAt).toBeUndefined();
      expect(held.note).toBeUndefined();

      expect(() => recordMarAdministration(cloneSample(), 'mar-3', { status: 'given' })).toThrow(
        /administeredAt is required/,
      );

      const same = recordMarAdministration(cloneSample(), 'mar-1', { status: 'given' }).mar[0]!;
      expect(same).toEqual(SAMPLE_PATIENT_CHART.mar[0]);
    });

    it('sorts held, refused, and missed entries by the time the outcome was recorded', () => {
      const chart = cloneSample();
      chart.mar[2]!.medicationId = 'sample-med-a';
      chart.mar[2]!.scheduledAt = '2026-01-01T07:00:00Z';
      chart.mar[2]!.outcomeAt = '2026-01-01T15:00:00Z';
      expect(getMarByMedication(chart.mar, 'sample-med-a').map((m) => m.id)).toEqual(['mar-1', 'mar-2', 'mar-3']);
    });

    it('keeps a vital with the key __proto__ in trends and snapshots', () => {
      const chart = cloneSample();
      chart.vitals.push({
        id: 'sv-proto',
        vitalKey: '__proto__',
        label: 'Sample vital P',
        value: 1,
        unit: 'sample-uP',
        recordedAt: '2026-01-01T08:00:00Z',
      });
      expect(Object.keys(buildAllVitalTrends(chart))).toContain('__proto__');
      const snapshot = getChartSnapshotAt(chart, '2026-01-01T09:00:00Z');
      expect(Object.keys(snapshot.latestVitals)).toContain('__proto__');
    });

    it('records new vital readings and MAR administrations immutably', () => {
      const chart = cloneSample();
      const withVital = recordVitalReading(chart, {
        id: 'sv-6',
        vitalKey: 'sample-vital-a',
        label: 'Sample vital A',
        value: 22,
        unit: 'sample-uA',
        recordedAt: '2026-01-01T13:00:00Z',
        flag: 'normal',
      });
      expect(chart.vitals).toHaveLength(5);
      expect(withVital.vitals).toHaveLength(6);
      expect(buildVitalTrend(withVital.vitals, 'sample-vital-a')?.direction).toBe('down');

      const withMar = recordMarAdministration(withVital, 'mar-2', {
        status: 'given',
        administeredAt: '2026-01-01T14:05:00Z',
        note: 'Sample MAR note 2',
      });
      expect(withVital.mar[1]!.status).toBe('scheduled');
      expect(withMar.mar[1]!.status).toBe('given');
      expect(withMar.mar[1]!.administeredAt).toBe('2026-01-01T14:05:00Z');

      expect(() =>
        recordMarAdministration(chart, 'unknown-id', { status: 'held' }),
      ).toThrow(/not found/);
    });
  });
});
