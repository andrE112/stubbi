import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES } from '@stubbi/shared';
import { makeFile } from '../../test/ticketFixtures.ts';
import { FileInput } from './FileInput.tsx';

afterEach(cleanup);

// FileInput is controlled, so the test needs a parent that keeps the chosen files.
function Picker({ error }: { error?: string }) {
  const [files, setFiles] = useState<File[]>([]);
  return <FileInput id="files" label="Files" files={files} onChange={setFiles} error={error} />;
}

// What the browser does when somebody picks files in the dialog.
function choose(files: File[]) {
  fireEvent.change(screen.getByLabelText('Files'), { target: { files } });
}

describe('FileInput', () => {
  it('is a labelled picker for several files of the allowed types', () => {
    render(<Picker />);
    const input = screen.getByLabelText('Files') as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe(ATTACHMENT_ACCEPT);
    expect(screen.getByText(/Up to 5 files of at most 10 MB each/)).toBeTruthy();
  });

  it('lists the chosen files with their sizes', () => {
    render(<Picker />);
    choose([makeFile('photo.png', 2048), makeFile('report.pdf', 3 * 1024 * 1024)]);

    const list = screen.getByRole('list', { name: 'Chosen files' });
    expect(Array.from(list.children).map((item) => item.textContent)).toEqual([
      'photo.png (2 KB)',
      'report.pdf (3 MB)',
    ]);
    expect(screen.getByLabelText('Files').getAttribute('aria-invalid')).toBeNull();
  });

  it('says right away when a file is too big or of a type that is not allowed', () => {
    render(<Picker />);
    choose([makeFile('big.pdf', MAX_ATTACHMENT_BYTES + 1), makeFile('tool.exe')]);

    const message = screen.getByText(
      '"big.pdf" is larger than 10 MB. "tool.exe" is not a file type that can be uploaded.',
    );
    const input = screen.getByLabelText('Files');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(message.id);
  });

  it('says when there are too many files', () => {
    render(<Picker />);
    choose(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => makeFile(`${name}.png`)));

    expect(screen.getByText('Choose at most 5 files at once.')).toBeTruthy();
  });

  it('shows a message from the API', () => {
    render(<Picker error="A file is larger than 10 MB." />);
    expect(screen.getByText('A file is larger than 10 MB.')).toBeTruthy();
  });
});
