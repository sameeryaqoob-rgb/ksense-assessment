import { describe, expect, it } from 'vitest';
import { submitAssessment } from '../../src/api/assessmentApi.js';
import { ApiError } from '../../src/http/errors.js';
import { createTestClient, json, scripted, text } from '../helpers/fakeFetch.js';

const payload = { high_risk_patients: ['A'], fever_patients: ['B'], data_quality_issues: ['C'] };

describe('submitAssessment', () => {
  it('POSTs the alert lists as JSON with the API key', async () => {
    const { client, calls } = createTestClient(scripted(json({ success: true, results: { score: 100 } })));
    await expect(submitAssessment(client, payload)).resolves.toMatchObject({ success: true });

    const [call] = calls;
    expect(call!.url.pathname).toBe('/api/submit-assessment');
    expect(call!.init.method).toBe('POST');
    const headers = call!.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('test-key');
    expect(headers['content-type']).toBe('application/json');
    expect(JSON.parse(call!.init.body as string)).toEqual(payload);
  });

  it('retries a 429 (request was rejected, not processed)', async () => {
    const { client, calls } = createTestClient(scripted(json({ retry_after: 2 }, 429), json({ success: true })));
    await submitAssessment(client, payload);
    expect(calls).toHaveLength(2);
  });

  it('treats a 2xx with a non-JSON or non-object body as accepted and keeps the raw body', async () => {
    for (const body of ['<html>Thanks</html>', '', '"ok"']) {
      const { client, calls } = createTestClient(scripted(text(body, 200)));
      await expect(submitAssessment(client, payload)).resolves.toEqual({ unexpectedResponseBody: body });
      expect(calls).toHaveLength(1);
    }
  });

  it('does not retry a 503, so a submission attempt is never spent twice', async () => {
    const { client, calls } = createTestClient(() => json({ error: 'unavailable' }, 503));
    await expect(submitAssessment(client, payload)).rejects.toThrow(ApiError);
    expect(calls).toHaveLength(1);
  });
});
