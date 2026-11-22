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
    // The first part of each line is the name and size; a "Remove" button follows.
    expect(Array.from(list.children).map((item) => item.firstElementChild?.textContent)).toEqual([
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
    // Announced by screen readers as soon as it appears.
    expect(screen.getByRole('alert')).toBe(message);
  });

  it('says when there are too many files', () => {
    render(<Picker />);
    choose(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => makeFile(`${name}.png`)));

    expect(screen.getByText('Choose at most 5 files at once.')).toBeTruthy();
  });

  it('adds to the list on every choice, without doubles, and removes single files', () => {
    render(<Picker />);
    const photo = makeFile('photo.png');
    choose([photo]);
    choose([photo, makeFile('report.pdf')]);

    const names = () =>
      Array.from(screen.getByRole('list', { name: 'Chosen files' }).children).map(
        (item) => item.firstElementChild?.textContent,
      );
    expect(names()).toEqual(['photo.png (1000 B)', 'report.pdf (1000 B)']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo.png' }));
    expect(names()).toEqual(['report.pdf (1000 B)']);
  });

  it('gives a different file with a name already in the list a free name', () => {
    render(<Picker />);
    choose([makeFile('photo.png'), makeFile('photo.png', 5)]);
    choose([makeFile('photo.png', 7)]);

    const names = Array.from(screen.getByRole('list', { name: 'Chosen files' }).children).map(
      (item) => item.firstElementChild?.firstChild?.textContent,
    );
    expect(names).toEqual(['photo.png', 'photo (2).png', 'photo (3).png']);
  });

  it('still recognises a renamed file when it is chosen again', () => {
    render(<Picker />);
    const first = new File(['first'], 'photo.png', { lastModified: 1 });
    const second = new File(['second'], 'photo.png', { lastModified: 2 });
    choose([first, second]);
    choose([second]);
    expect(screen.getByRole('list', { name: 'Chosen files' }).children).toHaveLength(2);
  });

  it('takes several files dropped onto it at once', () => {
    render(<Picker />);
    const files = [makeFile('a.png'), makeFile('b.pdf'), makeFile('c.txt')];
    const field = screen.getByLabelText('Files').parentElement!;

    fireEvent.dragOver(field, { dataTransfer: { types: ['Files'], files } });
    fireEvent.drop(field, { dataTransfer: { types: ['Files'], files } });

    expect(screen.getByRole('list', { name: 'Chosen files' }).children).toHaveLength(3);
  });

  it('shows a message from the API', () => {
    render(<Picker error="A file is larger than 10 MB." />);
    expect(screen.getByText('A file is larger than 10 MB.')).toBeTruthy();
  });
});
