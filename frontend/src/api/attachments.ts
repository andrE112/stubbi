import { zip, zipSync } from 'fflate';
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
export function saveFile(blob: Blob, fileName: string) {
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
 * A file that could not be fetched for a ZIP. Its message names the file, so the person
 * knows which one is the problem.
 */
export class ZipDownloadError extends Error {}

/**
 * Packs the files with fflate (docs/architecture.md §3). Packing several MB takes a
 * moment, so it runs in a "web worker", a helper thread of the browser, while the page
 * stays responsive. Where there are no workers (the test browser jsdom), it runs here.
 */
// (fflate types its result as bytes on any kind of buffer; it is always a plain
// ArrayBuffer, which is what a Blob accepts, hence the `as`.)
function pack(files: Zippable): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(zipSync(files) as Uint8Array<ArrayBuffer>);
  }
  return new Promise((resolve, reject) => {
    zip(files, (error, packed) =>
      error ? reject(error) : resolve(packed as Uint8Array<ArrayBuffer>),
    );
  });
}

/**
 * Downloads several files as one ZIP file named `zipName`. Each file is fetched like a
 * single download (so the API checks the permission for each), all at the same time;
 * then the browser packs them and saves the ZIP. Two files with the same name get
 * "name (2).png" inside the ZIP, so neither is lost. If one file can't be fetched, no ZIP
 * is saved and a ZipDownloadError says which file it was.
 */
export async function downloadAttachmentsAsZip(
  attachments: Attachment[],
  zipName: string,
): Promise<void> {
  // Promise.all waits for all downloads, which run at the same time, and keeps their order.
  const contents = await Promise.all(
    attachments.map(async (attachment) => {
      try {
        const response = await apiRequest(`/attachments/${attachment.id}/download`);
        return new Uint8Array(await response.arrayBuffer());
      } catch (problem) {
        throw new ZipDownloadError(
          problem instanceof ApiRequestError
            ? `"${attachment.fileName}" could not be downloaded: ${problem.message}`
            : downloadErrorMessage(problem, attachment),
        );
      }
    }),
  );

  // fflate's list of files: name -> [bytes, how to pack them]. Level 0 stores the bytes
  // unchanged; 6 is the usual balance between size and speed.
  const files: Zippable = {};
  const names: string[] = [];
  attachments.forEach((attachment, index) => {
    const name = freeName(attachment.fileName, names);
    names.push(name);
    const level = ALREADY_COMPRESSED.includes(attachment.mimeType) ? 0 : 6;
    files[name] = [contents[index]!, { level }];
  });

  saveFile(new Blob([await pack(files)], { type: 'application/zip' }), zipName);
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
