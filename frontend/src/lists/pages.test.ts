import { describe, expect, it, vi } from 'vitest';
import type { Page } from '@stubbi/shared';
import { loadPages, readPageCount } from './pages.ts';

// A fake API list of `total` numbers, answering one page at a time like the real one.
function fakeApi(total: number) {
  return vi.fn(async (page: number, pageSize: number): Promise<Page<number>> => {
    const start = (page - 1) * pageSize;
    const items = Array.from({ length: total }, (_, index) => index + 1).slice(
      start,
      start + pageSize,
    );
    return { items, page, pageSize, total };
  });
}

describe('readPageCount', () => {
  it('reads how many pages the address asks for', () => {
    expect(readPageCount(new URLSearchParams('pages=3'))).toBe(3);
  });

  it('means one page when it is missing or makes no sense', () => {
    for (const value of ['', 'pages=0', 'pages=-2', 'pages=abc', 'pages=1.5']) {
      expect(readPageCount(new URLSearchParams(value))).toBe(1);
    }
  });

  it('never asks for more than 50 pages', () => {
    expect(readPageCount(new URLSearchParams('pages=9999'))).toBe(50);
  });
});

describe('loadPages', () => {
  it('loads several pages with one request while they fit into one', async () => {
    const api = fakeApi(45);
    const list = await loadPages(2, 20, api);

    expect(api.mock.calls).toEqual([[1, 40]]);
    expect(list.items).toHaveLength(40);
    expect(list).toMatchObject({ page: 1, pageSize: 40, total: 45 });
  });

  it('splits into requests of at most 100 items, sent together, and keeps the order', async () => {
    const api = fakeApi(500);
    const list = await loadPages(6, 20, api);

    expect(api.mock.calls).toEqual([
      [1, 100],
      [2, 100],
    ]);
    // 6 pages of 20: the first 120, in order.
    expect(list.items).toEqual(Array.from({ length: 120 }, (_, index) => index + 1));
  });

  it('keeps everything else of the first answer (e.g. the unread count)', async () => {
    const api = vi.fn(async () => ({ items: [1], page: 1, pageSize: 20, total: 1, unread: 7 }));
    const list = await loadPages(1, 20, api);
    expect(list.unread).toBe(7);
  });
});
