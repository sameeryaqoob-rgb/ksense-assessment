import { describe, expect, it } from 'vitest';
import { readPatientId } from '../../src/core/patientRecord.js';
import { isPlainObject } from '../../src/utils/isPlainObject.js';

describe('isPlainObject', () => {
  it('accepts plain objects', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ patient_id: 'DEMO001' })).toBe(true);
  });

  it.each([null, undefined, [], 'text', 42, true])('rejects %j', (value) => {
    expect(isPlainObject(value)).toBe(false);
  });
});

describe('readPatientId', () => {
  it('returns the trimmed patient ID', () => {
    expect(readPatientId({ patient_id: 'DEMO001' })).toBe('DEMO001');
    expect(readPatientId({ patient_id: '  DEMO002 ' })).toBe('DEMO002');
  });

  it.each([
    ['a missing ID', {}],
    ['a null ID', { patient_id: null }],
    ['an empty ID', { patient_id: '' }],
    ['a whitespace-only ID', { patient_id: '   ' }],
    ['a numeric ID', { patient_id: 1 }],
    ['a non-object record', 'DEMO001'],
    ['an array record', ['DEMO001']],
  ])('returns undefined for %s', (_description, record) => {
    expect(readPatientId(record)).toBeUndefined();
  });
});
