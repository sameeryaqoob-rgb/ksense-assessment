import { describe, expect, it } from 'vitest';
import { assessPatients } from '../../src/core/patientAssessment.js';

const patient = (overrides: Record<string, unknown> = {}) => ({
  patient_id: 'P1',
  blood_pressure: '120/80',
  temperature: 98.6,
  age: 45,
  ...overrides,
});

const assessOne = (record: unknown) => {
  const { assessments, rejected } = assessPatients([record]);
  expect(rejected).toEqual([]);
  expect(assessments).toHaveLength(1);
  return assessments[0]!;
};

describe('assessPatients', () => {
  it('sums the three category scores', () => {
    const a = assessOne(patient({ blood_pressure: '150/95', temperature: 101.2, age: 70 }));
    expect(a.scores).toEqual({ bloodPressure: 3, temperature: 2, age: 2 });
    expect(a.totalScore).toBe(7);
    expect(a.hasFever).toBe(true);
    expect(a.dataQualityIssues).toEqual([]);
  });

  it.each([
    ['blood_pressure', { blood_pressure: '150/' }],
    ['blood_pressure', { blood_pressure: '/90' }],
    ['blood_pressure', { blood_pressure: 'INVALID' }],
    ['blood_pressure', { blood_pressure: 'N/A' }],
    ['blood_pressure', { blood_pressure: null }],
    ['blood_pressure', { blood_pressure: '' }],
    ['blood_pressure', { blood_pressure: undefined }],
    ['temperature', { temperature: 'TEMP_ERROR' }],
    ['temperature', { temperature: 'invalid' }],
    ['temperature', { temperature: null }],
    ['temperature', { temperature: '' }],
    ['age', { age: 'fifty-three' }],
    ['age', { age: 'unknown' }],
    ['age', { age: null }],
    ['age', { age: '' }],
  ] as const)('invalid %s %j scores 0 for that category and is flagged', (field, overrides) => {
    const a = assessOne(patient(overrides));
    expect(a.dataQualityIssues.map((i) => i.field)).toEqual([field]);
    const categoryScore = {
      blood_pressure: a.scores.bloodPressure,
      temperature: a.scores.temperature,
      age: a.scores.age,
    };
    expect(categoryScore[field]).toBe(0);
  });

  it('treats a field that is absent from the record as missing', () => {
    const { blood_pressure: _omitted, ...withoutBp } = patient();
    const a = assessOne(withoutBp);
    expect(a.dataQualityIssues).toEqual([{ field: 'blood_pressure', reason: 'missing' }]);
  });

  it('still scores the valid categories when one is invalid', () => {
    const a = assessOne(patient({ blood_pressure: 'N/A', temperature: 101.8, age: 70 }));
    expect(a.totalScore).toBe(4);
  });

  it('reports every invalid field on a patient', () => {
    const a = assessOne(patient({ blood_pressure: null, temperature: 'TEMP_ERROR', age: 'unknown' }));
    expect(a.dataQualityIssues.map((i) => i.field)).toEqual(['blood_pressure', 'temperature', 'age']);
    expect(a.totalScore).toBe(0);
  });

  it('does not count an invalid temperature as a fever', () => {
    expect(assessOne(patient({ temperature: 'TEMP_ERROR' })).hasFever).toBe(false);
  });

  it('rejects records that have no usable patient_id instead of dropping them silently', () => {
    const { assessments, rejected } = assessPatients([patient(), { ...patient(), patient_id: '  ' }, null, 'junk']);
    expect(assessments.map((a) => a.patientId)).toEqual(['P1']);
    expect(rejected.map((r) => r.index)).toEqual([1, 2, 3]);
  });

  it('keeps only field names of rejected records, never patient values', () => {
    const { rejected } = assessPatients([{ patient_id: null, name: 'TestPatient, John', age: 45 }, null]);
    expect(rejected).toEqual([
      { index: 0, reason: 'missing or invalid patient_id', fieldNames: ['patient_id', 'name', 'age'] },
      { index: 1, reason: 'not an object (null)', fieldNames: [] },
    ]);
    expect(JSON.stringify(rejected)).not.toContain('TestPatient');
  });
});
