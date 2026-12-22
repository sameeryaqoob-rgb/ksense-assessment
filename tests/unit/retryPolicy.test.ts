import { describe, expect, it } from 'vitest';
import { backoffDelayMs, nextDelayMs, parseRetryAfterMs, type RetryPolicy } from '../../src/http/retryPolicy.js';

const policy: RetryPolicy = { maxRetries: 5, baseDelayMs: 500, maxDelayMs: 4_000, maxRetryAfterMs: 30_000 };

describe('backoffDelayMs', () => {
  it('grows exponentially and is capped', () => {
    const noJitter = () => 1; // upper end of the jitter range
    expect([1, 2, 3, 4, 5, 6].map((n) => backoffDelayMs(n, policy, noJitter))).toEqual([
      500, 1000, 2000, 4000, 4000, 4000,
    ]);
  });

  it('never waits less than half the nominal delay', () => {
    expect(backoffDelayMs(3, policy, () => 0)).toBe(1000);
  });
});

describe('parseRetryAfterMs', () => {
  it('reads retry_after seconds from the JSON body (what this API actually sends)', () => {
    expect(parseRetryAfterMs(null, { error: 'Rate limit exceeded', retry_after: 28 })).toBe(28_000);
  });

  it('accepts retry_after sent as a numeric string', () => {
    expect(parseRetryAfterMs(null, { retry_after: '28' })).toBe(28_000);
    expect(parseRetryAfterMs(null, { retry_after: ' 1.5 ' })).toBe(1_500);
    expect(parseRetryAfterMs(null, { retry_after: '-1' })).toBeUndefined();
    expect(parseRetryAfterMs(null, { retry_after: '1e3' })).toBeUndefined();
    expect(parseRetryAfterMs(null, { retry_after: '' })).toBeUndefined();
  });

  it('ignores a header that is neither seconds nor an HTTP date, and uses the body hint instead', () => {
    // Date.parse('-1') and Date.parse('1') are valid (years), which used to mean "wait 0 ms".
    expect(parseRetryAfterMs('-1', { retry_after: 28 })).toBe(28_000);
    expect(parseRetryAfterMs('2026', { retry_after: 28 })).toBe(2_026_000); // plain seconds, as the standard says
    expect(parseRetryAfterMs('next tuesday', { retry_after: 28 })).toBe(28_000);
    expect(parseRetryAfterMs('0x10', undefined)).toBeUndefined();
  });

  it('prefers a Retry-After header given in seconds', () => {
    expect(parseRetryAfterMs('3', { retry_after: 28 })).toBe(3_000);
  });

  it('supports a Retry-After HTTP date', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfterMs('Thu, 01 Jan 2026 00:00:05 GMT', undefined, now)).toBe(5_000);
  });

  it('ignores garbage hints', () => {
    expect(parseRetryAfterMs('soon', { retry_after: 'later' })).toBeUndefined();
    expect(parseRetryAfterMs(null, { retry_after: -1 })).toBeUndefined();
    expect(parseRetryAfterMs(null, undefined)).toBeUndefined();
  });
});

describe('nextDelayMs', () => {
  it('honours the full server hint plus a small margin (never retries early)', () => {
    expect(nextDelayMs(1, policy, 2_000)).toBe(2_250);
    expect(nextDelayMs(1, policy, 28_000)).toBe(28_250);
  });

  it('falls back to backoff without a hint', () => {
    expect(nextDelayMs(2, policy, undefined, () => 1)).toBe(1000);
  });
});
