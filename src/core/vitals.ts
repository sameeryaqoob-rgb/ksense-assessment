export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

export interface BloodPressure {
  readonly systolic: number;
  readonly diastolic: number;
}

const valid = <T>(value: T): Parsed<T> => ({ ok: true, value });
const invalid = <T>(reason: string): Parsed<T> => ({ ok: false, reason });

const DECIMAL_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;
const BLOOD_PRESSURE_PATTERN = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/;

function isMissing(raw: unknown): boolean {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

export function toFiniteNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return DECIMAL_PATTERN.test(trimmed) ? Number(trimmed) : undefined;
  }
  return undefined;
}

export function parseBloodPressure(raw: unknown): Parsed<BloodPressure> {
  if (isMissing(raw)) return invalid('missing');
  if (typeof raw !== 'string') return invalid(`expected "systolic/diastolic" string, got ${typeof raw}`);

  const match = BLOOD_PRESSURE_PATTERN.exec(raw.trim());
  if (!match) return invalid(`malformed value "${raw}"`);

  const systolic = Number(match[1]);
  const diastolic = Number(match[2]);
  if (systolic <= 0 || diastolic <= 0) return invalid(`non-positive reading "${raw}"`);

  return valid({ systolic, diastolic });
}

export function parseTemperature(raw: unknown): Parsed<number> {
  if (isMissing(raw)) return invalid('missing');
  const value = toFiniteNumber(raw);
  return value === undefined ? invalid(`non-numeric value ${JSON.stringify(raw)}`) : valid(value);
}

export function parseAge(raw: unknown): Parsed<number> {
  if (isMissing(raw)) return invalid('missing');
  const value = toFiniteNumber(raw);
  if (value === undefined) return invalid(`non-numeric value ${JSON.stringify(raw)}`);
  if (value < 0) return invalid(`negative age ${value}`);
  return valid(value);
}
