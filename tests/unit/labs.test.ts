import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LAB_FLAG_PRESENTATIONS,
  LAB_FLAGS,
  computeAnalyteTrend,
  evaluateLabFlag,
  formatFlagBadge,
  formatLabValue,
  formatReferenceRange,
  getFlagPresentation,
  labsProblems,
  labsRecordSchema,
  parseLabsRecord,
  referenceRangeSchema,
  summarizePanel,
  type LabAnalyte,
  type LabsRecord,
} from '../../src/islands/labs.ts';

const samplePath = fileURLToPath(new URL('../fixtures/labs.sample.json', import.meta.url));
const sampleJson = JSON.parse(readFileSync(samplePath, 'utf8')) as unknown;

describe('labs model (r3)', () => {
  it('validates the labeled non-clinical sample fixture', () => {
    const parsed = parseLabsRecord(sampleJson);
    expect(parsed.status).toBe('sample');
    expect(parsed.label.toLowerCase()).toContain('sample');
    expect(parsed.panels).toHaveLength(2);
    expect(labsProblems(parsed)).toEqual([]);
  });

  describe('evaluateLabFlag', () => {
    const range = { criticalLow: 5, low: 10, high: 20, criticalHigh: 30 };

    it('classifies normal, low, high, critical-low, and critical-high boundaries', () => {
      expect(evaluateLabFlag(5, range)).toBe('critical-low');
      expect(evaluateLabFlag(4.5, range)).toBe('critical-low');
      expect(evaluateLabFlag(5.1, range)).toBe('low');
      expect(evaluateLabFlag(9.9, range)).toBe('low');
      expect(evaluateLabFlag(10, range)).toBe('normal');
      expect(evaluateLabFlag(15, range)).toBe('normal');
      expect(evaluateLabFlag(20, range)).toBe('normal');
      expect(evaluateLabFlag(20.1, range)).toBe('high');
      expect(evaluateLabFlag(29.9, range)).toBe('high');
      expect(evaluateLabFlag(30, range)).toBe('critical-high');
      expect(evaluateLabFlag(35, range)).toBe('critical-high');
    });

    it('supports one-sided reference ranges', () => {
      expect(evaluateLabFlag(9, { low: 10 })).toBe('low');
      expect(evaluateLabFlag(10, { low: 10 })).toBe('normal');
      expect(evaluateLabFlag(50, { high: 40 })).toBe('high');
      expect(evaluateLabFlag(40, { high: 40 })).toBe('normal');
    });

    it('throws RangeError on non-finite values', () => {
      expect(() => evaluateLabFlag(Number.NaN, range)).toThrow(RangeError);
      expect(() => evaluateLabFlag(Number.POSITIVE_INFINITY, range)).toThrow(RangeError);
    });
  });

  describe('non-colour flag presentations', () => {
    it('gives every flag a unique code, label, icon, and ariaLabel without relying on colour', () => {
      const codes = new Set<string>();
      const labels = new Set<string>();
      const icons = new Set<string>();

      for (const flag of LAB_FLAGS) {
        const p = getFlagPresentation(flag);
        expect(p).toEqual(LAB_FLAG_PRESENTATIONS[flag]);
        expect(p.code.length).toBeGreaterThan(0);
        expect(p.label.length).toBeGreaterThan(0);
        expect(p.icon.length).toBeGreaterThan(0);
        expect(p.ariaLabel.length).toBeGreaterThan(0);
        expect(Object.keys(p)).not.toContain('color');
        expect(Object.keys(p)).not.toContain('colour');

        codes.add(p.code);
        labels.add(p.label);
        icons.add(p.icon);
      }

      expect(codes.size).toBe(LAB_FLAGS.length);
      expect(labels.size).toBe(LAB_FLAGS.length);
      expect(icons.size).toBe(LAB_FLAGS.length);
    });

    it('formats badges and values with text + icon + unit', () => {
      expect(formatFlagBadge('critical-high')).toBe('⇈ Critical High (CH)');
      expect(formatFlagBadge('low')).toBe('↓ Low (L)');
      expect(formatLabValue(32, 'units/L', 'critical-high')).toBe('32 units/L [⇈ Critical High (CH)]');
    });

    it('formats two-sided and one-sided reference ranges', () => {
      expect(formatReferenceRange({ low: 10, high: 20 }, 'units/L')).toBe('10–20 units/L');
      expect(formatReferenceRange({ low: 10 }, 'units/L')).toBe('≥ 10 units/L');
      expect(formatReferenceRange({ high: 20 }, 'units/L')).toBe('≤ 20 units/L');
      expect(formatReferenceRange({ low: 1, high: 5 })).toBe('1–5');
    });
  });

  describe('computeAnalyteTrend', () => {
    it('sorts readings chronologically and computes deltas and direction', () => {
      const analyte: LabAnalyte = {
        id: 'a-rising',
        name: 'Sample Rising',
        unit: 'units/L',
        referenceRange: { low: 10, high: 20, criticalHigh: 30 },
        readings: [
          { id: 'r3', timepointId: 'tp3', stayMinutes: 720, recordedAt: '2026-01-01T20:00:00Z', value: 31 },
          { id: 'r1', timepointId: 'tp1', stayMinutes: 0, recordedAt: '2026-01-01T08:00:00Z', value: 12 },
          { id: 'r2', timepointId: 'tp2', stayMinutes: 360, recordedAt: '2026-01-01T14:00:00Z', value: 22 },
        ],
      };

      const trend = computeAnalyteTrend(analyte);
      expect(trend.direction).toBe('rising');
      expect(trend.baseline.value).toBe(12);
      expect(trend.latest.value).toBe(31);
      expect(trend.latest.flag).toBe('critical-high');
      expect(trend.netDelta).toBe(19);
      expect(trend.hasAbnormal).toBe(true);
      expect(trend.hasCritical).toBe(true);
      expect(trend.points.map((p) => p.deltaFromPrevious)).toEqual([null, 10, 9]);
      expect(trend.points.map((p) => p.deltaFromBaseline)).toEqual([0, 10, 19]);
      expect(trend.trendSummary).toContain('Rising (12 → 22 → 31 units/L, +19; latest ⇈ Critical High (CH))');
    });

    it('detects falling, fluctuating, stable, and single trends', () => {
      const sample = parseLabsRecord(sampleJson);
      const sa1 = sample.panels[0]!.analytes[0]!;
      const sa2 = sample.panels[0]!.analytes[1]!;
      const sa3 = sample.panels[1]!.analytes[0]!;

      expect(computeAnalyteTrend(sa1).direction).toBe('falling');
      expect(computeAnalyteTrend(sa1).netDelta).toBe(-16);
      expect(computeAnalyteTrend(sa2).direction).toBe('fluctuating');
      expect(computeAnalyteTrend(sa3).direction).toBe('stable');
      expect(computeAnalyteTrend(sa1, { upToStayMinutes: 0 }).direction).toBe('single');
    });

    it('throws when no readings exist up to the requested cutoff', () => {
      const sample = parseLabsRecord(sampleJson);
      const sa1 = sample.panels[0]!.analytes[0]!;
      expect(() => computeAnalyteTrend(sa1, { upToStayMinutes: -1 })).toThrow();
    });
  });

  describe('summarizePanel', () => {
    it('computes panel counts across stay cutoffs', () => {
      const sample = parseLabsRecord(sampleJson);
      const panelA = sample.panels[0]!;

      const arrival = summarizePanel(panelA, { upToStayMinutes: 0 });
      expect(arrival.totalAnalytes).toBe(2);
      expect(arrival.normalCount).toBe(0);
      expect(arrival.abnormalCount).toBe(2);
      expect(arrival.criticalCount).toBe(1);
      expect(arrival.criticalAnalyteIds).toEqual(['sample-analyte-1']);

      const hour6 = summarizePanel(panelA, { upToStayMinutes: 360 });
      expect(hour6.criticalCount).toBe(1);
      expect(hour6.criticalAnalyteIds).toEqual(['sample-analyte-2']);

      const day2 = summarizePanel(panelA, { upToStayMinutes: 1440 });
      expect(day2.normalCount).toBe(2);
      expect(day2.abnormalCount).toBe(0);
      expect(day2.criticalCount).toBe(0);
    });
  });

  describe('schema and semantic validation', () => {
    it('rejects sample records missing "sample" in label', () => {
      const bad: LabsRecord = structuredClone(parseLabsRecord(sampleJson));
      bad.label = 'Real looking label without keyword';
      expect(labsRecordSchema.safeParse(bad).success).toBe(false);
    });

    it('rejects invalid reference range ordering and empty ranges', () => {
      const base = parseLabsRecord(sampleJson);

      const emptyRange = structuredClone(base);
      emptyRange.panels[0]!.analytes[0]!.referenceRange = {};
      expect(labsRecordSchema.safeParse(emptyRange).success).toBe(false);

      const inverted = structuredClone(base);
      inverted.panels[0]!.analytes[0]!.referenceRange = { low: 25, high: 10 };
      expect(labsRecordSchema.safeParse(inverted).success).toBe(false);

      const badCritLow = structuredClone(base);
      badCritLow.panels[0]!.analytes[0]!.referenceRange = { criticalLow: 12, low: 10, high: 20 };
      expect(labsRecordSchema.safeParse(badCritLow).success).toBe(false);

      const badCritHigh = structuredClone(base);
      badCritHigh.panels[0]!.analytes[0]!.referenceRange = { low: 10, high: 20, criticalHigh: 20 };
      expect(labsRecordSchema.safeParse(badCritHigh).success).toBe(false);
    });

    it('rejects critical thresholds that cross the opposite bound of a one-sided range', () => {
      const range = referenceRangeSchema;
      expect(range.safeParse({ high: 20, criticalLow: 25 }).success).toBe(false);
      expect(range.safeParse({ high: 20, criticalLow: 20 }).success).toBe(false);
      expect(range.safeParse({ low: 10, criticalHigh: 5 }).success).toBe(false);
      expect(range.safeParse({ low: 10, criticalHigh: 10 }).success).toBe(false);
      expect(range.safeParse({ high: 20, criticalLow: 5 }).success).toBe(true);
      expect(range.safeParse({ low: 10, criticalHigh: 30 }).success).toBe(true);
    });

    it('rejects mismatched reading flags, unknown timepoints, and duplicate IDs', () => {
      const base = parseLabsRecord(sampleJson);

      const wrongFlag = structuredClone(base);
      wrongFlag.panels[0]!.analytes[0]!.readings[0]!.flag = 'normal';
      expect(labsRecordSchema.safeParse(wrongFlag).success).toBe(false);

      const badTp = structuredClone(base);
      badTp.panels[0]!.analytes[0]!.readings[0]!.timepointId = 'tp-missing';
      expect(labsRecordSchema.safeParse(badTp).success).toBe(false);

      const badMinutes = structuredClone(base);
      badMinutes.panels[0]!.analytes[0]!.readings[0]!.stayMinutes = 999;
      expect(labsRecordSchema.safeParse(badMinutes).success).toBe(false);

      const dupReading = structuredClone(base);
      dupReading.panels[0]!.analytes[1]!.readings[0]!.id = dupReading.panels[0]!.analytes[0]!.readings[0]!.id;
      expect(labsRecordSchema.safeParse(dupReading).success).toBe(false);
    });
  });
});
