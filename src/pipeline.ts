import { fetchAllPatients, type FetchPatientsResult } from './api/patientsApi.js';
import { buildAlertLists, type AlertLists } from './core/alerts.js';
import { assessPatients, type AssessmentBatch } from './core/patientAssessment.js';
import type { HttpClient } from './http/httpClient.js';
import { silentLogger, type Logger } from './logger.js';

export interface PipelineResult {
  readonly fetch: Omit<FetchPatientsResult, 'records'>;
  readonly batch: AssessmentBatch;
  readonly alerts: AlertLists;
}

export async function runPipeline(
  client: HttpClient,
  options: { pageSize: number; logger?: Logger },
): Promise<PipelineResult> {
  const logger = options.logger ?? silentLogger;
  const { records, ...fetchSummary } = await fetchAllPatients(client, { pageSize: options.pageSize, logger });
  logger.info(`fetched ${records.length} patients in ${fetchSummary.pagesFetched} pages`);

  const batch = assessPatients(records);
  for (const rejected of batch.rejected) {
    const fields = rejected.fieldNames.length > 0 ? ` (fields: ${rejected.fieldNames.join(', ')})` : '';
    logger.warn(`record #${rejected.index} skipped: ${rejected.reason}${fields}`);
  }

  return { fetch: fetchSummary, batch, alerts: buildAlertLists(batch.assessments) };
}
