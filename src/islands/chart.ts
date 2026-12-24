/**
 * Patient chart model for Med-Surg Render (r5): vitals, orders, and medication
 * administration record (MAR) with time-stamped trends and schema validation.
 *
 * Pure TypeScript logic kept separate from UI islands so it can be unit tested
 * before any screen rendering is approved. All built-in sample data is strictly
 * non-clinical and clearly labeled as a sample.
 */

export const CHART_STATUSES = ['sample', 'draft', 'approved'] as const;
export type ChartStatus = (typeof CHART_STATUSES)[number];

export const VITAL_FLAGS = ['normal', 'low', 'high', 'critical'] as const;
export type VitalFlag = (typeof VITAL_FLAGS)[number];

export const ORDER_CATEGORIES = [
  'medication',
  'diagnostic',
  'nursing',
  'monitoring',
  'diet',
  'activity',
  'other',
] as const;
export type OrderCategory = (typeof ORDER_CATEGORIES)[number];

export const ORDER_STATUSES = ['active', 'pending', 'completed', 'held', 'discontinued'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_PRIORITIES = ['routine', 'urgent', 'stat'] as const;
export type OrderPriority = (typeof ORDER_PRIORITIES)[number];

export const MAR_STATUSES = ['scheduled', 'given', 'held', 'refused', 'missed', 'prn-given'] as const;
export type MarAdministrationStatus = (typeof MAR_STATUSES)[number];

export const MEDICATION_ROUTES = ['oral', 'iv', 'im', 'subq', 'topical', 'inhaled', 'other'] as const;
export type MedicationRoute = (typeof MEDICATION_ROUTES)[number];

export type TrendDirection = 'up' | 'down' | 'steady';

export interface VitalReferenceRange {
  unit: string;
  min?: number;
  max?: number;
}

export interface VitalReading {
  id: string;
  vitalKey: string;
  label: string;
  value: number;
  secondaryValue?: number;
  unit: string;
  recordedAt: string;
  flag?: VitalFlag;
  note?: string;
}

export interface ChartOrder {
  id: string;
  category: OrderCategory;
  label: string;
  details: string;
  status: OrderStatus;
  priority: OrderPriority;
  orderedAt: string;
  updatedAt?: string;
  linkedMedicationId?: string;
}

export interface MarEntry {
  id: string;
  medicationId: string;
  medicationName: string;
  dose: string;
  route: MedicationRoute;
  frequency: string;
  orderId?: string;
  scheduledAt?: string;
  administeredAt?: string;
  /** When a held, refused, or missed outcome was recorded. */
  outcomeAt?: string;
  status: MarAdministrationStatus;
  note?: string;
}

export interface PatientChart {
  id: string;
  title: string;
  status: ChartStatus;
  isSample: boolean;
  patientLabel: string;
  referenceRanges?: Record<string, VitalReferenceRange>;
  vitals: VitalReading[];
  orders: ChartOrder[];
  mar: MarEntry[];
}

export interface ChartValidationResult {
  valid: boolean;
  errors: string[];
}

export interface VitalTrendPoint {
  id: string;
  recordedAt: string;
  timestampMs: number;
  value: number;
  secondaryValue?: number;
  unit: string;
  flag?: VitalFlag;
}

export interface VitalTrendSummary {
  vitalKey: string;
  label: string;
  unit: string;
  points: VitalTrendPoint[];
  latest: VitalTrendPoint | null;
  previous: VitalTrendPoint | null;
  min: number | null;
  max: number | null;
  delta: number | null;
  direction: TrendDirection | null;
}

export interface ChartSnapshot {
  atTimestamp: string;
  latestVitals: Record<string, VitalReading>;
  orders: ChartOrder[];
  mar: MarEntry[];
}

const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const OUTCOME_STATUSES: readonly MarAdministrationStatus[] = ['held', 'refused', 'missed'];

/** When the entry's current status was recorded, if it has been. */
function recordedTime(entry: MarEntry): string | undefined {
  return OUTCOME_STATUSES.includes(entry.status)
    ? (entry.outcomeAt ?? entry.administeredAt)
    : entry.administeredAt;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInEnum<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

/** Checks that a string is a valid ISO-8601 timestamp with explicit time and zone. */
export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_RE.test(value)) return false;
  // Date.parse rolls 30 February over into March, so check the calendar day.
  const [year, month, day] = value.slice(0, 10).split('-').map(Number) as [number, number, number];
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function parseTimestampMs(value: string): number {
  return Date.parse(value);
}

function validateUniqueId(
  id: unknown,
  seen: Set<string>,
  path: string,
  errors: string[],
): string | null {
  if (!isNonEmptyString(id)) {
    errors.push(`${path}.id must be a non-empty string`);
    return null;
  }
  if (seen.has(id)) {
    errors.push(`${path}.id "${id}" is duplicated`);
    return id;
  }
  seen.add(id);
  return id;
}

function validateReferenceRanges(
  ranges: unknown,
  errors: string[],
): void {
  if (ranges === undefined) return;
  if (!isRecord(ranges)) {
    errors.push('referenceRanges must be an object');
    return;
  }
  for (const [key, range] of Object.entries(ranges)) {
    const prefix = `referenceRanges.${key}`;
    if (!isRecord(range)) {
      errors.push(`${prefix} must be an object`);
      continue;
    }
    if (!isNonEmptyString(range.unit)) {
      errors.push(`${prefix}.unit must be a non-empty string`);
    }
    if (range.min !== undefined && !isFiniteNumber(range.min)) {
      errors.push(`${prefix}.min must be a finite number`);
    }
    if (range.max !== undefined && !isFiniteNumber(range.max)) {
      errors.push(`${prefix}.max must be a finite number`);
    }
    if (isFiniteNumber(range.min) && isFiniteNumber(range.max) && range.min > range.max) {
      errors.push(`${prefix}.min cannot exceed ${prefix}.max`);
    }
  }
}

function validateVitals(vitals: unknown, ranges: unknown, errors: string[]): void {
  if (!Array.isArray(vitals)) {
    errors.push('vitals must be an array');
    return;
  }
  const seenIds = new Set<string>();
  const seriesUnits = new Map<string, string>();
  vitals.forEach((item, index) => {
    const prefix = `vitals[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${prefix} must be an object`);
      return;
    }
    validateUniqueId(item.id, seenIds, prefix, errors);
    if (!isNonEmptyString(item.vitalKey)) errors.push(`${prefix}.vitalKey must be a non-empty string`);
    if (!isNonEmptyString(item.label)) errors.push(`${prefix}.label must be a non-empty string`);
    if (!isFiniteNumber(item.value)) errors.push(`${prefix}.value must be a finite number`);
    if (item.secondaryValue !== undefined && !isFiniteNumber(item.secondaryValue)) {
      errors.push(`${prefix}.secondaryValue must be a finite number`);
    }
    if (!isNonEmptyString(item.unit)) {
      errors.push(`${prefix}.unit must be a non-empty string`);
    } else if (isNonEmptyString(item.vitalKey)) {
      const range = isRecord(ranges) && Object.hasOwn(ranges, item.vitalKey) ? ranges[item.vitalKey] : undefined;
      const expectedUnit =
        isRecord(range) && isNonEmptyString(range.unit) ? range.unit : seriesUnits.get(item.vitalKey);
      if (expectedUnit === undefined) {
        seriesUnits.set(item.vitalKey, item.unit);
      } else if (item.unit !== expectedUnit) {
        errors.push(
          `${prefix}.unit "${item.unit}" does not match unit "${expectedUnit}" for vitalKey "${item.vitalKey}"`,
        );
      }
    }
    if (!isValidIsoTimestamp(item.recordedAt)) {
      errors.push(`${prefix}.recordedAt must be a valid ISO-8601 timestamp`);
    }
    if (item.flag !== undefined && !isInEnum(item.flag, VITAL_FLAGS)) {
      errors.push(`${prefix}.flag must be one of: ${VITAL_FLAGS.join(', ')}`);
    } else if (item.flag !== undefined && item.secondaryValue === undefined && isRecord(ranges) && isFiniteNumber(item.value)) {
      // A two-number vital is skipped: ranges describe only the first number, and the flag may come from the second.
      const key = String(item.vitalKey);
      const range = Object.hasOwn(ranges, key) ? ranges[key] : undefined;
      const expected = isRecord(range)
        ? classifyVitalFlag(item.value, range as unknown as VitalReferenceRange)
        : undefined;
      // Ranges carry no critical limits, so "critical" only has to be outside the range.
      const agrees = item.flag === 'critical' ? expected !== 'normal' : expected === item.flag;
      if (expected !== undefined && !agrees) {
        errors.push(`${prefix}.flag "${item.flag}" contradicts referenceRanges.${key}`);
      }
    }
    if (item.note !== undefined && typeof item.note !== 'string') {
      errors.push(`${prefix}.note must be a string`);
    }
  });
}

function validateOrders(orders: unknown, errors: string[]): Set<string> {
  const orderIds = new Set<string>();
  if (!Array.isArray(orders)) {
    errors.push('orders must be an array');
    return orderIds;
  }
  orders.forEach((item, index) => {
    const prefix = `orders[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${prefix} must be an object`);
      return;
    }
    validateUniqueId(item.id, orderIds, prefix, errors);
    if (!isInEnum(item.category, ORDER_CATEGORIES)) {
      errors.push(`${prefix}.category must be one of: ${ORDER_CATEGORIES.join(', ')}`);
    }
    if (!isNonEmptyString(item.label)) errors.push(`${prefix}.label must be a non-empty string`);
    if (!isNonEmptyString(item.details)) errors.push(`${prefix}.details must be a non-empty string`);
    if (!isInEnum(item.status, ORDER_STATUSES)) {
      errors.push(`${prefix}.status must be one of: ${ORDER_STATUSES.join(', ')}`);
    }
    if (!isInEnum(item.priority, ORDER_PRIORITIES)) {
      errors.push(`${prefix}.priority must be one of: ${ORDER_PRIORITIES.join(', ')}`);
    }
    const orderedAtValid = isValidIsoTimestamp(item.orderedAt);
    if (!orderedAtValid) {
      errors.push(`${prefix}.orderedAt must be a valid ISO-8601 timestamp`);
    }
    if (
      item.updatedAt === undefined &&
      (item.status === 'completed' || item.status === 'held' || item.status === 'discontinued')
    ) {
      errors.push(`${prefix}.updatedAt is required when status is "${item.status}"`);
    }
    if (item.updatedAt !== undefined) {
      if (!isValidIsoTimestamp(item.updatedAt)) {
        errors.push(`${prefix}.updatedAt must be a valid ISO-8601 timestamp`);
      } else if (orderedAtValid && parseTimestampMs(item.updatedAt) < parseTimestampMs(item.orderedAt as string)) {
        errors.push(`${prefix}.updatedAt cannot precede ${prefix}.orderedAt`);
      }
    }
    if (item.linkedMedicationId !== undefined && !isNonEmptyString(item.linkedMedicationId)) {
      errors.push(`${prefix}.linkedMedicationId must be a non-empty string`);
    }
  });
  return orderIds;
}

function validateMar(mar: unknown, orderIds: Set<string>, errors: string[]): void {
  if (!Array.isArray(mar)) {
    errors.push('mar must be an array');
    return;
  }
  const seenIds = new Set<string>();
  mar.forEach((item, index) => {
    const prefix = `mar[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${prefix} must be an object`);
      return;
    }
    validateUniqueId(item.id, seenIds, prefix, errors);
    if (!isNonEmptyString(item.medicationId)) {
      errors.push(`${prefix}.medicationId must be a non-empty string`);
    }
    if (!isNonEmptyString(item.medicationName)) {
      errors.push(`${prefix}.medicationName must be a non-empty string`);
    }
    if (!isNonEmptyString(item.dose)) errors.push(`${prefix}.dose must be a non-empty string`);
    if (!isInEnum(item.route, MEDICATION_ROUTES)) {
      errors.push(`${prefix}.route must be one of: ${MEDICATION_ROUTES.join(', ')}`);
    }
    if (!isNonEmptyString(item.frequency)) errors.push(`${prefix}.frequency must be a non-empty string`);
    if (item.orderId !== undefined) {
      if (!isNonEmptyString(item.orderId)) {
        errors.push(`${prefix}.orderId must be a non-empty string`);
      } else if (!orderIds.has(item.orderId)) {
        errors.push(`${prefix}.orderId "${item.orderId}" does not match any order`);
      }
    }
    if (item.scheduledAt !== undefined && !isValidIsoTimestamp(item.scheduledAt)) {
      errors.push(`${prefix}.scheduledAt must be a valid ISO-8601 timestamp`);
    }
    if (item.administeredAt !== undefined && !isValidIsoTimestamp(item.administeredAt)) {
      errors.push(`${prefix}.administeredAt must be a valid ISO-8601 timestamp`);
    }
    if (item.outcomeAt !== undefined && !isValidIsoTimestamp(item.outcomeAt)) {
      errors.push(`${prefix}.outcomeAt must be a valid ISO-8601 timestamp`);
    }
    if (!isInEnum(item.status, MAR_STATUSES)) {
      errors.push(`${prefix}.status must be one of: ${MAR_STATUSES.join(', ')}`);
    } else if ((item.status === 'given' || item.status === 'prn-given') && !isValidIsoTimestamp(item.administeredAt)) {
      errors.push(`${prefix}.administeredAt is required when status is "${item.status}"`);
    } else if (
      OUTCOME_STATUSES.includes(item.status) &&
      item.outcomeAt === undefined &&
      item.administeredAt === undefined
    ) {
      errors.push(`${prefix}.outcomeAt or administeredAt is required when status is "${item.status}"`);
    }
    if (item.note !== undefined && typeof item.note !== 'string') {
      errors.push(`${prefix}.note must be a string`);
    }
  });
}

/** Validates a patient chart payload against the r5 schema and relational rules. */
export function validateChart(chart: unknown): ChartValidationResult {
  const errors: string[] = [];
  if (!isRecord(chart)) {
    return { valid: false, errors: ['chart must be an object'] };
  }

  if (!isNonEmptyString(chart.id)) errors.push('id must be a non-empty string');
  if (!isNonEmptyString(chart.title)) errors.push('title must be a non-empty string');
  if (!isNonEmptyString(chart.patientLabel)) errors.push('patientLabel must be a non-empty string');

  if (!isInEnum(chart.status, CHART_STATUSES)) {
    errors.push(`status must be one of: ${CHART_STATUSES.join(', ')}`);
  }
  if (typeof chart.isSample !== 'boolean') {
    errors.push('isSample must be a boolean');
  } else if (chart.status === 'sample') {
    if (!chart.isSample) {
      errors.push('isSample must be true when status is "sample"');
    }
    const titleHasSample = typeof chart.title === 'string' && chart.title.toLowerCase().includes('sample');
    const patientHasSample =
      typeof chart.patientLabel === 'string' && chart.patientLabel.toLowerCase().includes('sample');
    if (!titleHasSample && !patientHasSample) {
      errors.push('sample charts must be clearly labeled with "sample" in title or patientLabel');
    }
  }

  validateReferenceRanges(chart.referenceRanges, errors);
  validateVitals(chart.vitals, chart.referenceRanges, errors);
  const orderIds = validateOrders(chart.orders, errors);
  validateMar(chart.mar, orderIds, errors);

  return { valid: errors.length === 0, errors };
}

/** Parses and validates an unknown value as a PatientChart, throwing on invalid input. */
export function parseChart(input: unknown): PatientChart {
  const result = validateChart(input);
  if (!result.valid) {
    throw new Error(`Invalid patient chart: ${result.errors.join('; ')}`);
  }
  return input as PatientChart;
}

/** Classifies a vital value; returns undefined (no flag) when there is no reference range. */
export function classifyVitalFlag(value: number, range?: VitalReferenceRange): VitalFlag | undefined {
  if (!range || (range.min === undefined && range.max === undefined)) return undefined;
  if (range.min !== undefined && value < range.min) return 'low';
  if (range.max !== undefined && value > range.max) return 'high';
  return 'normal';
}

export interface TrendOptions {
  steadyTolerance?: number;
  referenceRange?: VitalReferenceRange;
  from?: string;
  to?: string;
}

/** Builds a chronological trend summary for a single vitalKey. */
export function buildVitalTrend(
  vitals: readonly VitalReading[],
  vitalKey: string,
  options: TrendOptions = {},
): VitalTrendSummary | null {
  const tolerance = options.steadyTolerance ?? 0;
  const fromMs = options.from && isValidIsoTimestamp(options.from) ? parseTimestampMs(options.from) : null;
  const toMs = options.to && isValidIsoTimestamp(options.to) ? parseTimestampMs(options.to) : null;

  const matching = vitals
    .filter((reading) => {
      if (reading.vitalKey !== vitalKey) return false;
      const ms = parseTimestampMs(reading.recordedAt);
      if (fromMs !== null && ms < fromMs) return false;
      if (toMs !== null && ms > toMs) return false;
      return true;
    })
    .sort((a, b) => parseTimestampMs(a.recordedAt) - parseTimestampMs(b.recordedAt));

  if (matching.length === 0) return null;

  const points: VitalTrendPoint[] = matching.map((reading) => ({
    id: reading.id,
    recordedAt: reading.recordedAt,
    timestampMs: parseTimestampMs(reading.recordedAt),
    value: reading.value,
    ...(reading.secondaryValue !== undefined ? { secondaryValue: reading.secondaryValue } : {}),
    unit: reading.unit,
    flag: reading.flag ?? classifyVitalFlag(reading.value, options.referenceRange),
  }));

  const latest = points[points.length - 1] ?? null;
  const previous = points.length >= 2 ? points[points.length - 2]! : null;

  let min = points[0]!.value;
  let max = points[0]!.value;
  for (const point of points) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }

  const delta = latest && previous ? Number((latest.value - previous.value).toFixed(4)) : null;
  let direction: TrendDirection | null = null;
  if (delta !== null) {
    if (Math.abs(delta) <= tolerance) {
      direction = 'steady';
    } else {
      direction = delta > 0 ? 'up' : 'down';
    }
  }

  const first = matching[0]!;
  return {
    vitalKey,
    label: first.label,
    unit: first.unit,
    points,
    latest,
    previous,
    min,
    max,
    delta,
    direction,
  };
}

/** Builds chronological trend summaries for every vitalKey present in a chart. */
export function buildAllVitalTrends(
  chart: PatientChart,
  options: Omit<TrendOptions, 'referenceRange'> = {},
): Record<string, VitalTrendSummary> {
  const keys = Array.from(new Set(chart.vitals.map((reading) => reading.vitalKey)));
  // Object.fromEntries keeps a key such as "__proto__", which plain assignment would lose.
  const result: [string, VitalTrendSummary][] = [];
  for (const key of keys) {
    const summary = buildVitalTrend(chart.vitals, key, {
      ...options,
      referenceRange: chart.referenceRanges?.[key],
    });
    if (summary) result.push([key, summary]);
  }
  return Object.fromEntries(result);
}

/** Returns orders filtered to active status, optionally narrowed by category. */
export function getActiveOrders(
  orders: readonly ChartOrder[],
  category?: OrderCategory,
): ChartOrder[] {
  return orders
    .filter((order) => order.status === 'active' && (category === undefined || order.category === category))
    .sort((a, b) => parseTimestampMs(a.orderedAt) - parseTimestampMs(b.orderedAt));
}

/** Returns MAR entries sorted chronologically, optionally filtered by medicationId. */
export function getMarByMedication(
  mar: readonly MarEntry[],
  medicationId?: string,
): MarEntry[] {
  return mar
    .filter((entry) => medicationId === undefined || entry.medicationId === medicationId)
    .sort((a, b) => {
      const aTime = recordedTime(a) ?? a.scheduledAt ?? '';
      const bTime = recordedTime(b) ?? b.scheduledAt ?? '';
      if (!aTime && !bTime) return 0;
      if (!aTime) return 1;
      if (!bTime) return -1;
      return parseTimestampMs(aTime) - parseTimestampMs(bTime);
    });
}

/** Returns the linked order (if any) and chronological MAR entries for a medicationId. */
export function getMedicationTimeline(
  chart: PatientChart,
  medicationId: string,
): { order: ChartOrder | null; entries: MarEntry[] } {
  const entries = getMarByMedication(chart.mar, medicationId);
  const linkedOrder =
    chart.orders.find((order) => order.linkedMedicationId === medicationId) ??
    chart.orders.find((order) => entries.some((entry) => entry.orderId === order.id)) ??
    null;
  return { order: linkedOrder, entries };
}

/** Returns a point-in-time snapshot of vitals, orders, and MAR at or before atTimestamp. */
export function getChartSnapshotAt(chart: PatientChart, atTimestamp: string): ChartSnapshot {
  if (!isValidIsoTimestamp(atTimestamp)) {
    throw new Error(`Invalid snapshot timestamp: ${atTimestamp}`);
  }
  const cutoffMs = parseTimestampMs(atTimestamp);

  const sortedVitals = [...chart.vitals]
    .filter((reading) => parseTimestampMs(reading.recordedAt) <= cutoffMs)
    .sort((a, b) => parseTimestampMs(a.recordedAt) - parseTimestampMs(b.recordedAt));
  const latestVitals: Record<string, VitalReading> = Object.fromEntries(
    sortedVitals.map((reading) => [reading.vitalKey, reading]),
  );

  const orders = chart.orders
    .filter((order) => parseTimestampMs(order.orderedAt) <= cutoffMs)
    .map((order): ChartOrder => {
      if (order.updatedAt === undefined || parseTimestampMs(order.updatedAt) <= cutoffMs) return order;
      // The model keeps no status history: an order not yet updated reads as pending or active.
      const { updatedAt: _later, ...earlier } = order;
      return { ...earlier, status: order.status === 'pending' ? 'pending' : 'active' };
    })
    .sort((a, b) => parseTimestampMs(a.orderedAt) - parseTimestampMs(b.orderedAt));

  const reached = (time?: string) => time !== undefined && parseTimestampMs(time) <= cutoffMs;
  const mar = chart.mar.flatMap((entry): MarEntry[] => {
    const recordedAt = recordedTime(entry);
    if (reached(recordedAt)) return [entry];
    if (!reached(entry.scheduledAt)) return [];
    if (recordedAt === undefined) return [entry];
    // Due but recorded later: hide the later times, outcome, and note.
    const { administeredAt: _given, outcomeAt: _outcome, note: _note, ...due } = entry;
    return [{ ...due, status: 'scheduled' }];
  });

  return { atTimestamp, latestVitals, orders, mar };
}

/** Returns a new PatientChart with a validated vital reading appended. */
export function recordVitalReading(chart: PatientChart, reading: VitalReading): PatientChart {
  const next: PatientChart = {
    ...chart,
    vitals: [...chart.vitals, reading],
  };
  return parseChart(next);
}

/** Returns a new PatientChart with an updated MAR entry status/timestamp. */
export function recordMarAdministration(
  chart: PatientChart,
  entryId: string,
  update: { status: MarAdministrationStatus; administeredAt?: string; outcomeAt?: string; note?: string },
): PatientChart {
  const index = chart.mar.findIndex((entry) => entry.id === entryId);
  if (index === -1) {
    throw new Error(`MAR entry "${entryId}" not found`);
  }
  const current = chart.mar[index]!;
  // Times and note describe one status, so none of them carries over to a different one.
  const { administeredAt: _given, outcomeAt: _outcome, note: _note, ...base } = current;
  const updated: MarEntry = {
    ...(update.status === current.status ? current : base),
    status: update.status,
    ...(update.administeredAt !== undefined ? { administeredAt: update.administeredAt } : {}),
    ...(update.outcomeAt !== undefined ? { outcomeAt: update.outcomeAt } : {}),
    ...(update.note !== undefined ? { note: update.note } : {}),
  };
  const nextMar = [...chart.mar];
  nextMar[index] = updated;
  return parseChart({ ...chart, mar: nextMar });
}

/**
 * Obviously fake, non-clinical sample chart for unit tests and schema previews.
 * Contains zero real clinical values, reference ranges, or medication facts.
 */
export const SAMPLE_PATIENT_CHART: PatientChart = {
  id: 'sample-chart-01',
  title: 'Sample Patient Chart (Non-Clinical)',
  status: 'sample',
  isSample: true,
  patientLabel: 'Sample Patient 01',
  referenceRanges: {
    'sample-vital-a': { unit: 'sample-uA', min: 10, max: 30 },
    'sample-vital-b': { unit: 'sample-uB', min: 40, max: 60 },
  },
  vitals: [
    {
      id: 'sv-1',
      vitalKey: 'sample-vital-a',
      label: 'Sample vital A',
      value: 18,
      unit: 'sample-uA',
      recordedAt: '2026-01-01T08:00:00Z',
      flag: 'normal',
    },
    {
      id: 'sv-2',
      vitalKey: 'sample-vital-a',
      label: 'Sample vital A',
      value: 24,
      unit: 'sample-uA',
      recordedAt: '2026-01-01T10:00:00Z',
      flag: 'normal',
    },
    {
      id: 'sv-3',
      vitalKey: 'sample-vital-a',
      label: 'Sample vital A',
      value: 34,
      unit: 'sample-uA',
      recordedAt: '2026-01-01T12:00:00Z',
      flag: 'high',
      note: 'Sample note 1',
    },
    {
      id: 'sv-4',
      vitalKey: 'sample-vital-b',
      label: 'Sample vital B',
      value: 50,
      unit: 'sample-uB',
      recordedAt: '2026-01-01T08:00:00Z',
      flag: 'normal',
    },
    {
      id: 'sv-5',
      vitalKey: 'sample-vital-b',
      label: 'Sample vital B',
      value: 50,
      unit: 'sample-uB',
      recordedAt: '2026-01-01T12:00:00Z',
      flag: 'normal',
    },
  ],
  orders: [
    {
      id: 'ord-1',
      category: 'medication',
      label: 'Sample order A',
      details: 'Sample order details A (non-clinical)',
      status: 'active',
      priority: 'routine',
      orderedAt: '2026-01-01T07:30:00Z',
      linkedMedicationId: 'sample-med-a',
    },
    {
      id: 'ord-2',
      category: 'monitoring',
      label: 'Sample order B',
      details: 'Sample monitoring interval B (non-clinical)',
      status: 'active',
      priority: 'urgent',
      orderedAt: '2026-01-01T09:00:00Z',
    },
    {
      id: 'ord-3',
      category: 'diagnostic',
      label: 'Sample order C',
      details: 'Sample diagnostic placeholder C',
      status: 'completed',
      priority: 'routine',
      orderedAt: '2026-01-01T08:15:00Z',
      updatedAt: '2026-01-01T09:30:00Z',
    },
  ],
  mar: [
    {
      id: 'mar-1',
      medicationId: 'sample-med-a',
      medicationName: 'Sample medication A',
      dose: '10 sample-units',
      route: 'oral',
      frequency: 'Sample interval 1',
      orderId: 'ord-1',
      scheduledAt: '2026-01-01T08:00:00Z',
      administeredAt: '2026-01-01T08:05:00Z',
      status: 'given',
      note: 'Sample MAR note 1',
    },
    {
      id: 'mar-2',
      medicationId: 'sample-med-a',
      medicationName: 'Sample medication A',
      dose: '10 sample-units',
      route: 'oral',
      frequency: 'Sample interval 1',
      orderId: 'ord-1',
      scheduledAt: '2026-01-01T14:00:00Z',
      status: 'scheduled',
    },
    {
      id: 'mar-3',
      medicationId: 'sample-med-b',
      medicationName: 'Sample medication B',
      dose: '5 sample-units',
      route: 'oral',
      frequency: 'Sample interval 2',
      scheduledAt: '2026-01-01T16:00:00Z',
      outcomeAt: '2026-01-01T16:20:00Z',
      status: 'held',
      note: 'Sample MAR note 3',
    },
  ],
};
