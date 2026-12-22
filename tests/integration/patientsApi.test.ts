import { describe, expect, it } from 'vitest';
import { fetchAllPatients } from '../../src/api/patientsApi.js';
import { json, type RecordedCall } from '../helpers/fakeFetch.js';
import { createTestClient } from '../helpers/fakeFetch.js';

const makePatients = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ patient_id: `P${String(i + 1).padStart(3, '0')}`, age: 30 }));

type Format = 'documented' | 'flat' | 'bare';

function paginatedServer(patients: unknown[], formatFor: (page: number) => Format = () => 'documented') {
  return ({ url }: RecordedCall) => {
    const page = Number(url.searchParams.get('page') ?? 1);
    const limit = Number(url.searchParams.get('limit') ?? 5);
    const slice = patients.slice((page - 1) * limit, page * limit);
    const totalPages = Math.ceil(patients.length / limit);
    switch (formatFor(page)) {
      case 'documented':
        return json({
          data: slice,
          pagination: {
            page,
            limit,
            total: patients.length,
            totalPages,
            hasNext: page < totalPages,
            hasPrevious: page > 1,
          },
          metadata: { version: 'v1.0' },
        });
      case 'flat':
        return json({
          patients: slice,
          count: slice.length,
          total_records: patients.length,
          current_page: page,
          per_page: limit,
        });
      case 'bare':
        return json(slice);
    }
  };
}

describe('fetchAllPatients', () => {
  it('walks every page and requests the configured page size', async () => {
    const { client, calls } = createTestClient(paginatedServer(makePatients(47)));
    const result = await fetchAllPatients(client, { pageSize: 20 });

    expect(result.records).toHaveLength(47);
    expect(result.pagesFetched).toBe(3);
    expect(result.complete).toBe(true);
    expect(calls.map((c) => c.url.searchParams.get('page'))).toEqual(['1', '2', '3']);
    expect(calls.every((c) => c.url.searchParams.get('limit') === '20')).toBe(true);
  });

  it('handles the documented and flat formats mixed within one run', async () => {
    const { client } = createTestClient(paginatedServer(makePatients(47), (p) => (p === 2 ? 'flat' : 'documented')));
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(result.records).toHaveLength(47);
    expect(result.reportedTotal).toBe(47);
  });

  it('works when the last page arrives in the flat format with no hasNext', async () => {
    const { client, calls } = createTestClient(
      paginatedServer(makePatients(47), (p) => (p === 3 ? 'flat' : 'documented')),
    );
    await fetchAllPatients(client, { pageSize: 20 });
    expect(calls).toHaveLength(3);
  });

  it('works with no pagination metadata at all (stops on a short page)', async () => {
    const { client, calls } = createTestClient(paginatedServer(makePatients(12), () => 'bare'));
    const result = await fetchAllPatients(client, { pageSize: 5 });
    expect(result.records).toHaveLength(12);
    expect(calls).toHaveLength(3);
  });

  it('does not call a fetch complete when no page ever reported a total', async () => {
    const { client } = createTestClient(paginatedServer(makePatients(12), () => 'bare'));
    const result = await fetchAllPatients(client, { pageSize: 5 });
    expect(result.reportedTotal).toBeUndefined();
    expect(result.complete).toBe(false);
  });

  it('keeps paginating when one page wrongly says hasNext: false but totalPages says more remain', async () => {
    const server = paginatedServer(makePatients(47));
    const { client, calls } = createTestClient((call) => {
      const page = Number(call.url.searchParams.get('page'));
      if (page !== 2) return server(call);
      const data = makePatients(47).slice(20, 40);
      return json({ data, pagination: { page: 2, limit: 20, total: 47, totalPages: 3, hasNext: false } });
    });
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(calls).toHaveLength(3);
    expect(result.records).toHaveLength(47);
    expect(result.complete).toBe(true);
  });

  it('stops on an empty page when the total is an exact multiple of the page size', async () => {
    const { client, calls } = createTestClient(paginatedServer(makePatients(10), () => 'bare'));
    const result = await fetchAllPatients(client, { pageSize: 5 });
    expect(result.records).toHaveLength(10);
    expect(calls).toHaveLength(3);
  });

  it('recovers from transient failures mid-pagination without losing or repeating pages', async () => {
    const server = paginatedServer(makePatients(47));
    let call = 0;
    const { client } = createTestClient((c) => {
      call++;
      if (call === 2) return json({ error: 'Rate limit exceeded', retry_after: 3 }, 429);
      if (call === 3) return json({ error: 'Internal' }, 500);
      if (call === 5) return json({ error: 'Unavailable' }, 503);
      return server(c);
    });
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(result.records).toHaveLength(47);
    expect(new Set(result.records.map((r) => (r as { patient_id: string }).patient_id)).size).toBe(47);
  });

  it('drops duplicate patients returned across pages', async () => {
    const patients = makePatients(6);
    const { client } = createTestClient(({ url }) => {
      const page = Number(url.searchParams.get('page'));
      const data = page === 1 ? patients.slice(0, 3) : page === 2 ? [patients[2], ...patients.slice(3)] : [];
      return json({ data, pagination: { page, hasNext: page < 2, total: 6 } });
    });
    const result = await fetchAllPatients(client, { pageSize: 3 });
    expect(result.records).toHaveLength(6);
    expect(result.duplicatesDropped).toBe(1);
  });

  it('flags the result as incomplete when the received count differs from the reported total', async () => {
    const { client } = createTestClient(() =>
      json({ data: makePatients(3), pagination: { page: 1, total: 5, totalPages: 1, hasNext: false } }),
    );
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(result.complete).toBe(false);
  });

  it('is not fooled when id-less records make up the count for a missing patient', async () => {
    const withoutP030 = makePatients(46).filter((patient) => patient.patient_id !== 'P030');
    const idLess = { patient_id: null, age: 50 };
    const records = [...withoutP030.slice(0, 20), idLess, ...withoutP030.slice(20), idLess];
    const { client } = createTestClient(() =>
      json({ data: records, pagination: { page: 1, total: 47, totalPages: 1, hasNext: false } }),
    );
    const result = await fetchAllPatients(client, { pageSize: 20 });

    expect(result.records).toHaveLength(47);
    expect(result.uniquePatients).toBe(45);
    expect(result.recordsWithoutId).toBe(2);
    expect(result.complete).toBe(false);
    expect(result.incompleteReason).toMatch(/2 record\(s\) had no usable patient_id/);
  });

  it('reports distinct patients and no reason when the fetch is complete', async () => {
    const { client } = createTestClient(paginatedServer(makePatients(47)));
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(result.uniquePatients).toBe(47);
    expect(result.recordsWithoutId).toBe(0);
    expect(result.incompleteReason).toBeUndefined();
  });

  it('is not stopped early by a stale or zero totalPages when pages are still full', async () => {
    const patients = makePatients(47);
    for (const reportedPages of [0, 2]) {
      const { client } = createTestClient(({ url }) => {
        const page = Number(url.searchParams.get('page'));
        return json({
          data: patients.slice((page - 1) * 20, page * 20),
          pagination: { page, total: 47, totalPages: reportedPages },
        });
      });
      const result = await fetchAllPatients(client, { pageSize: 20 });
      expect(result.uniquePatients).toBe(47);
      expect(result.complete).toBe(true);
    }
  });

  it('does not request a page past the end once every reported patient is in (it might be a 404)', async () => {
    const patients = makePatients(40);
    const { client, calls } = createTestClient(({ url }) => {
      const page = Number(url.searchParams.get('page'));
      if (page > 2) return json({ error: 'page out of range' }, 404);
      return json({ patients: patients.slice((page - 1) * 20, page * 20), total_records: 40, per_page: 20 });
    });
    const result = await fetchAllPatients(client, { pageSize: 20 });
    expect(result.complete).toBe(true);
    expect(result.uniquePatients).toBe(40);
    expect(calls).toHaveLength(2);
  });

  it('allows enough pages for a large dataset at the smallest page size', async () => {
    const { client } = createTestClient(paginatedServer(makePatients(150)));
    const result = await fetchAllPatients(client, { pageSize: 1 });
    expect(result.uniquePatients).toBe(150);
    expect(result.complete).toBe(true);
  });

  it('refuses to paginate forever if the server never signals the end', async () => {
    const { client } = createTestClient(() => json({ data: makePatients(5), pagination: { hasNext: true } }));
    await expect(fetchAllPatients(client, { pageSize: 5, maxPages: 4 })).rejects.toThrow(
      /did not terminate within 4 pages/,
    );
  });

  it('validates pageSize against the API maximum', async () => {
    const { client } = createTestClient(() => json([]));
    await expect(fetchAllPatients(client, { pageSize: 21 })).rejects.toThrow(RangeError);
    await expect(fetchAllPatients(client, { pageSize: 0 })).rejects.toThrow(RangeError);
  });
});
