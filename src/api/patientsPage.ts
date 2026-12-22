import { MalformedResponseError } from '../http/errors.js';
import { isPlainObject } from '../utils/isPlainObject.js';

export interface PatientsPage {
  readonly records: readonly unknown[];
  readonly page?: number | undefined;
  readonly totalPages?: number | undefined;
  readonly totalRecords?: number | undefined;
  readonly hasNext?: boolean | undefined;
}

interface MetadataKeys {
  readonly page: readonly string[];
  readonly totalPages: readonly string[];
  readonly totalRecords: readonly string[];
  readonly perPage: readonly string[];
  readonly hasNext: readonly string[];
}

const NESTED_KEYS: MetadataKeys = {
  page: ['page', 'current_page'],
  totalPages: ['totalPages', 'total_pages'],
  totalRecords: ['total', 'total_records'],
  perPage: ['limit', 'per_page'],
  hasNext: ['hasNext', 'has_next'],
};

const FLAT_KEYS: MetadataKeys = {
  page: ['current_page', 'page'],
  totalPages: ['total_pages', 'totalPages'],
  totalRecords: ['total_records', 'total'],
  perPage: ['per_page', 'limit'],
  hasNext: ['has_next', 'hasNext'],
};

const RECORD_ARRAY_KEYS = ['data', 'patients', 'results', 'items'] as const;

function toNonNegativeInteger(value: unknown): number | undefined {
  const candidate = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 0 ? candidate : undefined;
}

function toBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function firstInteger(source: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const value = toNonNegativeInteger(source[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function firstBoolean(source: Record<string, unknown>, keys: readonly string[]): boolean | undefined {
  for (const key of keys) {
    const value = toBoolean(source[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function readMetadata(records: readonly unknown[], source: Record<string, unknown>, keys: MetadataKeys): PatientsPage {
  const totalRecords = firstInteger(source, keys.totalRecords);
  const perPage = firstInteger(source, keys.perPage);
  const totalPages =
    firstInteger(source, keys.totalPages) ??
    (totalRecords !== undefined && perPage ? Math.ceil(totalRecords / perPage) : undefined);
  return {
    records,
    page: firstInteger(source, keys.page),
    totalPages,
    totalRecords,
    hasNext: firstBoolean(source, keys.hasNext),
  };
}

export function parsePatientsPage(json: unknown): PatientsPage {
  if (Array.isArray(json)) return { records: json };

  if (!isPlainObject(json)) {
    throw new MalformedResponseError(`expected an object, got ${json === null ? 'null' : typeof json}`);
  }
  const body = json;

  const recordsKey = RECORD_ARRAY_KEYS.find((key) => Array.isArray(body[key]));
  if (!recordsKey) {
    throw new MalformedResponseError(`no patient array found (keys: ${Object.keys(body).join(', ') || 'none'})`);
  }
  const records = body[recordsKey] as unknown[];

  const pagination = body['pagination'];
  return isPlainObject(pagination)
    ? readMetadata(records, pagination, NESTED_KEYS)
    : readMetadata(records, body, FLAT_KEYS);
}
