import { z } from 'astro/zod';

/**
 * Labs model (`r3` in #1565): panels, values with units, reference ranges,
 * high/low/critical flags, and trends across a patient stay.
 *
 * Accessibility invariant: flags are NEVER represented by colour alone. Every
 * flag carries an explicit short code, text label, directional/severity icon,
 * and screen-reader description.
 */

export const LAB_FLAGS = [
  'normal',
  'low',
  'high',
  'critical-low',
  'critical-high',
] as const;

export type LabFlag = (typeof LAB_FLAGS)[number];

export const LAB_TREND_DIRECTIONS = [
  'single',
  'stable',
  'rising',
  'falling',
  'fluctuating',
] as const;

export type LabTrendDirection = (typeof LAB_TREND_DIRECTIONS)[number];

export interface LabFlagPresentation {
  flag: LabFlag;
  code: string;
  label: string;
  icon: string;
  severity: 0 | 1 | 2;
  isAbnormal: boolean;
  isCritical: boolean;
  ariaLabel: string;
}

export const LAB_FLAG_PRESENTATIONS: Record<LabFlag, LabFlagPresentation> = {
  normal: {
    flag: 'normal',
    code: 'N',
    label: 'Normal',
    icon: '•',
    severity: 0,
    isAbnormal: false,
    isCritical: false,
    ariaLabel: 'Normal (within reference range)',
  },
  low: {
    flag: 'low',
    code: 'L',
    label: 'Low',
    icon: '↓',
    severity: 1,
    isAbnormal: true,
    isCritical: false,
    ariaLabel: 'Low (below reference range)',
  },
  high: {
    flag: 'high',
    code: 'H',
    label: 'High',
    icon: '↑',
    severity: 1,
    isAbnormal: true,
    isCritical: false,
    ariaLabel: 'High (above reference range)',
  },
  'critical-low': {
    flag: 'critical-low',
    code: 'CL',
    label: 'Critical Low',
    icon: '⇊',
    severity: 2,
    isAbnormal: true,
    isCritical: true,
    ariaLabel: 'Critical Low (at or below critical low threshold)',
  },
  'critical-high': {
    flag: 'critical-high',
    code: 'CH',
    label: 'Critical High',
    icon: '⇈',
    severity: 2,
    isAbnormal: true,
    isCritical: true,
    ariaLabel: 'Critical High (at or above critical high threshold)',
  },
};

export const labFlagSchema = z.enum(LAB_FLAGS);

export const referenceRangeSchema = z
  .object({
    low: z.number().finite().optional(),
    high: z.number().finite().optional(),
    criticalLow: z.number().finite().optional(),
    criticalHigh: z.number().finite().optional(),
  })
  .strict()
  .superRefine((range, ctx) => {
    if (range.low === undefined && range.high === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'referenceRange must specify at least one of low or high',
      });
    }
    if (range.low !== undefined && range.high !== undefined && range.low > range.high) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.low (${range.low}) must be <= high (${range.high})`,
      });
    }
    if (range.criticalLow !== undefined && range.low !== undefined && range.criticalLow >= range.low) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.criticalLow (${range.criticalLow}) must be < low (${range.low})`,
      });
    }
    if (range.criticalHigh !== undefined && range.high !== undefined && range.criticalHigh <= range.high) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.criticalHigh (${range.criticalHigh}) must be > high (${range.high})`,
      });
    }
    if (range.criticalLow !== undefined && range.high !== undefined && range.criticalLow >= range.high) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.criticalLow (${range.criticalLow}) must be < high (${range.high})`,
      });
    }
    if (range.criticalHigh !== undefined && range.low !== undefined && range.criticalHigh <= range.low) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.criticalHigh (${range.criticalHigh}) must be > low (${range.low})`,
      });
    }
    if (
      range.criticalLow !== undefined &&
      range.criticalHigh !== undefined &&
      range.criticalLow >= range.criticalHigh
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `referenceRange.criticalLow (${range.criticalLow}) must be < criticalHigh (${range.criticalHigh})`,
      });
    }
  });

export type ReferenceRange = z.infer<typeof referenceRangeSchema>;

const nonEmptyId = z.string().trim().min(1).max(80);
const nonEmptyText = z.string().trim().min(1).max(160);

export const labReadingSchema = z
  .object({
    id: nonEmptyId,
    timepointId: nonEmptyId,
    stayMinutes: z.number().finite().min(0),
    recordedAt: nonEmptyText,
    value: z.number().finite(),
    flag: labFlagSchema.optional(),
    note: z.string().trim().min(1).max(240).optional(),
  })
  .strict();

export type LabReading = z.infer<typeof labReadingSchema>;

export const labAnalyteSchema = z
  .object({
    id: nonEmptyId,
    name: nonEmptyText,
    shortName: z.string().trim().min(1).max(32).optional(),
    unit: nonEmptyText,
    referenceRange: referenceRangeSchema,
    readings: z.array(labReadingSchema).min(1),
  })
  .strict();

export type LabAnalyte = z.infer<typeof labAnalyteSchema>;

export const labPanelSchema = z
  .object({
    id: nonEmptyId,
    name: nonEmptyText,
    category: z.string().trim().min(1).max(64).optional(),
    analytes: z.array(labAnalyteSchema).min(1),
  })
  .strict();

export type LabPanel = z.infer<typeof labPanelSchema>;

export const stayTimepointSchema = z
  .object({
    id: nonEmptyId,
    label: nonEmptyText,
    stayMinutes: z.number().finite().min(0),
    recordedAt: nonEmptyText,
  })
  .strict();

export type StayTimepoint = z.infer<typeof stayTimepointSchema>;

export const labsRecordSchema = z
  .object({
    status: z.enum(['sample', 'draft']),
    caseId: nonEmptyId,
    label: nonEmptyText,
    timepoints: z.array(stayTimepointSchema).min(1),
    panels: z.array(labPanelSchema).min(1),
  })
  .strict()
  .superRefine((record, ctx) => {
    for (const problem of labsProblems(record)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: problem,
      });
    }
  });

export type LabsRecord = z.infer<typeof labsRecordSchema>;

/** Evaluate a numeric lab value against its reference and critical thresholds. */
export function evaluateLabFlag(value: number, range: ReferenceRange): LabFlag {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Lab value must be a finite number, got ${String(value)}`);
  }
  if (range.criticalLow !== undefined && value <= range.criticalLow) {
    return 'critical-low';
  }
  if (range.criticalHigh !== undefined && value >= range.criticalHigh) {
    return 'critical-high';
  }
  if (range.low !== undefined && value < range.low) {
    return 'low';
  }
  if (range.high !== undefined && value > range.high) {
    return 'high';
  }
  return 'normal';
}

/** Return the non-colour presentation metadata for a lab flag. */
export function getFlagPresentation(flag: LabFlag): LabFlagPresentation {
  return LAB_FLAG_PRESENTATIONS[flag];
}

/** Format a non-colour flag badge with icon, text label, and short code. */
export function formatFlagBadge(flag: LabFlag): string {
  const { icon, label, code } = LAB_FLAG_PRESENTATIONS[flag];
  return `${icon} ${label} (${code})`;
}

/** Format a reference range with optional unit for display. */
export function formatReferenceRange(range: ReferenceRange, unit?: string): string {
  const suffix = unit ? ` ${unit}` : '';
  if (range.low !== undefined && range.high !== undefined) {
    return `${range.low}–${range.high}${suffix}`;
  }
  if (range.low !== undefined) {
    return `≥ ${range.low}${suffix}`;
  }
  if (range.high !== undefined) {
    return `≤ ${range.high}${suffix}`;
  }
  return suffix.trim();
}

/** Format a lab value with its unit and non-colour flag badge. */
export function formatLabValue(value: number, unit: string, flag: LabFlag): string {
  return `${value} ${unit} [${formatFlagBadge(flag)}]`;
}

function roundDelta(delta: number): number {
  return Number(delta.toFixed(6));
}

export interface AnalyteTrendPoint {
  readingId: string;
  timepointId: string;
  stayMinutes: number;
  recordedAt: string;
  value: number;
  flag: LabFlag;
  presentation: LabFlagPresentation;
  deltaFromPrevious: number | null;
  deltaFromBaseline: number;
  note?: string;
}

export interface AnalyteTrend {
  analyteId: string;
  name: string;
  unit: string;
  referenceRange: ReferenceRange;
  points: AnalyteTrendPoint[];
  baseline: AnalyteTrendPoint;
  latest: AnalyteTrendPoint;
  netDelta: number;
  direction: LabTrendDirection;
  hasAbnormal: boolean;
  hasCritical: boolean;
  trendSummary: string;
}

function classifyDirection(values: readonly number[], tolerance = 0): LabTrendDirection {
  if (values.length <= 1) return 'single';
  let sawRise = false;
  let sawFall = false;
  for (let i = 1; i < values.length; i++) {
    const diff = values[i]! - values[i - 1]!;
    if (diff > tolerance) sawRise = true;
    else if (diff < -tolerance) sawFall = true;
  }
  if (sawRise && sawFall) return 'fluctuating';
  if (sawRise) return 'rising';
  if (sawFall) return 'falling';
  return 'stable';
}

const DIRECTION_LABELS: Record<LabTrendDirection, string> = {
  single: 'Single reading',
  stable: 'Stable',
  rising: 'Rising',
  falling: 'Falling',
  fluctuating: 'Fluctuating',
};

/**
 * Compute chronological trend points and direction for an analyte across the stay.
 * Optionally filters to readings at or before `upToStayMinutes`.
 */
export function computeAnalyteTrend(
  analyte: LabAnalyte,
  options?: { upToStayMinutes?: number; stableTolerance?: number },
): AnalyteTrend {
  const cutoff = options?.upToStayMinutes;
  const filtered =
    cutoff === undefined
      ? [...analyte.readings]
      : analyte.readings.filter((r) => r.stayMinutes <= cutoff);

  const sorted = filtered.sort((a, b) => a.stayMinutes - b.stayMinutes);
  if (sorted.length === 0) {
    throw new Error(`Analyte "${analyte.id}" has no readings up to stayMinutes=${String(cutoff)}`);
  }

  const baselineValue = sorted[0]!.value;
  const points: AnalyteTrendPoint[] = sorted.map((reading, index) => {
    const flag = evaluateLabFlag(reading.value, analyte.referenceRange);
    const prevValue = index > 0 ? sorted[index - 1]!.value : null;
    return {
      readingId: reading.id,
      timepointId: reading.timepointId,
      stayMinutes: reading.stayMinutes,
      recordedAt: reading.recordedAt,
      value: reading.value,
      flag,
      presentation: getFlagPresentation(flag),
      deltaFromPrevious: prevValue === null ? null : roundDelta(reading.value - prevValue),
      deltaFromBaseline: roundDelta(reading.value - baselineValue),
      ...(reading.note !== undefined ? { note: reading.note } : {}),
    };
  });

  const baseline = points[0]!;
  const latest = points[points.length - 1]!;
  const netDelta = roundDelta(latest.value - baseline.value);
  const direction = classifyDirection(
    points.map((p) => p.value),
    options?.stableTolerance ?? 0,
  );
  const hasAbnormal = points.some((p) => p.presentation.isAbnormal);
  const hasCritical = points.some((p) => p.presentation.isCritical);

  const seriesText = points.map((p) => p.value).join(' → ');
  const deltaSign = netDelta > 0 ? '+' : '';
  const trendSummary =
    points.length === 1
      ? `${DIRECTION_LABELS[direction]}: ${latest.value} ${analyte.unit} (${formatFlagBadge(latest.flag)})`
      : `${DIRECTION_LABELS[direction]} (${seriesText} ${analyte.unit}, ${deltaSign}${netDelta}; latest ${formatFlagBadge(latest.flag)})`;

  return {
    analyteId: analyte.id,
    name: analyte.name,
    unit: analyte.unit,
    referenceRange: analyte.referenceRange,
    points,
    baseline,
    latest,
    netDelta,
    direction,
    hasAbnormal,
    hasCritical,
    trendSummary,
  };
}

export interface PanelSummary {
  panelId: string;
  name: string;
  category?: string;
  analyteTrends: AnalyteTrend[];
  totalAnalytes: number;
  normalCount: number;
  abnormalCount: number;
  criticalCount: number;
  abnormalAnalyteIds: string[];
  criticalAnalyteIds: string[];
}

/**
 * Summarize a lab panel at a given stay cutoff (defaults to all readings).
 * Analytes with no readings before `upToStayMinutes` are omitted from the summary.
 */
export function summarizePanel(
  panel: LabPanel,
  options?: { upToStayMinutes?: number; stableTolerance?: number },
): PanelSummary {
  const analyteTrends: AnalyteTrend[] = [];
  for (const analyte of panel.analytes) {
    const hasReading =
      options?.upToStayMinutes === undefined ||
      analyte.readings.some((r) => r.stayMinutes <= options.upToStayMinutes!);
    if (!hasReading) continue;
    analyteTrends.push(computeAnalyteTrend(analyte, options));
  }

  const abnormalAnalyteIds: string[] = [];
  const criticalAnalyteIds: string[] = [];
  let normalCount = 0;

  for (const trend of analyteTrends) {
    const { isAbnormal, isCritical } = trend.latest.presentation;
    if (isCritical) {
      criticalAnalyteIds.push(trend.analyteId);
    }
    if (isAbnormal) {
      abnormalAnalyteIds.push(trend.analyteId);
    } else {
      normalCount += 1;
    }
  }

  return {
    panelId: panel.id,
    name: panel.name,
    ...(panel.category !== undefined ? { category: panel.category } : {}),
    analyteTrends,
    totalAnalytes: analyteTrends.length,
    normalCount,
    abnormalCount: abnormalAnalyteIds.length,
    criticalCount: criticalAnalyteIds.length,
    abnormalAnalyteIds,
    criticalAnalyteIds,
  };
}

/** Return semantic validation problems for a LabsRecord (empty array means valid). */
export function labsProblems(record: LabsRecord): string[] {
  const problems: string[] = [];

  if (record.status === 'sample' && !record.label.toLowerCase().includes('sample')) {
    problems.push('sample records must include "sample" in label');
  }

  const timepointMap = new Map<string, StayTimepoint>();
  const seenStayMinutes = new Set<number>();
  for (const tp of record.timepoints) {
    if (timepointMap.has(tp.id)) {
      problems.push(`duplicate timepoint id "${tp.id}"`);
    }
    timepointMap.set(tp.id, tp);
    if (seenStayMinutes.has(tp.stayMinutes)) {
      problems.push(`duplicate timepoint stayMinutes ${tp.stayMinutes}`);
    }
    seenStayMinutes.add(tp.stayMinutes);
  }

  const seenPanels = new Set<string>();
  const seenAnalytes = new Set<string>();
  const seenReadings = new Set<string>();

  for (const panel of record.panels) {
    if (seenPanels.has(panel.id)) {
      problems.push(`duplicate panel id "${panel.id}"`);
    }
    seenPanels.add(panel.id);

    for (const analyte of panel.analytes) {
      if (seenAnalytes.has(analyte.id)) {
        problems.push(`duplicate analyte id "${analyte.id}"`);
      }
      seenAnalytes.add(analyte.id);

      const analyteTimepoints = new Set<string>();
      for (const reading of analyte.readings) {
        if (seenReadings.has(reading.id)) {
          problems.push(`duplicate reading id "${reading.id}"`);
        }
        seenReadings.add(reading.id);

        const tp = timepointMap.get(reading.timepointId);
        if (!tp) {
          problems.push(`reading "${reading.id}" references unknown timepointId "${reading.timepointId}"`);
        } else if (tp.stayMinutes !== reading.stayMinutes) {
          problems.push(
            `reading "${reading.id}" stayMinutes (${reading.stayMinutes}) does not match timepoint "${tp.id}" (${tp.stayMinutes})`,
          );
        }

        if (analyteTimepoints.has(reading.timepointId)) {
          problems.push(`analyte "${analyte.id}" has duplicate reading for timepointId "${reading.timepointId}"`);
        }
        analyteTimepoints.add(reading.timepointId);

        if (reading.flag !== undefined) {
          const expected = evaluateLabFlag(reading.value, analyte.referenceRange);
          if (reading.flag !== expected) {
            problems.push(
              `reading "${reading.id}" flag "${reading.flag}" does not match evaluated flag "${expected}"`,
            );
          }
        }
      }
    }
  }

  return problems;
}

/** Parse and validate an unknown input as a LabsRecord. */
export function parseLabsRecord(input: unknown): LabsRecord {
  return labsRecordSchema.parse(input);
}
