import { isPlainObject } from '../utils/isPlainObject.js';

export function readPatientId(record: unknown): string | undefined {
  if (!isPlainObject(record)) return undefined;
  const patientId = record['patient_id'];
  if (typeof patientId !== 'string') return undefined;
  const trimmed = patientId.trim();
  return trimmed === '' ? undefined : trimmed;
}
