import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { PictureViewer } from './PictureViewer.tsx';

afterEach(cleanup);

function renderViewer(overrides: Partial<Parameters<typeof PictureViewer>[0]> = {}) {
  const handlers = {
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onClose: vi.fn(),
    onDownload: vi.fn(),
  };
  render(
    <PictureViewer
      name="printer.png"
      details="2 KB, added by Rita Requester"
      src="blob:printer"
      position={2}
      count={3}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

function viewer() {
  return screen.getByRole('dialog', { name: 'printer.png' });
}

// jsdom doesn't lay anything out, so every element is 0 pixels big. The picture gets a
// pretend size here, as if it fitted the screen at 400 × 300.
function giveSize(width: number, height: number) {
  const image = screen.getByAltText('printer.png');
  Object.defineProperty(image, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(image, 'clientHeight', { configurable: true, value: height });
  return image as HTMLImageElement;
}

describe('PictureViewer', () => {
  it('opens over the page with the picture, its name and where it is in the list', () => {
    renderViewer();
    expect(viewer().hasAttribute('open')).toBe(true);
    expect(screen.getByRole('heading', { name: 'printer.png' })).toBeTruthy();
    expect(screen.getByText('2 / 3')).toBeTruthy();
    expect(screen.getByText('2 KB, added by Rita Requester')).toBeTruthy();
    expect(screen.getByAltText('printer.png').getAttribute('src')).toBe('blob:printer');
  });

  it('goes to the previous and next picture with the side arrows and the arrow keys', () => {
    const { onPrevious, onNext } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Previous picture' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next picture' }));
    fireEvent.keyDown(viewer(), { key: 'ArrowLeft' });
    fireEvent.keyDown(viewer(), { key: 'ArrowRight' });
    expect(onPrevious).toHaveBeenCalledTimes(2);
    expect(onNext).toHaveBeenCalledTimes(2);
  });

  it('has no arrows for a single picture', () => {
    const { onNext } = renderViewer({ position: 1, count: 1 });
    expect(screen.queryByRole('button', { name: 'Next picture' })).toBeNull();
    expect(screen.queryByText('1 / 1')).toBeNull();
    fireEvent.keyDown(viewer(), { key: 'ArrowRight' });
    expect(onNext).not.toHaveBeenCalled();
  });

  it('closes with the × button and with Escape', () => {
    const { onClose } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    // The browser reports Escape on a modal <dialog> as a "cancel" event.
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(viewer(), cancel);
    expect(onClose).toHaveBeenCalledTimes(2);
    // The viewer stays open until the page stops showing it.
    expect(cancel.defaultPrevented).toBe(true);
  });

  it('zooms in and out with the buttons and the + and − keys, and fits again', () => {
    renderViewer();
    const image = giveSize(400, 300);
    expect(screen.getByText('100%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('125%')).toBeTruthy();
    expect(image.style.width).toBe('500px');
    expect(image.style.height).toBe('375px');

    fireEvent.keyDown(viewer(), { key: '+' });
    expect(screen.getByText('156%')).toBeTruthy();
    fireEvent.keyDown(viewer(), { key: '-' });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByText('100%')).toBeTruthy();
    // At 100% the picture simply fits again, without an exact size.
    expect(image.style.width).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByText('80%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fit to screen' }));
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('zooms with the mouse wheel instead of scrolling the page', () => {
    renderViewer();
    giveSize(400, 300);
    const stage = screen.getByAltText('printer.png').parentElement!;

    const wheel = createEvent.wheel(stage, { deltaY: -100, cancelable: true });
    fireEvent(stage, wheel);
    expect(wheel.defaultPrevented).toBe(true);
    // Turning the wheel away from you zooms in.
    expect(screen.getByText('122%')).toBeTruthy();
  });

  it('downloads the picture', () => {
    const { onDownload } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(onDownload).toHaveBeenCalledOnce();
  });

  it('says when the picture is still loading or could not be loaded', () => {
    renderViewer({ src: null });
    expect(screen.getByText('Loading the picture…')).toBeTruthy();
    cleanup();
    renderViewer({ src: null, failed: true });
    expect(screen.getByText('The picture could not be loaded.')).toBeTruthy();
  });
});
