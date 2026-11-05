import { zipSync } from 'fflate';
import type { Zippable } from 'fflate';
import { PICTURE_TYPES } from '@stubbi/shared';
import type { Attachment } from '@stubbi/shared';
import { freeName } from '../tickets/attachments.ts';
import { ApiRequestError, apiRequest } from './client.ts';

// How long the browser keeps the downloaded file in memory after the download started.
// Long enough for any browser to have read it; after that the memory is given back.
const RELEASE_AFTER_MS = 60_000;

/**
 * GET /api/attachments/:id/download, saved under the file's name.
 *
 * A plain link (<a href>) can't be used: the browser would follow it without the
 * Authorization header, and the API would answer 401. So the file is fetched like any
 * other request, then handed to the browser as a download:
 * 1. The answer's bytes become a Blob ("binary large object", a file in memory).
 * 2. URL.createObjectURL gives that Blob a temporary address (blob:http://…).
 * 3. A link with that address and a `download` attribute is clicked, which saves the
 *    file instead of opening it.
 * 4. The temporary address is released again, so the memory is freed.
 */
export async function downloadAttachment(attachment: Attachment): Promise<void> {
  const response = await apiRequest(`/attachments/${attachment.id}/download`);
  saveFile(await response.blob(), attachment.fileName);
}

/** Steps 2 to 4 above: hands bytes in memory to the browser as a download. */
function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS);
}

// Files that are compressed already: compressing them again only costs time, so the ZIP
// stores them as they are. (Office's .docx/.xlsx/.pptx are ZIP files themselves.)
const ALREADY_COMPRESSED = [
  ...PICTURE_TYPES,
  'application/pdf',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

/**
 * Downloads several files as one ZIP file named `zipName`. Each file is fetched like a
 * single download (so the API checks the permission for each), one after the other, then
 * the browser packs them with fflate (docs/architecture.md §3) and saves the ZIP. Two
 * files with the same name get "name (2).png" inside the ZIP, so neither is lost.
 */
export async function downloadAttachmentsAsZip(
  attachments: Attachment[],
  zipName: string,
): Promise<void> {
  // fflate's list of files: name -> [bytes, how to pack them]. Level 0 stores the bytes
  // unchanged; 6 is the usual balance between size and speed.
  const files: Zippable = {};
  const names: string[] = [];
  for (const attachment of attachments) {
    const response = await apiRequest(`/attachments/${attachment.id}/download`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const name = freeName(attachment.fileName, names);
    names.push(name);
    files[name] = [bytes, { level: ALREADY_COMPRESSED.includes(attachment.mimeType) ? 0 : 6 }];
  }
  // zipSync packs everything at once; with at most a few dozen MB it takes a moment.
  const zip = zipSync(files);
  saveFile(new Blob([zip], { type: 'application/zip' }), zipName);
}

/**
 * GET /api/attachments/:id/download as a temporary address (blob:…) for showing a picture
 * in the page. Like a download above, an <img src="/api/…"> can't be used: it would be
 * requested without the access token. Whoever calls this frees the address again with
 * URL.revokeObjectURL once the picture is no longer shown.
 */
export async function attachmentObjectUrl(attachment: Attachment): Promise<string> {
  const response = await apiRequest(`/attachments/${attachment.id}/download`);
  return URL.createObjectURL(await response.blob());
}

/** What to tell the person when a download failed: the API's reason, or a general one. */
export function downloadErrorMessage(problem: unknown, attachment: Attachment): string {
  return problem instanceof ApiRequestError
    ? problem.message
    : `"${attachment.fileName}" could not be downloaded. Please try again.`;
}
