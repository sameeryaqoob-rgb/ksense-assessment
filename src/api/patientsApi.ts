import { readPatientId } from '../core/patientRecord.js';
import type { HttpClient } from '../http/httpClient.js';
import { silentLogger, type Logger } from '../logger.js';
import { parsePatientsPage, type PatientsPage } from './patientsPage.js';

/** The largest page size the API accepts. */
export const MAX_PAGE_SIZE = 20;

export interface FetchPatientsOptions {
  readonly pageSize: number;
  readonly maxPages?: number;
  readonly logger?: Logger;
}

export interface FetchPatientsResult {
  readonly records: readonly unknown[];
  readonly pagesFetched: number;
  readonly reportedTotal?: number;
  readonly duplicatesDropped: number;
  readonly uniquePatients: number;
  readonly recordsWithoutId: number;
  readonly complete: boolean;
  readonly incompleteReason?: string;
}

function describeCompleteness(reportedTotal: number | undefined, uniquePatients: number, recordsWithoutId: number) {
  if (reportedTotal === undefined) {
    return `API never reported a total; cannot confirm that all ${uniquePatients} patients were received`;
  }
  if (recordsWithoutId > 0) {
    return `${recordsWithoutId} record(s) had no usable patient_id, so the count against the reported total cannot be trusted`;
  }
  if (uniquePatients !== reportedTotal) {
    return `API reported ${reportedTotal} patients but ${uniquePatients} distinct patients were received`;
  }
  return undefined;
}

export function hasMorePages(page: PatientsPage, pageNumber: number, pageSize: number): boolean {
  if (page.records.length === 0) return false;
  if (page.totalPages !== undefined && pageNumber < page.totalPages) return true;
  if (page.hasNext !== undefined) return page.hasNext;
  return page.records.length >= pageSize;
}

const MAX_EXPECTED_PATIENTS = 2_000;

export async function fetchAllPatients(
  client: HttpClient,
  options: FetchPatientsOptions,
): Promise<FetchPatientsResult> {
  const { pageSize, logger = silentLogger } = options;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new RangeError(`pageSize must be an integer between 1 and ${MAX_PAGE_SIZE}, got ${pageSize}`);
  }
  const maxPages = options.maxPages ?? Math.ceil(MAX_EXPECTED_PATIENTS / pageSize);

  const records: unknown[] = [];
  const seenIds = new Set<string>();
  let duplicatesDropped = 0;
  let recordsWithoutId = 0;
  let reportedTotal: number | undefined;

  for (let pageNumber = 1; ; pageNumber++) {
    if (pageNumber > maxPages) {
      throw new Error(`Pagination did not terminate within ${maxPages} pages; refusing to continue`);
    }

    const page = await client.request('/patients', {
      query: { page: pageNumber, limit: pageSize },
      parse: parsePatientsPage,
    });
    logger.debug(`page ${pageNumber}: ${page.records.length} records`);
    reportedTotal = page.totalRecords ?? reportedTotal;

    for (const record of page.records) {
      const patientId = readPatientId(record);
      if (patientId === undefined) {
        recordsWithoutId++;
      } else if (seenIds.has(patientId)) {
        duplicatesDropped++;
        logger.warn(`duplicate patient ${patientId} on page ${pageNumber}; keeping the first occurrence`);
        continue;
      } else {
        seenIds.add(patientId);
      }
      records.push(record);
    }

    const haveReportedTotal = reportedTotal !== undefined && seenIds.size >= reportedTotal;
    if (haveReportedTotal || !hasMorePages(page, pageNumber, pageSize)) {
      const problem = describeCompleteness(reportedTotal, seenIds.size, recordsWithoutId);
      if (problem !== undefined) logger.warn(problem);
      return {
        records,
        pagesFetched: pageNumber,
        duplicatesDropped,
        uniquePatients: seenIds.size,
        recordsWithoutId,
        complete: problem === undefined,
        ...(problem !== undefined && { incompleteReason: problem }),
        ...(reportedTotal !== undefined && { reportedTotal }),
      };
    }
  }
}
