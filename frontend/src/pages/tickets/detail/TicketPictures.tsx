import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { Attachment } from '@stubbi/shared';
import {
  attachmentObjectUrl,
  downloadAttachment,
  downloadErrorMessage,
} from '../../../api/attachments.ts';
import { Markdown } from '../../../components/Markdown/Markdown.tsx';
import { PictureViewer } from '../../../components/PictureViewer/PictureViewer.tsx';
import { formatFileSize } from '../../../tickets/format.ts';
import { isPictureAttachment, placedPictureNames } from '../../../tickets/pictures.ts';
import styles from './TicketPictures.module.scss';

// The pictures attached to a ticket, shown inside its texts (F-13).
//
// A picture is loaded with the access token (api/attachments.ts) and kept as a temporary
// blob: address while the ticket page is open, so a picture shown in a comment and again
// in the viewer is only loaded once. The page's pictures and the open viewer live in a
// "context": every picture further down the page reaches them without passing them
// through each component in between.

type Pictures = {
  /** The picture's address, loading it the first time. */
  addressOf: (attachment: Attachment) => Promise<string>;
  /** Opens the viewer on this picture. */
  open: (attachment: Attachment) => void;
};

const PicturesContext = createContext<Pictures | null>(null);

type TicketPicturesProps = {
  /** Every picture on the ticket, in the order the viewer's arrows go through them. */
  pictures: Attachment[];
  children: ReactNode;
};

/** Wraps the ticket page: loads its pictures, and shows the viewer when one is opened. */
export function TicketPictures({ pictures, children }: TicketPicturesProps) {
  // The loaded addresses by attachment id. A ref, not state: changing it needs no new render.
  const addresses = useRef(new Map<number, Promise<string>>());
  const [openId, setOpenId] = useState<number | null>(null);

  // Leaving the page frees the memory of every loaded picture.
  useEffect(() => {
    const loaded = addresses.current;
    return () => {
      for (const address of loaded.values()) {
        address.then(URL.revokeObjectURL, () => {});
      }
      loaded.clear();
    };
  }, []);

  // useMemo keeps the same object between renders, so the pictures that use it don't
  // load again each time the page renders.
  const value = useMemo<Pictures>(
    () => ({
      addressOf(attachment) {
        const loaded = addresses.current;
        let address = loaded.get(attachment.id);
        if (!address) {
          address = attachmentObjectUrl(attachment);
          loaded.set(attachment.id, address);
          // A failed load is forgotten, so showing the picture again tries again.
          address.catch(() => loaded.delete(attachment.id));
        }
        return address;
      },
      open: (attachment) => setOpenId(attachment.id),
    }),
    [],
  );

  const index = pictures.findIndex((picture) => picture.id === openId);

  return (
    // React 19: a context object is its own provider component.
    <PicturesContext value={value}>
      {children}
      {index >= 0 && (
        <OpenPicture
          pictures={pictures}
          index={index}
          onSelect={(picture) => setOpenId(picture.id)}
          onClose={() => setOpenId(null)}
        />
      )}
    </PicturesContext>
  );
}

/**
 * A picture's address once it has loaded, or whether loading failed. Nothing is loaded
 * while `wanted` is false.
 */
function usePictureAddress(attachment: Attachment, wanted = true) {
  const pictures = useContext(PicturesContext);
  const [result, setResult] = useState<{ id: number; address: string | null; failed: boolean }>({
    id: attachment.id,
    address: null,
    failed: false,
  });

  useEffect(() => {
    if (!pictures || !wanted) return;
    // Set to false when the effect is cleaned up: an answer for an earlier picture that
    // arrives late is then ignored.
    let current = true;
    pictures.addressOf(attachment).then(
      (address) => current && setResult({ id: attachment.id, address, failed: false }),
      () => current && setResult({ id: attachment.id, address: null, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [pictures, attachment, wanted]);

  // Right after switching to another picture the result is still the old one's.
  return result.id === attachment.id ? result : { address: null, failed: false };
}

/** The viewer, showing the picture at `index` and moving through all of them. */
function OpenPicture({
  pictures,
  index,
  onSelect,
  onClose,
}: {
  pictures: Attachment[];
  index: number;
  onSelect: (picture: Attachment) => void;
  onClose: () => void;
}) {
  const picture = pictures[index]!;
  const { address, failed } = usePictureAddress(picture);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  // `%` wraps around: after the last picture comes the first again, and the other way.
  const step = (by: number) => {
    setDownloadError(null);
    onSelect(pictures[(index + by + pictures.length) % pictures.length]!);
  };

  async function download() {
    setDownloadError(null);
    try {
      await downloadAttachment(picture);
    } catch (problem) {
      setDownloadError(downloadErrorMessage(problem, picture));
    }
  }

  return (
    <PictureViewer
      name={picture.fileName}
      details={`${formatFileSize(picture.sizeBytes)}, added by ${picture.uploadedBy.fullName}`}
      src={address}
      failed={failed}
      message={downloadError}
      position={index + 1}
      count={pictures.length}
      onPrevious={() => step(-1)}
      onNext={() => step(1)}
      onClose={onClose}
      onDownload={() => void download()}
    />
  );
}

// Browsers that can tell when an element scrolls into view (all current ones; the test
// browser jsdom can't, so there pictures load right away).
const canWatchVisibility = typeof IntersectionObserver !== 'undefined';

/**
 * One picture in a text: a small version that opens the viewer when clicked. It is only
 * loaded when it comes near the visible part of the page, so a long ticket doesn't load
 * every picture at once.
 */
function PicturePreview({ attachment }: { attachment: Attachment }) {
  const pictures = useContext(PicturesContext);
  const [nearView, setNearView] = useState(!canWatchVisibility);
  const { address, failed } = usePictureAddress(attachment, nearView);

  // A callback ref (see LocalPicture in MarkdownEditor.tsx): watches the button while it
  // is on the page. "Near" means within 300 pixels of the visible part.
  const watch = useCallback((button: HTMLButtonElement | null) => {
    if (!button || !canWatchVisibility) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  return (
    <button
      ref={watch}
      type="button"
      className={styles.preview}
      aria-label={`Open ${attachment.fileName}`}
      title={attachment.fileName}
      onClick={() => pictures?.open(attachment)}
    >
      {address ? (
        <img src={address} alt={attachment.fileName} className={styles.image} />
      ) : (
        <span className={styles.placeholder}>
          {failed
            ? `${attachment.fileName} could not be loaded`
            : `Loading ${attachment.fileName}…`}
        </span>
      )}
    </button>
  );
}

type TicketTextProps = {
  /** The Markdown text: a description or a comment. */
  text: string;
  /** The files that came with it. Its pictures can be placed in the text by name. */
  attachments: Attachment[];
  className?: string;
};

/**
 * A description or comment with its pictures: those placed in the text show where they
 * were placed, the others (older texts, or a picture whose line was deleted) below it.
 * All files, pictures too, stay in the file list as well, to download them.
 */
export function TicketText({ text, attachments, className }: TicketTextProps) {
  const pictures = attachments.filter(isPictureAttachment);
  const placed = placedPictureNames(text);
  const notPlaced = pictures.filter((picture) => !placed.has(picture.fileName));

  return (
    <>
      <Markdown
        text={text}
        className={className}
        renderPicture={(fileName) => {
          const picture = pictures.find((candidate) => candidate.fileName === fileName);
          return picture ? <PicturePreview attachment={picture} /> : null;
        }}
      />
      {notPlaced.length > 0 && (
        <ul className={styles.gallery} aria-label="Pictures">
          {notPlaced.map((picture) => (
            <li key={picture.id}>
              <PicturePreview attachment={picture} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
