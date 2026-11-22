import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { makeAttachment } from '../test/ticketFixtures.ts';
import { strFromU8, unzipSync } from 'fflate';
import { downloadAttachment, downloadAttachmentsAsZip } from './attachments.ts';
import { clearAccessToken, setAccessToken } from './client.ts';

const blobUrl = 'blob:http://localhost/1234';

// jsdom can't really download, so the browser parts are replaced: creating and releasing
// the temporary address, and the click on the link (which records what it would save).
let createObjectURL: MockInstance<typeof URL.createObjectURL>;
let revokeObjectURL: MockInstance<typeof URL.revokeObjectURL>;
let saved: { href: string; download: string }[];

beforeEach(() => {
  createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue(blobUrl);
  revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  saved = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ href: this.href, download: this.download });
  });
  // Only setTimeout is faked, so the test can move time forward to the release.
  vi.useFakeTimers({ toFake: ['setTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearAccessToken();
});

describe('downloadAttachment', () => {
  it('fetches the file with the access token and saves it under its name', async () => {
    setAccessToken('token-1');
    const fetchMock = vi.fn().mockResolvedValue(new Response('%PDF-1.7 ...'));
    vi.stubGlobal('fetch', fetchMock);

    await downloadAttachment(makeAttachment({ id: 7, fileName: 'report.pdf' }));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/attachments/7/download');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');

    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe('%PDF-1.7 ...');
    expect(saved).toEqual([{ href: blobUrl, download: 'report.pdf' }]);
    // The temporary link is gone again.
    expect(document.querySelector('a')).toBeNull();

    // The memory is released a while later, not while the browser may still be reading.
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith(blobUrl);
  });

  it('refreshes an expired access token once, like every other request', async () => {
    setAccessToken('expired');
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') {
        return Response.json({
          accessToken: 'fresh',
          user: {
            id: 2,
            email: 'rita@example.com',
            fullName: 'Rita Requester',
            role: 'REQUESTER',
            mustChangePassword: false,
            twoFactorEnabled: false,
            mustSetUpTwoFactor: false,
          },
        });
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer fresh'
        ? new Response('bytes')
        : Response.json(
            { error: { code: 'UNAUTHENTICATED', message: 'Access token expired.' } },
            { status: 401 },
          );
    });
    vi.stubGlobal('fetch', fetchMock);

    await downloadAttachment(makeAttachment({ fileName: 'photo.png' }));

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/attachments/5/download',
      '/api/auth/refresh',
      '/api/attachments/5/download',
    ]);
    expect(saved).toEqual([{ href: blobUrl, download: 'photo.png' }]);
  });

  it('throws the API error and saves nothing when the file is not there', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { code: 'NOT_FOUND', message: 'Attachment not found.' } },
            { status: 404 },
          ),
        ),
    );

    await expect(downloadAttachment(makeAttachment())).rejects.toMatchObject({
      status: 404,
      message: 'Attachment not found.',
    });
    expect(saved).toEqual([]);
  });
});

describe('downloadAttachmentsAsZip', () => {
  it('fetches every file and saves them together as one ZIP', async () => {
    setAccessToken('token-1');
    const contents: Record<string, string> = {
      '/api/attachments/1/download': 'first photo',
      '/api/attachments/2/download': 'the log',
      '/api/attachments/3/download': 'second photo',
    };
    const fetchMock = vi.fn(async (url: string) => new Response(contents[url]));
    vi.stubGlobal('fetch', fetchMock);

    await downloadAttachmentsAsZip(
      [
        makeAttachment({ id: 1, fileName: 'photo.png' }),
        makeAttachment({ id: 2, fileName: 'printer.log', mimeType: 'text/plain' }),
        // The same name twice (two uploads to the ticket): both end up in the ZIP.
        makeAttachment({ id: 3, fileName: 'photo.png' }),
      ],
      'ticket-24-files.zip',
    );

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Object.keys(contents));
    expect(saved).toEqual([{ href: blobUrl, download: 'ticket-24-files.zip' }]);

    // Unpack what would have been saved and look inside.
    const zip = createObjectURL.mock.calls[0][0] as Blob;
    expect(zip.type).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['photo.png', 'printer.log', 'photo (2).png']);
    expect(strFromU8(files['photo (2).png']!)).toBe('second photo');
    expect(strFromU8(files['printer.log']!)).toBe('the log');
  });

  it('says which file is missing, and saves nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('/2/')
          ? Response.json(
              { error: { code: 'NOT_FOUND', message: 'Attachment not found.' } },
              { status: 404 },
            )
          : new Response('bytes'),
      ),
    );

    await expect(
      downloadAttachmentsAsZip(
        [makeAttachment({ id: 1, fileName: 'log.txt' }), makeAttachment({ id: 2 })],
        'ticket-24-files.zip',
      ),
    ).rejects.toThrow('"photo.png" could not be downloaded: Attachment not found.');
    expect(saved).toEqual([]);
  });
});
