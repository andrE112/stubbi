import { describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES } from '@stubbi/shared';
import { makeFile } from '../test/ticketFixtures.ts';
import { checkAttachments } from './attachments.ts';
import { formatFileSize } from './format.ts';

describe('checkAttachments', () => {
  it('accepts no files, and up to five allowed files within the size limit', () => {
    expect(checkAttachments([])).toBeNull();
    expect(
      checkAttachments([
        makeFile('photo.PNG'),
        makeFile('report.pdf'),
        makeFile('log.txt'),
        makeFile('sheet.xlsx'),
        makeFile('exact-limit.zip', MAX_ATTACHMENT_BYTES),
      ]),
    ).toBeNull();
  });

  it('refuses more than five files', () => {
    const files = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => makeFile(`${name}.txt`));
    expect(checkAttachments(files)).toBe('Choose at most 5 files at once.');
  });

  it('refuses a file over 10 MB and a type that is not allowed, naming each file', () => {
    expect(
      checkAttachments([makeFile('big.pdf', MAX_ATTACHMENT_BYTES + 1), makeFile('setup.exe')]),
    ).toBe('"big.pdf" is larger than 10 MB. "setup.exe" is not a file type that can be uploaded.');
    expect(checkAttachments([makeFile('no-extension')])).toBe(
      '"no-extension" is not a file type that can be uploaded.',
    );
  });

  it('refuses a file name over 200 characters', () => {
    const name = `${'a'.repeat(200)}.txt`;
    expect(checkAttachments([makeFile(name)])).toBe(
      `The name of "${'a'.repeat(40)}…" is longer than 200 characters.`,
    );
  });
});

describe('formatFileSize', () => {
  it('writes bytes, kilobytes and megabytes', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2 KB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatFileSize(10 * 1024 * 1024)).toBe('10 MB');
  });
});
