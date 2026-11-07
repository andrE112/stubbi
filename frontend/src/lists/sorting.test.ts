import { describe, expect, it } from 'vitest';
import { defineSort } from '@stubbi/shared';
import { readSort, sortForApi, sortRows, writeSort } from './sorting.ts';

// A small list for the tests: sortable by name or size, by name A to Z unless asked.
const THINGS = defineSort(['name', 'size'], { sort: 'name', order: 'asc' });

describe('sorting a list by a column', () => {
  it('reads the sort from the address, and falls back to the default for anything unknown', () => {
    expect(readSort(new URLSearchParams('sort=size&order=desc'), THINGS)).toEqual({
      key: 'size',
      order: 'desc',
    });
    expect(readSort(new URLSearchParams(''), THINGS)).toEqual({ key: 'name', order: 'asc' });
    expect(readSort(new URLSearchParams('sort=password&order=up'), THINGS)).toEqual({
      key: 'name',
      order: 'asc',
    });
  });

  it('writes the sort into the address, leaving out the default', () => {
    const params = new URLSearchParams('q=ada&sort=size&order=desc');
    writeSort(params, { key: 'size', order: 'asc' }, THINGS);
    expect(params.toString()).toBe('q=ada&sort=size');
    writeSort(params, { key: 'name', order: 'asc' }, THINGS);
    expect(params.toString()).toBe('q=ada');
  });

  it('sends only what differs from the API default', () => {
    expect(sortForApi({ key: 'name', order: 'asc' }, THINGS)).toEqual({
      sort: undefined,
      order: undefined,
    });
    expect(sortForApi({ key: 'size', order: 'desc' }, THINGS)).toEqual({
      sort: 'size',
      order: 'desc',
    });
  });

  it('sorts loaded rows by text like a dictionary, or by number', () => {
    const rows = [
      { name: 'Bravo', size: 10 },
      { name: 'alpha', size: 2 },
      { name: 'Item 10', size: 1 },
      { name: 'Item 2', size: 5 },
    ];
    const values = {
      name: (row: (typeof rows)[number]) => row.name,
      size: (row: (typeof rows)[number]) => row.size,
    };

    expect(sortRows(rows, { key: 'name', order: 'asc' }, values).map((row) => row.name)).toEqual([
      'alpha',
      'Bravo',
      'Item 2',
      'Item 10',
    ]);
    expect(sortRows(rows, { key: 'size', order: 'desc' }, values).map((row) => row.size)).toEqual([
      10, 5, 2, 1,
    ]);
    // The loader's own list stays as it was.
    expect(rows[0]!.name).toBe('Bravo');
  });
});
