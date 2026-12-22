import type { AppConfig } from '../config.js';
import { HttpClient } from '../http/httpClient.js';
import { DEFAULT_RETRY_POLICY } from '../http/retryPolicy.js';
import type { Logger } from '../logger.js';

export function createClient(config: AppConfig, logger: Logger): HttpClient {
  return new HttpClient({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    timeoutMs: config.timeoutMs,
    retryPolicy: { ...DEFAULT_RETRY_POLICY, maxRetries: config.maxRetries },
    logger,
  });
}
