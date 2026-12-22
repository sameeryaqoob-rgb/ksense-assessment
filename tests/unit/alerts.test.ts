import { describe, expect, it } from 'vitest';
import { buildAlertLists, isAlertLists } from '../../src/core/alerts.js';
import { assessPatients } from '../../src/core/patientAssessment.js';

const lists = (records: unknown[]) => buildAlertLists(assessPatients(records).assessments);

describe('buildAlertLists', () => {
  it('uses >= 4 for high risk (3 is not high risk, 4 is)', () => {
    const result = lists([
      { patient_id: 'SCORE3', blood_pressure: '120/80', temperature: 98.6, age: 45 },
      { patient_id: 'SCORE4', blood_pressure: '130/80', temperature: 98.6, age: 70 },
    ]);
    expect(result.high_risk_patients).toEqual(['SCORE4']);
  });

  it('lists fever at >= 99.6 only for valid temperatures', () => {
    const result = lists([
      { patient_id: 'A', blood_pressure: '110/70', temperature: 99.5, age: 30 },
      { patient_id: 'B', blood_pressure: '110/70', temperature: 99.6, age: 30 },
      { patient_id: 'C', blood_pressure: '110/70', temperature: 'TEMP_ERROR', age: 30 },
    ]);
    expect(result.fever_patients).toEqual(['B']);
    expect(result.data_quality_issues).toEqual(['C']);
  });

  it('returns sorted, de-duplicated IDs', () => {
    const result = lists([
      { patient_id: 'B', blood_pressure: 'N/A', temperature: 98, age: 30 },
      { patient_id: 'A', blood_pressure: 'N/A', temperature: 98, age: 30 },
    ]);
    expect(result.data_quality_issues).toEqual(['A', 'B']);
  });
});

describe('isAlertLists', () => {
  it('accepts a well-formed payload and rejects malformed ones', () => {
    expect(isAlertLists({ high_risk_patients: [], fever_patients: ['A'], data_quality_issues: [] })).toBe(true);
    expect(isAlertLists({ high_risk_patients: [], fever_patients: [1], data_quality_issues: [] })).toBe(false);
    expect(isAlertLists({ high_risk_patients: [] })).toBe(false);
    expect(isAlertLists(null)).toBe(false);
  });

  it('rejects empty or whitespace-only patient IDs (e.g. a hand-edited file)', () => {
    expect(isAlertLists({ high_risk_patients: [''], fever_patients: [], data_quality_issues: [] })).toBe(false);
    expect(isAlertLists({ high_risk_patients: [], fever_patients: ['  '], data_quality_issues: [] })).toBe(false);
  });

  it('rejects padded or repeated patient IDs, which would waste a submission attempt', () => {
    expect(isAlertLists({ high_risk_patients: ['DEMO002 '], fever_patients: [], data_quality_issues: [] })).toBe(false);
    expect(isAlertLists({ high_risk_patients: [], fever_patients: [' DEMO005'], data_quality_issues: [] })).toBe(false);
    expect(isAlertLists({ high_risk_patients: ['A', 'A'], fever_patients: [], data_quality_issues: [] })).toBe(false);
  });
});
