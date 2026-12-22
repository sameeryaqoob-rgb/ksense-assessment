import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isAlertLists, type AlertLists } from './core/alerts.js';
import type { Logger } from './logger.js';

export const OUTPUT_DIR = path.resolve('output');
export const SUBMISSION_FILE = path.join(OUTPUT_DIR, 'submission.json');
export const ANALYSIS_FILE = path.join(OUTPUT_DIR, 'analysis.json');

const SUBMISSION_RECORD_PATTERN = /^submission-result-.*\.json$/;

export function relativePath(file: string): string {
  return path.relative(process.cwd(), file);
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function removePreviousResults(): Promise<void> {
  await rm(SUBMISSION_FILE, { force: true });
  await rm(ANALYSIS_FILE, { force: true });
}

export async function readSubmissionFile(logger: Logger): Promise<AlertLists | undefined> {
  if (!existsSync(SUBMISSION_FILE)) {
    logger.error(`${relativePath(SUBMISSION_FILE)} not found. Run "npm run analyze" first.`);
    return undefined;
  }

  let payload: unknown;
  try {
    const text = (await readFile(SUBMISSION_FILE, 'utf8')).replace(/^\uFEFF/, '');
    payload = JSON.parse(text);
  } catch {
    payload = undefined;
  }
  if (!isAlertLists(payload)) {
    logger.error(
      `${relativePath(SUBMISSION_FILE)} is not valid JSON in the expected shape` +
        ' (three lists of patient IDs, each non-empty, without surrounding spaces, and not repeated).' +
        ' Re-run "npm run analyze".',
    );
    return undefined;
  }
  return {
    high_risk_patients: payload.high_risk_patients,
    fever_patients: payload.fever_patients,
    data_quality_issues: payload.data_quality_issues,
  };
}

export async function findEarlierSubmissions(): Promise<string[]> {
  if (!existsSync(OUTPUT_DIR)) return [];
  const fileNames = await readdir(OUTPUT_DIR);
  return fileNames.filter((fileName) => SUBMISSION_RECORD_PATTERN.test(fileName)).sort();
}

export function newSubmissionRecordFile(): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(OUTPUT_DIR, `submission-result-${timestamp}.json`);
}
