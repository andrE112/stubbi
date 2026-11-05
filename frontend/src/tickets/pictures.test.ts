import { describe, expect, it } from 'vitest';
import { makeAttachment, makeFile } from '../test/ticketFixtures.ts';
import {
  isPictureAddress,
  isPictureAttachment,
  isPictureFile,
  pictureName,
  pictureToken,
  placedPictureNames,
} from './pictures.ts';

describe('pictures in a text', () => {
  it('writes a picture as Markdown with its name in the address', () => {
    expect(pictureToken('screenshot.png')).toBe('![screenshot.png](attachment:screenshot.png)');
    // Spaces and round brackets would end the address early, so they are encoded.
    expect(pictureToken('my photo (2).png')).toBe(
      '![my photo (2).png](attachment:my%20photo%20%282%29.png)',
    );
    // Square brackets would end the description early, so they get a backslash.
    expect(pictureToken('[draft].png')).toBe('![\\[draft\\].png](attachment:%5Bdraft%5D.png)');
    // The name the server will store: no folders.
    expect(pictureToken('C:\\temp\\a.png')).toBe('![a.png](attachment:a.png)');
  });

  it('reads the name back from the address', () => {
    expect(pictureName('attachment:my%20photo%20%282%29.png')).toBe('my photo (2).png');
    expect(pictureName('https://example.com/a.png')).toBeNull();
    // A broken "%" someone typed by hand is no picture.
    expect(pictureName('attachment:%E0%A4%A.png')).toBeNull();
    expect(isPictureAddress('attachment:a.png')).toBe(true);
    expect(isPictureAddress('mention:3')).toBe(false);
  });

  it('finds the names of all pictures placed in a text', () => {
    const text = [
      'Before:',
      pictureToken('before.png'),
      `After: ${pictureToken('after shot.png')}`,
      '[a link](https://example.com)',
    ].join('\n');
    expect(placedPictureNames(text)).toEqual(new Set(['before.png', 'after shot.png']));
    expect(placedPictureNames('No pictures here.').size).toBe(0);
  });

  it('knows which files are pictures', () => {
    expect(isPictureFile(makeFile('a.PNG'))).toBe(true);
    expect(isPictureFile(makeFile('a.webp'))).toBe(true);
    expect(isPictureFile(makeFile('a.pdf'))).toBe(false);
    expect(isPictureFile(makeFile('a.svg'))).toBe(false);
    expect(isPictureAttachment(makeAttachment({ mimeType: 'image/jpeg' }))).toBe(true);
    expect(isPictureAttachment(makeAttachment({ mimeType: 'application/pdf' }))).toBe(false);
  });
});
