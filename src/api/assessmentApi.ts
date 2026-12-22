import type { AlertLists } from '../core/alerts.js';
import type { HttpClient } from '../http/httpClient.js';
import { isPlainObject } from '../utils/isPlainObject.js';

export async function submitAssessment(client: HttpClient, alerts: AlertLists): Promise<Record<string, unknown>> {
  return client.request('/submit-assessment', {
    method: 'POST',
    body: alerts,
    retryMode: 'rate-limit-only',
    acceptNonJsonBody: true,
    parse: (json, text) => (isPlainObject(json) ? json : { unexpectedResponseBody: text.slice(0, 2000) }),
  });
}
