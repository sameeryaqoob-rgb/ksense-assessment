import { submitAssessment } from '../api/assessmentApi.js';
import { loadConfig, type AppConfig } from '../config.js';
import type { AlertLists } from '../core/alerts.js';
import type { Logger } from '../logger.js';
import {
  findEarlierSubmissions,
  newSubmissionRecordFile,
  readSubmissionFile,
  relativePath,
  SUBMISSION_FILE,
  writeJson,
} from '../outputFiles.js';
import { formatAlertLists } from '../report.js';
import { createClient } from './createClient.js';

async function sendSubmission(config: AppConfig, logger: Logger, payload: AlertLists): Promise<void> {
  const recordFile = newSubmissionRecordFile();

  await writeJson(recordFile, { status: 'pending', submitted: payload });

  let response: Record<string, unknown>;
  try {
    response = await submitAssessment(createClient(config, logger), payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await writeJson(recordFile, { status: 'failed', submitted: payload, error: message });
    } catch (writeError) {
      const writeMessage = writeError instanceof Error ? writeError.message : String(writeError);
      logger.error(`Could not mark ${relativePath(recordFile)} as failed (it still says "pending"): ${writeMessage}`);
    }
    logger.error(
      `Submission failed. The server may still have counted it as an attempt; see ${relativePath(recordFile)}` +
        ' before submitting again.',
    );
    throw error;
  }

  process.stdout.write(`${JSON.stringify(response, null, 2)}\n`);
  if ('unexpectedResponseBody' in response) {
    logger.warn(
      'The server accepted the submission but its reply was not a JSON object; the raw reply is shown above.',
    );
  }
  try {
    await writeJson(recordFile, { status: 'submitted', submitted: payload, response });
    logger.info(`response saved to ${relativePath(recordFile)}`);
  } catch (writeError) {
    const writeMessage = writeError instanceof Error ? writeError.message : String(writeError);
    logger.error(
      `The submission SUCCEEDED (response above), but ${relativePath(recordFile)} could not be updated` +
        ` and still says "pending": ${writeMessage}. Do not submit again.`,
    );
  }
}

export async function runSubmitCommand(logger: Logger, flags: readonly string[]): Promise<number> {
  const payload = await readSubmissionFile(logger);
  if (!payload) return 1;

  process.stdout.write(`Payload from ${relativePath(SUBMISSION_FILE)}:\n${formatAlertLists(payload)}\n\n`);

  const earlierSubmissions = await findEarlierSubmissions();
  if (earlierSubmissions.length > 0) {
    logger.warn(`Earlier submission records in output/: ${earlierSubmissions.join(', ')}`);
  }

  if (!flags.includes('--confirm')) {
    process.stdout.write('Dry run: nothing was submitted. Add --confirm to submit (this uses one of your attempts).\n');
    return 0;
  }

  if (earlierSubmissions.length > 0 && !flags.includes('--force')) {
    logger.error(
      'Not submitting: an earlier attempt is on record and each submission uses one of a limited number of attempts.' +
        ' Check the records above, then add --force to submit again.',
    );
    return 1;
  }

  await sendSubmission(loadConfig(), logger, payload);
  return 0;
}
