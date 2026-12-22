import { isPlainObject } from '../utils/isPlainObject.js';
import { readPatientId } from './patientRecord.js';
import { isFever, scoreAge, scoreBloodPressure, scoreTemperature } from './riskScoring.js';
import { parseAge, parseBloodPressure, parseTemperature, type BloodPressure, type Parsed } from './vitals.js';

export type VitalField = 'blood_pressure' | 'temperature' | 'age';

export interface DataQualityIssue {
  readonly field: VitalField;
  readonly reason: string;
}

export interface PatientAssessment {
  readonly patientId: string;
  readonly bloodPressure: Parsed<BloodPressure>;
  readonly temperature: Parsed<number>;
  readonly age: Parsed<number>;
  readonly scores: {
    readonly bloodPressure: number;
    readonly temperature: number;
    readonly age: number;
  };
  readonly totalScore: number;
  readonly hasFever: boolean;
  readonly dataQualityIssues: readonly DataQualityIssue[];
}

export interface RejectedRecord {
  readonly index: number;
  readonly reason: string;
  readonly fieldNames: readonly string[];
}

export interface AssessmentBatch {
  readonly assessments: readonly PatientAssessment[];
  readonly rejected: readonly RejectedRecord[];
}

const scoreOrZero = <T>(parsed: Parsed<T>, score: (value: T) => number): number =>
  parsed.ok ? score(parsed.value) : 0;

export function assessPatient(patientId: string, record: Record<string, unknown>): PatientAssessment {
  const bloodPressure = parseBloodPressure(record['blood_pressure']);
  const temperature = parseTemperature(record['temperature']);
  const age = parseAge(record['age']);

  const scores = {
    bloodPressure: scoreOrZero(bloodPressure, scoreBloodPressure),
    temperature: scoreOrZero(temperature, scoreTemperature),
    age: scoreOrZero(age, scoreAge),
  };

  const dataQualityIssues: DataQualityIssue[] = [];
  if (!bloodPressure.ok) dataQualityIssues.push({ field: 'blood_pressure', reason: bloodPressure.reason });
  if (!temperature.ok) dataQualityIssues.push({ field: 'temperature', reason: temperature.reason });
  if (!age.ok) dataQualityIssues.push({ field: 'age', reason: age.reason });

  return {
    patientId,
    bloodPressure,
    temperature,
    age,
    scores,
    totalScore: scores.bloodPressure + scores.temperature + scores.age,
    hasFever: temperature.ok && isFever(temperature.value),
    dataQualityIssues,
  };
}

export function assessPatients(records: readonly unknown[]): AssessmentBatch {
  const assessments: PatientAssessment[] = [];
  const rejected: RejectedRecord[] = [];

  records.forEach((record, index) => {
    if (!isPlainObject(record)) {
      rejected.push({ index, reason: `not an object (${record === null ? 'null' : typeof record})`, fieldNames: [] });
      return;
    }
    const patientId = readPatientId(record);
    if (patientId === undefined) {
      rejected.push({ index, reason: 'missing or invalid patient_id', fieldNames: Object.keys(record) });
      return;
    }
    assessments.push(assessPatient(patientId, record));
  });

  return { assessments, rejected };
}
