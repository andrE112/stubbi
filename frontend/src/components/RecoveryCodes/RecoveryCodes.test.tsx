import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { RecoveryCodes } from './RecoveryCodes.tsx';

const codes = ['AAAAA-BBBBB', 'CCCCC-DDDDD', 'EEEEE-FFFFF'];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('RecoveryCodes', () => {
  it('lists every code in a named list', () => {
    render(<RecoveryCodes codes={codes} />);

    const list = screen.getByRole('list', { name: 'Recovery codes' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(codes);
  });

  it('saves the codes as a text file, one per line', async () => {
    // jsdom can't download: the temporary address and the click are replaced, and the
    // click records what the browser would save.
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:http://localhost/1');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    render(<RecoveryCodes codes={codes} />);

    fireEvent.click(screen.getByRole('button', { name: 'Save as a text file' }));

    expect(saved).toEqual(['stubbi-recovery-codes.txt']);
    const text = await (createObjectURL.mock.calls[0]![0] as Blob).text();
    expect(text.split('\r\n')).toEqual([
      'Stubbi recovery codes',
      'Each code logs you in once, in place of the code from your app.',
      '',
      ...codes,
      '',
    ]);
  });
});
