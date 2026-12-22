export interface RetryPolicy {
  readonly maxRetries: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly maxRetryAfterMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: 6,
  baseDelayMs: 500,
  maxDelayMs: 15_000,
  maxRetryAfterMs: 60_000,
};

export const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504]);

const RETRY_AFTER_MARGIN_MS = 250;
const SECONDS_PATTERN = /^\d+(?:\.\d+)?$/;
const HTTP_DATE_PATTERN = /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

function toSeconds(hint: unknown): number | undefined {
  if (typeof hint === 'number') return Number.isFinite(hint) && hint >= 0 ? hint : undefined;
  if (typeof hint === 'string' && SECONDS_PATTERN.test(hint.trim())) return Number(hint.trim());
  return undefined;
}

export function backoffDelayMs(attempt: number, policy: RetryPolicy, random: () => number = Math.random): number {
  const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
  return Math.round(exponential / 2 + random() * (exponential / 2));
}

export function parseRetryAfterMs(header: string | null, body: unknown, now: number = Date.now()): number | undefined {
  const trimmedHeader = header?.trim() ?? '';
  if (SECONDS_PATTERN.test(trimmedHeader)) return Number(trimmedHeader) * 1000;
  if (HTTP_DATE_PATTERN.test(trimmedHeader)) {
    const date = Date.parse(trimmedHeader);
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  if (typeof body === 'object' && body !== null) {
    const seconds = toSeconds((body as Record<string, unknown>)['retry_after']);
    if (seconds !== undefined) return seconds * 1000;
  }
  return undefined;
}

export function nextDelayMs(
  attempt: number,
  policy: RetryPolicy,
  retryAfterMs: number | undefined,
  random: () => number = Math.random,
): number {
  if (retryAfterMs !== undefined) {
    return retryAfterMs + RETRY_AFTER_MARGIN_MS;
  }
  return backoffDelayMs(attempt, policy, random);
}
