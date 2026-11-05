import {
  ALLOWED_ATTACHMENT_TYPES,
  PICTURE_TYPES,
  allowedExtension,
  cleanFileName,
} from '@stubbi/shared';
import type { Attachment } from '@stubbi/shared';

// Pictures placed in a text (F-13). A picture is written into the Markdown as an image with
// its own kind of address, made from the attached file's name:
//
//   ![screenshot.png](attachment:screenshot.png)
//
// The text can refer to a file before it is uploaded, because a comment and its files are
// sent together and the file has no id yet. The page finds the picture again among the
// files of the same comment (or, for the description, of the ticket) by its name.

/** The start of a picture's address in the text. */
const PREFIX = 'attachment:';

/**
 * Whether a file chosen in the browser is a picture the page can show. Decided by the
 * extension, like the server does (the browser's own idea of the type can be missing).
 */
export function isPictureFile(file: File): boolean {
  const extension = allowedExtension(file.name);
  return extension !== null && PICTURE_TYPES.includes(ALLOWED_ATTACHMENT_TYPES[extension]);
}

/** Whether an uploaded file is a picture the page can show. */
export function isPictureAttachment(attachment: Attachment): boolean {
  return PICTURE_TYPES.includes(attachment.mimeType);
}

/**
 * The Markdown for one picture. A bracket or backslash in the name gets a backslash in
 * front (as in mentions.ts); in the address, spaces, brackets and other special signs are
 * written as %20 and the like (encodeURIComponent, plus the round brackets it leaves).
 */
export function pictureToken(fileName: string): string {
  const name = cleanFileName(fileName);
  const alt = name.replace(/[[\]\\]/g, '\\$&');
  const address = encodeURIComponent(name).replace(
    /[()]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `![${alt}](${PREFIX}${address})`;
}

/** The file name in a picture's address, or null if the address is something else. */
export function pictureName(address: string): string | null {
  if (!address.startsWith(PREFIX)) return null;
  try {
    return cleanFileName(decodeURIComponent(address.slice(PREFIX.length)));
  } catch {
    // A broken "%" sequence someone typed by hand: not a picture.
    return null;
  }
}

/** Whether an address is a picture's (react-markdown lets only these through, Markdown.tsx). */
export function isPictureAddress(address: string): boolean {
  return pictureName(address) !== null;
}

/** The names of all pictures placed in a text, to show the others below it. */
export function placedPictureNames(text: string): Set<string> {
  const names = new Set<string>();
  // Every "(attachment:...)" in the text. A loose match is enough here: a name that is
  // found by mistake only means a picture isn't repeated below the text.
  for (const match of text.matchAll(/\(attachment:([^)\s]+)\)/g)) {
    const name = pictureName(`${PREFIX}${match[1]}`);
    if (name) names.add(name);
  }
  return names;
}
