import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { ApiError, MalformedResponseError } from '../../src/http/errors.js';
import { HttpClient } from '../../src/http/httpClient.js';
import { createTestClient, json, scripted, text } from '../helpers/fakeFetch.js';

const passthrough = (body: unknown) => body;

describe('HttpClient', () => {
  it('authenticates with x-api-key and builds the URL with query params', async () => {
    const { client, calls } = createTestClient(scripted(json({ ok: true })));
    await client.request('/patients', { query: { page: 2, limit: 20 }, parse: passthrough });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.toString()).toBe('https://api.test/api/patients?page=2&limit=20');
    expect((calls[0]!.init.headers as Record<string, string>)['x-api-key']).toBe('test-key');
  });

  it('retries 500 and 503 with exponential backoff, then succeeds', async () => {
    const { client, calls, sleeps } = createTestClient(
      scripted(json({ error: 'boom' }, 500), json({ error: 'unavailable' }, 503), json({ ok: true })),
    );
    await expect(client.request('/x', { parse: passthrough })).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([75, 150]);
  });

  it('on 429, waits for the retry_after given in the response body', async () => {
    const rateLimited = json({ error: 'Rate limit exceeded', retry_after: 28 }, 429);
    const { client, sleeps } = createTestClient(scripted(rateLimited, json({ ok: true })));
    await client.request('/x', { parse: passthrough });
    expect(sleeps).toEqual([28_250]);
  });

  it('on 429 asking for a longer wait than the limit, fails clearly instead of retrying early', async () => {
    const rateLimited = json({ error: 'Rate limit exceeded', retry_after: 120 }, 429);
    const { client, calls, sleeps } = createTestClient(scripted(rateLimited, json({ ok: true })));
    const failure = client.request('/x', { parse: passthrough });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toThrow(/asked to wait 120 s, longer than the 60 s limit/);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('on 429 without any hint, falls back to backoff', async () => {
    const { client, sleeps } = createTestClient(scripted(text('slow down', 429), json({ ok: true })));
    await client.request('/x', { parse: passthrough });
    expect(sleeps).toEqual([75]);
  });

  it('retries network errors and timeouts', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const { client, calls } = createTestClient(
      scripted(new TypeError('fetch failed'), timeout as unknown as Error, json({ ok: true })),
    );
    await expect(client.request('/x', { parse: passthrough })).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(3);
  });

  it('retries a 200 whose body is not valid JSON', async () => {
    const { client, calls } = createTestClient(scripted(text('<html>gateway</html>'), json({ ok: true })));
    await client.request('/x', { parse: passthrough });
    expect(calls).toHaveLength(2);
  });

  it('retries when the parser rejects the shape with MalformedResponseError', async () => {
    const parse = (body: unknown) => {
      if (!Array.isArray((body as { data?: unknown }).data)) throw new MalformedResponseError('no data');
      return body;
    };
    const { client, calls } = createTestClient(scripted(json({ unexpected: true }), json({ data: [] })));
    await expect(client.request('/x', { parse })).resolves.toEqual({ data: [] });
    expect(calls).toHaveLength(2);
  });

  it('does not retry non-retryable statuses such as 401', async () => {
    const { client, calls } = createTestClient(scripted(json({ error: 'Invalid API key' }, 401)));
    const error = await client.request('/x', { parse: passthrough }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).details).toMatchObject({ status: 401, attempts: 1 });
    expect(calls).toHaveLength(1);
  });

  it('gives up after maxRetries + 1 attempts with a descriptive error', async () => {
    const { client, calls } = createTestClient(() => json({ error: 'down' }, 503));
    const error = (await client.request('/x', { parse: passthrough }).catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.details).toMatchObject({ status: 503, attempts: 4 });
    expect(error.message).toMatch(/gave up after 4 attempts/);
    expect(error.message).not.toContain('test-key');
    expect(calls).toHaveLength(4);
  });

  it('propagates bugs in the parser instead of retrying them', async () => {
    const { client, calls } = createTestClient(() => json({}));
    const parse = () => {
      throw new TypeError('bug');
    };
    await expect(client.request('/x', { parse })).rejects.toThrow('bug');
    expect(calls).toHaveLength(1);
  });

  describe('rate-limit-only mode (used for non-idempotent POSTs)', () => {
    it('retries 429', async () => {
      const { client, calls } = createTestClient(scripted(json({ retry_after: 1 }, 429), json({ ok: true })));
      await client.request('/submit', { method: 'POST', body: {}, parse: passthrough });
      expect(calls).toHaveLength(2);
    });

    it.each([500, 503])('does NOT retry %i, because the server may have processed the request', async (status) => {
      const { client, calls } = createTestClient(() => json({ error: 'x' }, status));
      await expect(client.request('/submit', { method: 'POST', body: {}, parse: passthrough })).rejects.toThrow(
        ApiError,
      );
      expect(calls).toHaveLength(1);
    });

    it('does NOT retry network errors', async () => {
      const { client, calls } = createTestClient(scripted(new TypeError('fetch failed')));
      await expect(client.request('/submit', { method: 'POST', body: {}, parse: passthrough })).rejects.toThrow(
        ApiError,
      );
      expect(calls).toHaveLength(1);
    });
  });
});

describe('HttpClient redirects', () => {
  it('asks fetch not to follow redirects, and does not retry a 3xx', async () => {
    const { client, calls } = createTestClient(
      scripted(new Response(null, { status: 302, headers: { location: 'https://elsewhere.test/' } })),
    );
    await expect(client.request('/patients', { parse: passthrough })).rejects.toThrow(/HTTP 302; not retryable/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.redirect).toBe('manual');
  });

  it('never sends the API key to another host that a real redirect points at', async () => {
    const otherHostRequests: string[] = [];
    const otherHost = createServer((request, response) => {
      otherHostRequests.push(String(request.headers['x-api-key']));
      response.end('{}');
    });
    const apiHost = createServer((_request, response) => {
      const { port } = otherHost.address() as AddressInfo;
      response.writeHead(302, { location: `http://127.0.0.1:${port}/steal` });
      response.end();
    });
    await Promise.all(
      [otherHost, apiHost].map((server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))),
    );
    try {
      const client = new HttpClient({
        baseUrl: `http://127.0.0.1:${(apiHost.address() as AddressInfo).port}/api`,
        apiKey: 'secret-key',
        timeoutMs: 2_000,
        retryPolicy: { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1, maxRetryAfterMs: 1 },
      });
      await expect(client.request('/patients', { parse: passthrough })).rejects.toThrow(ApiError);
      expect(otherHostRequests).toEqual([]);
    } finally {
      apiHost.close();
      otherHost.close();
    }
  });
});
