import type { AppConfig } from '../config.js';
import type { Logger } from '../logger.js';
import { ANALYSIS_FILE, relativePath, removePreviousResults, SUBMISSION_FILE, writeJson } from '../outputFiles.js';
import { runPipeline } from '../pipeline.js';
import { formatReport } from '../report.js';
import { createClient } from './createClient.js';

export async function runAnalyzeCommand(config: AppConfig, logger: Logger): Promise<number> {
  await removePreviousResults();

  const result = await runPipeline(createClient(config, logger), { pageSize: config.pageSize, logger });
  process.stdout.write(`${formatReport(result)}\n`);
  await writeJson(ANALYSIS_FILE, { generatedAt: new Date().toISOString(), ...result });

  if (!result.fetch.complete) {
    logger.error(`Incomplete data: ${result.fetch.incompleteReason}. No submission file was written; re-run analyze.`);
    return 1;
  }

  await writeJson(SUBMISSION_FILE, result.alerts);
  logger.info(`wrote ${relativePath(SUBMISSION_FILE)} - review it, then run: npm run submit -- --confirm`);
  return 0;
}
