import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../../src/pipeline.js';
import { createTestClient, json, type RecordedCall } from '../helpers/fakeFetch.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/livePatients.json', import.meta.url), 'utf8')) as {
  records: Array<{ patient_id: string }>;
};

const EXPECTED = {
  high_risk_patients: [
    'DEMO002',
    'DEMO006',
    'DEMO007',
    'DEMO008',
    'DEMO010',
    'DEMO012',
    'DEMO016',
    'DEMO019',
    'DEMO020',
    'DEMO021',
    'DEMO022',
    'DEMO027',
    'DEMO028',
    'DEMO031',
    'DEMO032',
    'DEMO033',
    'DEMO040',
    'DEMO041',
    'DEMO045',
    'DEMO048',
  ],
  fever_patients: ['DEMO005', 'DEMO008', 'DEMO009', 'DEMO012', 'DEMO021', 'DEMO023', 'DEMO037', 'DEMO038', 'DEMO047'],
  data_quality_issues: ['DEMO004', 'DEMO005', 'DEMO007', 'DEMO023', 'DEMO024', 'DEMO035', 'DEMO036', 'DEMO043'],
};

function flakyLiveLikeServer() {
  const records = fixture.records;
  let call = 0;
  return ({ url }: RecordedCall) => {
    call++;
    if (call === 1) return json({ error: 'Rate limit exceeded', message: 'Too many requests.', retry_after: 2 }, 429);
    if (call === 3) return json({ error: 'Internal Server Error' }, 500);
    if (call === 5) return json({ error: 'Service Unavailable' }, 503);
    if (call === 6) return json({ metadata: { version: 'v1.0' } }); // 200 with no patient array

    const page = Number(url.searchParams.get('page'));
    const limit = Number(url.searchParams.get('limit'));
    const slice = records.slice((page - 1) * limit, page * limit);
    const totalPages = Math.ceil(records.length / limit);
    if (page % 2 === 0) {
      return json({
        patients: slice,
        count: slice.length,
        total_records: records.length,
        current_page: page,
        per_page: limit,
      });
    }
    return json({
      data: slice,
      pagination: { page, limit, total: records.length, totalPages, hasNext: page < totalPages, hasPrevious: page > 1 },
    });
  };
}

describe('end-to-end analysis of the live dataset', () => {
  it.each([5, 20])('produces the hand-verified alert lists (page size %i) despite API failures', async (pageSize) => {
    const { client } = createTestClient(flakyLiveLikeServer(), {
      maxRetries: 5,
      baseDelayMs: 1,
      maxDelayMs: 1,
      maxRetryAfterMs: 60_000, // sleeps are instant in tests, so honouring retry_after costs nothing
    });
    const result = await runPipeline(client, { pageSize });

    expect(result.fetch.complete).toBe(true);
    expect(result.batch.assessments).toHaveLength(47);
    expect(result.batch.rejected).toEqual([]);
    expect(result.alerts).toEqual(EXPECTED);
  });

  it('fixture sanity: 47 unique patients', () => {
    expect(new Set(fixture.records.map((r) => r.patient_id)).size).toBe(47);
  });
});
