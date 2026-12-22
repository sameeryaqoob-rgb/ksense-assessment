import { existsSync } from 'node:fs';
import { runAnalyzeCommand } from './commands/analyze.js';
import { runSubmitCommand } from './commands/submit.js';
import { ConfigError, loadConfig } from './config.js';
import { ApiError } from './http/errors.js';
import { createConsoleLogger, type Logger } from './logger.js';

const USAGE = 'Usage: npm run analyze | npm run submit [-- --confirm [--force]]';

function loadEnvFile(): void {
  if (!existsSync('.env')) return;
  try {
    process.loadEnvFile('.env');
  } catch (error) {
    throw new ConfigError(`Could not read .env: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function reportError(error: unknown, logger: Logger): number {
  if (error instanceof ConfigError) {
    logger.error(error.message);
    return 2;
  }
  if (error instanceof ApiError) {
    logger.error(error.message);
    if (error.details.body) logger.error(`response body: ${error.details.body}`);
    return 1;
  }
  logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  return 1;
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...flags] = argv;
  const logger = createConsoleLogger({ verbose: flags.includes('--verbose') });

  if (command !== 'analyze' && command !== 'submit') {
    logger.error(`Unknown command "${command ?? ''}". ${USAGE}`);
    return 2;
  }

  try {
    loadEnvFile();
    if (command === 'analyze') return await runAnalyzeCommand(loadConfig(), logger);
    return await runSubmitCommand(logger, flags);
  } catch (error) {
    return reportError(error, logger);
  }
}

process.exitCode = await main(process.argv.slice(2));
