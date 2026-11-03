import { describe, expect, it } from 'vitest';
import { ATTACHMENT_ACCEPT, allowedExtension, createCommentRequestSchema } from './index.ts';

describe('allowed file types', () => {
  it('reads the extension case-insensitively', () => {
    expect(allowedExtension('Screenshot.PNG')).toBe('png');
    expect(allowedExtension('report.final.docx')).toBe('docx');
  });

  it('refuses names without an allowed extension', () => {
    expect(allowedExtension('virus.exe')).toBeNull();
    expect(allowedExtension('page.html')).toBeNull();
    expect(allowedExtension('script.svg')).toBeNull();
    expect(allowedExtension('.png')).toBeNull();
    expect(allowedExtension('README')).toBeNull();
    // Not fooled by names of object properties.
    expect(allowedExtension('x.constructor')).toBeNull();
  });

  it('lists the extensions for the file picker', () => {
    expect(ATTACHMENT_ACCEPT.split(',')).toContain('.pdf');
  });
});

describe('a new comment', () => {
  it('reads the form fields, which are always text', () => {
    expect(createCommentRequestSchema.parse({ body: ' Thanks! ' })).toEqual({
      body: 'Thanks!',
      isInternal: false,
    });
    expect(createCommentRequestSchema.parse({ body: 'Note', isInternal: 'true' }).isInternal).toBe(
      true,
    );
    expect(createCommentRequestSchema.safeParse({ body: '   ' }).error?.issues[0]?.message).toBe(
      'Write a comment.',
    );
    expect(
      createCommentRequestSchema.safeParse({ body: 'a' + String.fromCharCode(0) }).success,
    ).toBe(false);
    expect(createCommentRequestSchema.safeParse({ body: 'x', isInternal: 'yes' }).success).toBe(
      false,
    );
  });
});
