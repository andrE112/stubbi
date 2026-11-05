import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode, SyntheticEvent } from 'react';
import styles from './PictureViewer.module.scss';

/** Each step of the zoom buttons and the + / − keys makes the picture this much bigger or smaller. */
const ZOOM_STEP = 1.25;
/** From a quarter of the fitted size up to eight times it. */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

function clampZoom(zoom: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  // Rounding errors (1.25 × 0.8 = 1.0000000000000002) would otherwise never get back to "fits".
  return Math.abs(clamped - 1) < 0.01 ? 1 : clamped;
}

type PictureViewerProps = {
  /** The file name: the viewer's heading, and the picture's text for screen readers. */
  name: string;
  /** A line under the name, e.g. size and who added it. */
  details?: string;
  /** The picture's address, or null while it is still loading. */
  src: string | null;
  /** The picture could not be loaded. */
  failed?: boolean;
  /** A message to show, e.g. when the download failed. */
  message?: string | null;
  /** Which picture this is (counted from 1) of how many, for "3 / 7". */
  position: number;
  count: number;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  onDownload: () => void;
};

// Small drawings for the buttons, 20×20, in the text colour.
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/**
 * Shows one picture large, over the page: the page stays visible around it, dimmed.
 * The picture can be zoomed (buttons, + and − keys, the mouse wheel, or pinching on a
 * touchpad or touch screen), and the arrows at the sides (or the arrow keys) go to the
 * previous and next picture. Escape or the × button closes it.
 *
 * Like components/Dialog it is a <dialog> opened with showModal(): the browser dims the
 * page behind it, keeps the keyboard focus inside, and reports Escape. The page shows
 * the viewer only while it is open, so it opens as soon as it appears.
 *
 * Zooming: at 1 the picture fits the screen (CSS limits it to the space available).
 * Zoomed in or out, it gets an exact size, `zoom` times its fitted size, and the area
 * around it scrolls when it is bigger than the screen.
 */
export function PictureViewer({
  name,
  details,
  src,
  failed = false,
  message,
  position,
  count,
  onPrevious,
  onNext,
  onClose,
  onDownload,
}: PictureViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  // The zoom, and the picture's size at zoom 1 (in pixels) to multiply.
  const [view, setView] = useState({ zoom: 1, fitWidth: 0, fitHeight: 0 });
  const several = count > 1;

  // Another picture starts at "fits the screen" again (set while rendering, as soon as
  // the new address shows up; see CommentForm.tsx for this pattern).
  const [shownSrc, setShownSrc] = useState(src);
  if (src !== shownSrc) {
    setShownSrc(src);
    setView({ zoom: 1, fitWidth: 0, fitHeight: 0 });
  }

  // Opens the viewer when it appears and closes it when it goes away, then gives the
  // keyboard focus back to where it was (the picture that was clicked).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, []);

  function zoomBy(factor: number) {
    const image = imageRef.current;
    if (!image || !src) return;
    setView((current) => ({
      // At zoom 1 the size comes from the screen, so it is measured now, before the
      // picture gets its exact size.
      ...(current.zoom === 1
        ? { fitWidth: image.clientWidth, fitHeight: image.clientHeight }
        : current),
      zoom: clampZoom(current.zoom * factor),
    }));
  }

  // The mouse wheel zooms instead of scrolling. A pinch on a touchpad reaches the page as
  // a wheel turn too (with the Ctrl key), so it zooms the same way. React's own onWheel
  // can't stop the browser from scrolling or zooming the page, so the listener is added
  // here with `passive: false`, which allows preventDefault(). useEffectEvent lets the
  // listener, added once, always use the latest zoomBy (see MarkdownEditor.tsx).
  const zoomByWheel = useEffectEvent(zoomBy);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      // Some mice report whole lines instead of pixels; a line is about 16 pixels.
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      // Turning towards you (down) zooms out, away from you zooms in, smoothly.
      zoomByWheel(Math.exp(-pixels * 0.002));
    }
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, []);

  // Pinching on a touch screen: the fingers touching the picture, and how far apart the
  // two of them were at the last move. Their distance growing or shrinking zooms.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistance = useRef<number | null>(null);

  function fingerDistance() {
    const [a, b] = [...touches.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null;
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.pointerType !== 'touch') return;
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pinchDistance.current = touches.current.size === 2 ? fingerDistance() : null;
  }

  function handlePointerMove(event: PointerEvent) {
    if (!touches.current.has(event.pointerId)) return;
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const distance = fingerDistance();
    if (touches.current.size === 2 && distance && pinchDistance.current) {
      zoomBy(distance / pinchDistance.current);
      pinchDistance.current = distance;
    }
  }

  function handlePointerUp(event: PointerEvent) {
    touches.current.delete(event.pointerId);
    pinchDistance.current = null;
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const actions: Record<string, (() => void) | undefined> = {
      ArrowLeft: several ? onPrevious : undefined,
      ArrowRight: several ? onNext : undefined,
      '+': () => zoomBy(ZOOM_STEP),
      // "=" is on the same key as "+" on many keyboards, without Shift.
      '=': () => zoomBy(ZOOM_STEP),
      '-': () => zoomBy(1 / ZOOM_STEP),
      '0': () => setView((current) => ({ ...current, zoom: 1 })),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  // Escape: the browser's "cancel". The page closes the viewer by no longer showing it.
  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onClose();
  }

  // A browser that closed the <dialog> on its own (Chrome on a second Escape), see Dialog.
  function handleClose() {
    if (!dialogRef.current?.open) onClose();
  }

  const zoomed = view.zoom !== 1 && view.fitWidth > 0;
  const zoomLabel = `${Math.round(view.zoom * 100)}%`;

  return (
    <dialog
      ref={dialogRef}
      className={styles.viewer}
      aria-label={name}
      onCancel={handleCancel}
      onClose={handleClose}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.toolbar}>
        <div className={styles.titles}>
          <h2 className={styles.name}>{name}</h2>
          <p className={styles.details}>
            {several && <span>{`${position} / ${count}`}</span>}
            {details && <span>{details}</span>}
          </p>
        </div>

        <div className={styles.tools} role="toolbar" aria-label="Picture">
          <button
            type="button"
            className={styles.tool}
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
            disabled={!src || view.zoom <= MIN_ZOOM}
          >
            <Icon>
              <path d="M5 10h10" />
            </Icon>
          </button>
          <span className={styles.zoomLabel} title="100% fits the screen" aria-live="polite">
            {zoomLabel}
          </span>
          <button
            type="button"
            className={styles.tool}
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => zoomBy(ZOOM_STEP)}
            disabled={!src || view.zoom >= MAX_ZOOM}
          >
            <Icon>
              <path d="M5 10h10M10 5v10" />
            </Icon>
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-label="Fit to screen"
            title="Fit to screen (0)"
            onClick={() => setView((current) => ({ ...current, zoom: 1 }))}
            disabled={view.zoom === 1}
          >
            <Icon>
              <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
            </Icon>
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-label="Download"
            title="Download"
            onClick={onDownload}
          >
            <Icon>
              <path d="M10 3v10M6 9l4 4 4-4M4 17h12" />
            </Icon>
          </button>
          <button
            type="button"
            className={`${styles.tool} ${styles.close}`}
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <Icon>
              <path d="M5 5l10 10M15 5 5 15" />
            </Icon>
          </button>
        </div>
      </div>

      {message && (
        <p className={styles.message} role="alert">
          {message}
        </p>
      )}

      <div className={styles.body}>
        <div
          ref={stageRef}
          className={styles.stage}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {src ? (
            <img
              ref={imageRef}
              src={src}
              alt={name}
              className={zoomed ? styles.image : `${styles.image} ${styles.fit}`}
              style={
                zoomed
                  ? { width: view.fitWidth * view.zoom, height: view.fitHeight * view.zoom }
                  : undefined
              }
              // A picture is dragged like a file by default; that would get in the way.
              draggable={false}
            />
          ) : (
            <p className={styles.status}>
              {failed ? 'The picture could not be loaded.' : 'Loading the picture…'}
            </p>
          )}
        </div>

        {several && (
          <>
            <button
              type="button"
              className={`${styles.side} ${styles.previous}`}
              aria-label="Previous picture"
              title="Previous picture (←)"
              onClick={onPrevious}
            >
              <Icon>
                <path d="M12.5 4 6.5 10l6 6" />
              </Icon>
            </button>
            <button
              type="button"
              className={`${styles.side} ${styles.next}`}
              aria-label="Next picture"
              title="Next picture (→)"
              onClick={onNext}
            >
              <Icon>
                <path d="M7.5 4l6 6-6 6" />
              </Icon>
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
