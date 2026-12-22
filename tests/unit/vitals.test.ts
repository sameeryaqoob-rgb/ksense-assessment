import { describe, expect, it } from 'vitest';
import { parseAge, parseBloodPressure, parseTemperature, toFiniteNumber } from '../../src/core/vitals.js';

describe('parseBloodPressure', () => {
  it.each([
    ['120/80', 120, 80],
    [' 140 / 90 ', 140, 90],
    ['88/55', 88, 55],
    ['120.5/80', 120.5, 80],
  ])('accepts %j', (raw, systolic, diastolic) => {
    expect(parseBloodPressure(raw)).toEqual({ ok: true, value: { systolic, diastolic } });
  });

  it.each([
    ['missing systolic', '/90'],
    ['missing diastolic', '150/'],
    ['non-numeric word', 'INVALID'],
    ['sentinel from the live API', 'INVALID_BP_FORMAT'],
    ['N/A', 'N/A'],
    ['empty string', ''],
    ['whitespace only', '   '],
    ['null', null],
    ['undefined', undefined],
    ['number instead of string', 120],
    ['three parts', '120/80/60'],
    ['no separator', '12080'],
    ['units appended', '120/80 mmHg'],
    ['zero reading', '0/80'],
    ['negative reading', '-120/80'],
    ['object', { systolic: 120, diastolic: 80 }],
  ])('rejects %s', (_label, raw) => {
    expect(parseBloodPressure(raw).ok).toBe(false);
  });
});

describe('parseTemperature', () => {
  it.each([
    [98.6, 98.6],
    [99, 99],
    ['99.6', 99.6],
    [' 101 ', 101],
  ])('accepts %j', (raw, expected) => {
    expect(parseTemperature(raw)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['TEMP_ERROR', 'TEMP_ERROR'],
    ['invalid', 'invalid'],
    ['empty string', ''],
    ['null', null],
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['boolean', true],
    ['with unit', '98.6F'],
    ['exponent notation', '1e2'],
  ])('rejects %s', (_label, raw) => {
    expect(parseTemperature(raw).ok).toBe(false);
  });
});

describe('parseAge', () => {
  it.each([
    [0, 0],
    [45, 45],
    ['67', 67],
  ])('accepts %j', (raw, expected) => {
    expect(parseAge(raw)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['fifty-three', 'fifty-three'],
    ['unknown', 'unknown'],
    ['empty string', ''],
    ['null', null],
    ['undefined', undefined],
    ['negative', -1],
    ['array', [45]],
  ])('rejects %s', (_label, raw) => {
    expect(parseAge(raw).ok).toBe(false);
  });
});

describe('toFiniteNumber', () => {
  it('does not use JavaScript loose coercion', () => {
    expect(toFiniteNumber('')).toBeUndefined();
    expect(toFiniteNumber(null)).toBeUndefined();
    expect(toFiniteNumber([])).toBeUndefined();
    expect(toFiniteNumber('0x10')).toBeUndefined();
  });
});
