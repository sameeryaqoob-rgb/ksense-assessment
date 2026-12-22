import { describe, expect, it } from 'vitest';
import { hasMorePages } from '../../src/api/patientsApi.js';
import { parsePatientsPage } from '../../src/api/patientsPage.js';
import { MalformedResponseError } from '../../src/http/errors.js';

describe('parsePatientsPage', () => {
  it('parses the documented format (data + pagination)', () => {
    const page = parsePatientsPage({
      data: [{ patient_id: 'DEMO001' }],
      pagination: { page: 1, limit: 20, total: 47, totalPages: 3, hasNext: true, hasPrevious: false },
      metadata: {},
    });
    expect(page).toMatchObject({ page: 1, totalPages: 3, totalRecords: 47, hasNext: true });
    expect(page.records).toHaveLength(1);
  });

  it('parses the alternate flat format observed live (patients + total_records)', () => {
    const page = parsePatientsPage({
      patients: [{ patient_id: 'DEMO042' }],
      count: 7,
      total_records: 47,
      current_page: 3,
      per_page: 20,
    });
    expect(page).toMatchObject({ page: 3, totalPages: 3, totalRecords: 47 });
    expect(page.hasNext).toBeUndefined();
  });

  it('accepts a bare array', () => {
    expect(parsePatientsPage([{ patient_id: 'X' }]).records).toHaveLength(1);
  });

  it.each([
    ['null', null],
    ['string', 'oops'],
    ['object without a patient array', { error: 'something' }],
    ['data that is not an array', { data: { patient_id: 'X' } }],
  ])('rejects %s as malformed', (_label, body) => {
    expect(() => parsePatientsPage(body)).toThrow(MalformedResponseError);
  });

  it('derives totalPages from total and limit in the documented format too', () => {
    const page = parsePatientsPage({ data: [{}], pagination: { page: 1, limit: 20, total: 47, hasNext: false } });
    expect(page.totalPages).toBe(3);
    // So a wrong hasNext: false on page 1 cannot end pagination early.
    expect(hasMorePages(page, 1, 20)).toBe(true);
  });

  it('uses a valid alternative key when the first key holds junk', () => {
    const nested = parsePatientsPage({
      data: [{}],
      pagination: { total: 'N/A', total_records: 47, totalPages: null, total_pages: 3, hasNext: 'yes', has_next: true },
    });
    expect(nested).toMatchObject({ totalRecords: 47, totalPages: 3, hasNext: true });

    const flat = parsePatientsPage({ patients: [{}], total_records: 'unknown', total: 47, per_page: 'x', limit: 20 });
    expect(flat).toMatchObject({ totalRecords: 47, totalPages: 3 });
  });

  it('ignores pagination values of the wrong type instead of trusting them', () => {
    const page = parsePatientsPage({ data: [], pagination: { totalPages: 'three', hasNext: 'yes' } });
    expect(page.totalPages).toBeUndefined();
    expect(page.hasNext).toBeUndefined();
  });
});

describe('hasMorePages', () => {
  const page = (n: number, extra: object = {}) => ({ records: Array.from({ length: n }, () => ({})), ...extra });

  it('stops on an empty page even if metadata claims more', () => {
    expect(hasMorePages(page(0, { hasNext: true }), 1, 20)).toBe(false);
  });
  it('uses hasNext when totalPages does not say more pages remain', () => {
    expect(hasMorePages(page(20, { hasNext: false }), 1, 20)).toBe(false);
    expect(hasMorePages(page(20, { hasNext: false, totalPages: 3 }), 3, 20)).toBe(false);
    expect(hasMorePages(page(5, { hasNext: true }), 1, 20)).toBe(true);
  });
  it('keeps going when totalPages says more pages remain, even if hasNext says no', () => {
    expect(hasMorePages(page(20, { hasNext: false, totalPages: 9 }), 1, 20)).toBe(true);
  });
  it('keeps going past totalPages while hasNext says yes (an empty page then stops it)', () => {
    expect(hasMorePages(page(20, { hasNext: true, totalPages: 2 }), 2, 20)).toBe(true);
  });
  it('falls back to totalPages', () => {
    expect(hasMorePages(page(20, { totalPages: 3 }), 2, 20)).toBe(true);
    expect(hasMorePages(page(7, { totalPages: 3 }), 3, 20)).toBe(false);
  });
  it('asks once more after a full page when totalPages is wrong or stale and there is no hasNext', () => {
    expect(hasMorePages(page(20, { totalPages: 0 }), 1, 20)).toBe(true);
    expect(hasMorePages(page(20, { totalPages: 2 }), 2, 20)).toBe(true);
    expect(hasMorePages(page(7, { totalPages: 2 }), 2, 20)).toBe(false);
  });
  it('falls back to "page was full" with no metadata', () => {
    expect(hasMorePages(page(20), 1, 20)).toBe(true);
    expect(hasMorePages(page(19), 1, 20)).toBe(false);
  });
});
