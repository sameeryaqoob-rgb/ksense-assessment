import type { PipelineResult } from './pipeline.js';
import { HIGH_RISK_MIN_SCORE, type AlertLists } from './core/alerts.js';
import type { PatientAssessment } from './core/patientAssessment.js';
import type { Parsed } from './core/vitals.js';

function formatParsed<T>(parsed: Parsed<T>, format: (value: T) => string): string {
  return parsed.ok ? format(parsed.value) : 'INVALID';
}

function formatFlags(assessment: PatientAssessment): string {
  const flags: string[] = [];
  if (assessment.totalScore >= HIGH_RISK_MIN_SCORE) flags.push('HIGH-RISK');
  if (assessment.hasFever) flags.push('FEVER');
  if (assessment.dataQualityIssues.length > 0) flags.push('DATA');
  return flags.join(' ');
}

function toTableRow(assessment: PatientAssessment): string[] {
  return [
    assessment.patientId,
    formatParsed(assessment.bloodPressure, (bloodPressure) => `${bloodPressure.systolic}/${bloodPressure.diastolic}`),
    String(assessment.scores.bloodPressure),
    formatParsed(assessment.temperature, String),
    String(assessment.scores.temperature),
    formatParsed(assessment.age, String),
    String(assessment.scores.age),
    String(assessment.totalScore),
    formatFlags(assessment),
    assessment.dataQualityIssues.map((issue) => `${issue.field}: ${issue.reason}`).join('; '),
  ];
}

function formatTable(header: string[], rows: string[][]): string {
  const columnWidths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((cells) => (cells[column] ?? '').length)),
  );
  const formatLine = (cells: string[]): string =>
    cells
      .map((cell, column) => cell.padEnd(columnWidths[column] ?? 0))
      .join('  ')
      .trimEnd();
  const separator = columnWidths.map((width) => '-'.repeat(width));
  return [formatLine(header), formatLine(separator), ...rows.map(formatLine)].join('\n');
}

export function formatAlertLists(alerts: AlertLists): string {
  return [
    `High-risk patients   (${alerts.high_risk_patients.length}): ${alerts.high_risk_patients.join(', ')}`,
    `Fever patients       (${alerts.fever_patients.length}): ${alerts.fever_patients.join(', ')}`,
    `Data quality issues  (${alerts.data_quality_issues.length}): ${alerts.data_quality_issues.join(', ')}`,
  ].join('\n');
}

export function formatReport(result: PipelineResult): string {
  const { fetch, batch, alerts } = result;
  const header = ['ID', 'BP', 'pts', 'Temp', 'pts', 'Age', 'pts', 'Total', 'Flags', 'Data issues'];
  return [
    `Patients received: ${batch.assessments.length + batch.rejected.length}` +
      ` (API reported ${fetch.reportedTotal ?? 'n/a'}; pages ${fetch.pagesFetched};` +
      ` duplicates dropped ${fetch.duplicatesDropped}; records rejected ${batch.rejected.length})`,
    '',
    formatTable(header, batch.assessments.map(toTableRow)),
    '',
    formatAlertLists(alerts),
  ].join('\n');
}
