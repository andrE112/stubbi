import type { Attachment } from '@stubbi/shared';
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
  const blob = await response.blob();

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = attachment.fileName;
  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS);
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
