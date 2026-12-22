import { isPlainObject } from '../utils/isPlainObject.js';
import type { PatientAssessment } from './patientAssessment.js';

export const HIGH_RISK_MIN_SCORE = 4;

export interface AlertLists {
  readonly high_risk_patients: string[];
  readonly fever_patients: string[];
  readonly data_quality_issues: string[];
}

function selectPatientIds(
  assessments: readonly PatientAssessment[],
  predicate: (assessment: PatientAssessment) => boolean,
): string[] {
  const patientIds = assessments.filter(predicate).map((assessment) => assessment.patientId);
  return [...new Set(patientIds)].sort((first, second) => first.localeCompare(second));
}

export function buildAlertLists(assessments: readonly PatientAssessment[]): AlertLists {
  return {
    high_risk_patients: selectPatientIds(assessments, (assessment) => assessment.totalScore >= HIGH_RISK_MIN_SCORE),
    fever_patients: selectPatientIds(assessments, (assessment) => assessment.hasFever),
    data_quality_issues: selectPatientIds(assessments, (assessment) => assessment.dataQualityIssues.length > 0),
  };
}

function isPatientIdArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && item !== '' && item === item.trim()) &&
    new Set(value).size === value.length
  );
}

export function isAlertLists(value: unknown): value is AlertLists {
  if (!isPlainObject(value)) return false;
  return (
    isPatientIdArray(value['high_risk_patients']) &&
    isPatientIdArray(value['fever_patients']) &&
    isPatientIdArray(value['data_quality_issues'])
  );
}
