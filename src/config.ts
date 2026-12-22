import { MAX_PAGE_SIZE } from './api/patientsApi.js';

export interface AppConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly pageSize: number;
  readonly timeoutMs: number;
  readonly maxRetries: number;
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export const DEFAULT_BASE_URL = 'https://assessment.ksensetech.com/api';

const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

function intFromEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiKey = env['KSENSE_API_KEY']?.trim();
  if (!apiKey) {
    throw new ConfigError('KSENSE_API_KEY is not set. Copy .env.example to .env and add your key.');
  }

  const baseUrl = env['KSENSE_BASE_URL']?.trim() || DEFAULT_BASE_URL;
  let parsedBaseUrl: URL;
  try {
    parsedBaseUrl = new URL(baseUrl);
  } catch {
    throw new ConfigError(`KSENSE_BASE_URL is not a valid URL: "${baseUrl}"`);
  }
  if (parsedBaseUrl.protocol !== 'https:' && parsedBaseUrl.protocol !== 'http:') {
    throw new ConfigError(`KSENSE_BASE_URL must start with https:// or http://: "${baseUrl}"`);
  }
  if (parsedBaseUrl.protocol === 'http:' && !LOCAL_HOSTS.has(parsedBaseUrl.hostname)) {
    throw new ConfigError(`KSENSE_BASE_URL must use https:// (http:// is only allowed for localhost): "${baseUrl}"`);
  }
  if (/[?#]/.test(baseUrl)) {
    throw new ConfigError(`KSENSE_BASE_URL must not contain a query string or fragment: "${baseUrl}"`);
  }

  return {
    apiKey,
    baseUrl,
    pageSize: intFromEnv(env, 'KSENSE_PAGE_SIZE', MAX_PAGE_SIZE, 1, MAX_PAGE_SIZE),
    timeoutMs: intFromEnv(env, 'KSENSE_TIMEOUT_MS', 10_000, 100, 120_000),
    maxRetries: intFromEnv(env, 'KSENSE_MAX_RETRIES', 6, 0, 20),
  };
}
