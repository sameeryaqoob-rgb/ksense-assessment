import { HttpClient, type FetchFn } from '../../src/http/httpClient.js';
import type { RetryPolicy } from '../../src/http/retryPolicy.js';

export interface RecordedCall {
  readonly url: URL;
  readonly init: RequestInit;
}

export type Responder = (call: RecordedCall, callIndex: number) => Response | Promise<Response>;

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export const text = (body: string, status = 200): Response => new Response(body, { status });

export function createFakeFetch(responder: Responder): { fetch: FetchFn; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetch: FetchFn = async (input, init) => {
    const call = { url: new URL(input), init };
    calls.push(call);
    return responder(call, calls.length - 1);
  };
  return { fetch, calls };
}

export function scripted(...steps: Array<Response | Error | (() => Response)>): Responder {
  return (_call, index) => {
    const step = steps[index];
    if (step === undefined) throw new Error(`fake API: unexpected call #${index + 1}`);
    if (step instanceof Error) throw step;
    return typeof step === 'function' ? step() : step;
  };
}

export const FAST_RETRY_POLICY: RetryPolicy = {
  maxRetries: 3,
  baseDelayMs: 100,
  maxDelayMs: 1_000,
  maxRetryAfterMs: 60_000,
};

export function createTestClient(responder: Responder, retryPolicy: RetryPolicy = FAST_RETRY_POLICY) {
  const { fetch, calls } = createFakeFetch(responder);
  const sleeps: number[] = [];
  const client = new HttpClient({
    baseUrl: 'https://api.test/api/',
    apiKey: 'test-key',
    timeoutMs: 1_000,
    retryPolicy,
    fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
  });
  return { client, calls, sleeps };
}
