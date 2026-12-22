import { silentLogger, type Logger } from '../logger.js';
import { ApiError, MalformedResponseError } from './errors.js';
import {
  DEFAULT_RETRY_POLICY,
  RETRYABLE_STATUSES,
  nextDelayMs,
  parseRetryAfterMs,
  type RetryPolicy,
} from './retryPolicy.js';

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
export type SleepFn = (ms: number) => Promise<void>;

export type RetryMode = 'idempotent' | 'rate-limit-only';

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly timeoutMs: number;
  readonly retryPolicy?: RetryPolicy;
  readonly fetch?: FetchFn;
  readonly sleep?: SleepFn;
  readonly random?: () => number;
  readonly logger?: Logger;
}

export interface RequestOptions<T> {
  readonly method?: 'GET' | 'POST';
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  readonly retryMode?: RetryMode;
  readonly acceptNonJsonBody?: boolean;
  readonly parse: (json: unknown, text: string) => T;
}

type AttemptFailure =
  | { kind: 'status'; status: number; body: string; retryAfterMs: number | undefined }
  | { kind: 'network'; error: unknown }
  | { kind: 'malformed'; error: unknown; status: number; body: string };

const defaultSleep: SleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false; error: unknown } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error };
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export class HttpClient {
  private readonly baseUrl: string;
  private readonly retryPolicy: RetryPolicy;
  private readonly fetchFn: FetchFn;
  private readonly sleep: SleepFn;
  private readonly random: () => number;
  private readonly logger: Logger;

  constructor(private readonly options: HttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.retryPolicy = options.retryPolicy ?? DEFAULT_RETRY_POLICY;
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.logger = options.logger ?? silentLogger;
  }

  async request<T>(path: string, options: RequestOptions<T>): Promise<T> {
    const method = options.method ?? 'GET';
    const retryMode = options.retryMode ?? (method === 'GET' ? 'idempotent' : 'rate-limit-only');
    const url = this.buildUrl(path, options.query);
    const label = `${method} ${path}${options.query ? ` ${JSON.stringify(options.query)}` : ''}`;
    const maxAttempts = this.retryPolicy.maxRetries + 1;

    for (let attempt = 1; ; attempt++) {
      const outcome = await this.attempt(url, method, options);
      if (outcome.ok) {
        if (attempt > 1) this.logger.info(`${label} succeeded on attempt ${attempt}`);
        return outcome.value;
      }

      const failure = outcome.failure;
      if (!this.isRetryable(failure, retryMode)) {
        throw this.toApiError(label, failure, attempt, 'not retryable');
      }
      if (attempt >= maxAttempts) {
        throw this.toApiError(label, failure, attempt, `gave up after ${attempt} attempts`);
      }

      const retryAfterMs = failure.kind === 'status' ? failure.retryAfterMs : undefined;
      if (retryAfterMs !== undefined && retryAfterMs > this.retryPolicy.maxRetryAfterMs) {
        const waitSeconds = Math.ceil(retryAfterMs / 1000);
        const limitSeconds = this.retryPolicy.maxRetryAfterMs / 1000;
        throw this.toApiError(
          label,
          failure,
          attempt,
          `server asked to wait ${waitSeconds} s, longer than the ${limitSeconds} s limit; try again later`,
        );
      }

      const delay = nextDelayMs(attempt, this.retryPolicy, retryAfterMs, this.random);
      this.logger.warn(
        `${label} attempt ${attempt}/${maxAttempts} failed (${this.summarize(failure)}); retrying in ${delay} ms`,
      );
      await this.sleep(delay);
    }
  }

  private buildUrl(path: string, query: RequestOptions<unknown>['query']): string {
    const url = new URL(`${this.baseUrl}/${path.replace(/^\/+/, '')}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, String(value));
    return url.toString();
  }

  private async attempt<T>(
    url: string,
    method: 'GET' | 'POST',
    options: RequestOptions<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; failure: AttemptFailure }> {
    const headers: Record<string, string> = { 'x-api-key': this.options.apiKey, accept: 'application/json' };
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(this.options.timeoutMs),
      redirect: 'manual',
    };
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    let text: string;
    try {
      response = await this.fetchFn(url, init);
      text = await response.text();
    } catch (error) {
      return { ok: false, failure: { kind: 'network', error } };
    }

    const json = tryParseJson(text);

    if (!response.ok) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), json.ok ? json.value : undefined);
      return { ok: false, failure: { kind: 'status', status: response.status, body: text, retryAfterMs } };
    }

    if (!json.ok && !options.acceptNonJsonBody) {
      return { ok: false, failure: { kind: 'malformed', error: json.error, status: response.status, body: text } };
    }

    try {
      return { ok: true, value: options.parse(json.ok ? json.value : undefined, text) };
    } catch (error) {
      if (error instanceof MalformedResponseError) {
        return { ok: false, failure: { kind: 'malformed', error, status: response.status, body: text } };
      }
      throw error;
    }
  }

  private isRetryable(failure: AttemptFailure, mode: RetryMode): boolean {
    if (mode === 'rate-limit-only') return failure.kind === 'status' && failure.status === 429;
    if (failure.kind === 'status') return RETRYABLE_STATUSES.has(failure.status);
    return true;
  }

  private summarize(failure: AttemptFailure): string {
    switch (failure.kind) {
      case 'status':
        return `HTTP ${failure.status}`;
      case 'network':
        return describe(failure.error);
      case 'malformed':
        return `malformed response: ${describe(failure.error)}`;
    }
  }

  private toApiError(label: string, failure: AttemptFailure, attempts: number, why: string): ApiError {
    const message = `${label} failed (${this.summarize(failure)}; ${why})`;
    switch (failure.kind) {
      case 'status':
        return new ApiError(message, { status: failure.status, attempts, body: failure.body.slice(0, 500) });
      case 'network':
        return new ApiError(message, { attempts, cause: failure.error });
      case 'malformed':
        return new ApiError(message, {
          status: failure.status,
          attempts,
          body: failure.body.slice(0, 500),
          cause: failure.error,
        });
    }
  }
}
