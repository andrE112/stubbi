import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { makeFile } from '../../test/ticketFixtures.ts';
import { MarkdownEditor } from './MarkdownEditor.tsx';

afterEach(cleanup);

function textBox() {
  return screen.getByLabelText('Comment') as HTMLTextAreaElement;
}

describe('MarkdownEditor', () => {
  it('is a labelled text box that the form sends under its name', () => {
    const { container } = render(
      <form>
        <MarkdownEditor id="body" name="body" label="Comment" defaultValue="Hello" />
      </form>,
    );
    fireEvent.change(textBox(), { target: { value: 'Hello **there**' } });

    const form = container.querySelector('form')!;
    expect(new FormData(form).get('body')).toBe('Hello **there**');
    expect(screen.getByText(/Markdown is supported/)).toBeTruthy();
  });

  it('formats the selected text with the toolbar', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="It is broken" />);
    textBox().setSelectionRange(6, 12);

    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));

    expect(textBox().value).toBe('It is **broken**');
    // The formatted word stays selected, ready for the next button or to type over.
    expect(textBox().value.slice(textBox().selectionStart, textBox().selectionEnd)).toBe('broken');
  });

  describe('keyboard shortcuts', () => {
    function press(key: string, options: Partial<KeyboardEventInit> = {}) {
      fireEvent.keyDown(textBox(), { key, ctrlKey: true, ...options });
    }

    it('formats the selection like the toolbar (Ctrl, or Cmd on a Mac)', () => {
      render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="It is broken" />);

      textBox().setSelectionRange(6, 12);
      press('b');
      expect(textBox().value).toBe('It is **broken**');

      textBox().setSelectionRange(0, 2);
      fireEvent.keyDown(textBox(), { key: 'i', metaKey: true });
      expect(textBox().value).toBe('_It_ is **broken**');
    });

    it('knows the other shortcuts of GitHub', () => {
      render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="note" />);
      const cases: [Partial<KeyboardEventInit>, string][] = [
        [{ key: 'e' }, '`note`'],
        [{ key: 'k' }, '[note](https://)'],
        [{ key: '>', code: 'Period', shiftKey: true }, '> note'],
        [{ key: '&', code: 'Digit7', shiftKey: true }, '1. note'],
        [{ key: '*', code: 'Digit8', shiftKey: true }, '- note'],
      ];
      for (const [keys, expected] of cases) {
        fireEvent.change(textBox(), { target: { value: 'note' } });
        textBox().setSelectionRange(0, 4);
        press(keys.key ?? '', keys);
        expect(textBox().value).toBe(expected);
      }
    });

    it('leaves other keys alone', () => {
      render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="note" />);
      textBox().setSelectionRange(0, 4);
      fireEvent.keyDown(textBox(), { key: 'b' });
      fireEvent.keyDown(textBox(), { key: 'b', ctrlKey: true, altKey: true });
      press('z');
      expect(textBox().value).toBe('note');
    });

    it('sends the form with Ctrl+Enter', () => {
      const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
      render(
        <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
          <MarkdownEditor id="body" name="body" label="Comment" defaultValue="Done" />
        </form>,
      );
      press('Enter');
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it('shows each shortcut in the button tooltip', () => {
      render(<MarkdownEditor id="body" name="body" label="Comment" />);
      expect(screen.getByRole('button', { name: 'Bold' }).title).toBe('Bold (Ctrl+B)');
      expect(screen.getByRole('button', { name: 'Bold' }).getAttribute('aria-keyshortcuts')).toBe(
        'Control+B',
      );
      expect(screen.getByRole('button', { name: 'Heading' }).title).toBe('Heading');
    });
  });

  it('changes only the formatted part through the browser, so Ctrl+Z can undo it', () => {
    // The test browser (jsdom) has no execCommand; this stand-in does what a real browser
    // does with "insertText": replace the selection and report it as input.
    const execCommand = vi.fn((_command: string, _ui: boolean, value: string) => {
      const box = textBox();
      box.setRangeText(value, box.selectionStart, box.selectionEnd, 'end');
      fireEvent.change(box, { target: { value: box.value } });
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    try {
      render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="It is broken" />);
      textBox().setSelectionRange(6, 12);
      fireEvent.click(screen.getByRole('button', { name: 'Bold' }));

      // Only "broken" was replaced, not the whole text.
      expect(execCommand).toHaveBeenCalledWith('insertText', false, '**broken**');
      expect(textBox().value).toBe('It is **broken**');
      expect(textBox().value.slice(textBox().selectionStart, textBox().selectionEnd)).toBe(
        'broken',
      );
    } finally {
      // @ts-expect-error -- removes the stand-in again; jsdom has no execCommand of its own.
      delete document.execCommand;
    }
  });

  it('offers all formatting buttons', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" />);
    const toolbar = within(screen.getByRole('toolbar', { name: 'Formatting' }));
    expect(
      toolbar.getAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      'Heading',
      'Bold',
      'Italic',
      'Quote',
      'Code',
      'Link',
      'Numbered list',
      'Bulleted list',
      'Task list',
    ]);
  });

  it('shows the text as it will look under Preview, and keeps it for the form', () => {
    const { container } = render(
      <form>
        <MarkdownEditor id="body" name="body" label="Comment" defaultValue="**Done**" />
      </form>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));

    const preview = screen.getByRole('region', { name: 'Preview' });
    // The field's label still points at the text box alone.
    expect(screen.getAllByLabelText('Comment')).toHaveLength(1);
    expect(preview.querySelector('strong')?.textContent).toBe('Done');
    expect(screen.queryByRole('toolbar')).toBeNull();
    // The hidden text box still belongs to the form.
    expect(new FormData(container.querySelector('form')!).get('body')).toBe('**Done**');

    fireEvent.click(screen.getByRole('tab', { name: 'Write' }));
    expect(textBox().hidden).toBe(false);
  });

  it('says so when there is nothing to preview', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByText('Nothing to preview.')).toBeTruthy();
  });

  it('hands over several files dropped onto it, and offers the paperclip', () => {
    const onFilesDropped = vi.fn();
    const onAttachClick = vi.fn();
    render(
      <MarkdownEditor
        id="body"
        name="body"
        label="Comment"
        onFilesDropped={onFilesDropped}
        onAttachClick={onAttachClick}
      />,
    );
    const files = [makeFile('a.png'), makeFile('b.log')];
    const box = textBox().parentElement!;

    fireEvent.dragOver(box, { dataTransfer: { types: ['Files'], files } });
    fireEvent.drop(box, { dataTransfer: { types: ['Files'], files } });
    expect(onFilesDropped).toHaveBeenCalledWith(files);

    fireEvent.click(screen.getByRole('button', { name: 'Attach files' }));
    expect(onAttachClick).toHaveBeenCalledOnce();
    expect(screen.getByText(/Drop files here to attach them/)).toBeTruthy();
  });

  it('ignores a file dropped on an editor that takes no files, keeping the text', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" defaultValue="Long note" />);
    const box = textBox().parentElement!;
    const files = [makeFile('a.png')];

    fireEvent.dragOver(box, { dataTransfer: { types: ['Files'], files } });
    // fireEvent returns false when the handler called preventDefault(): the browser
    // won't open the file in the tab.
    expect(fireEvent.drop(box, { dataTransfer: { types: ['Files'], files } })).toBe(false);
    expect(textBox().value).toBe('Long note');
    expect(screen.queryByText(/Drop files here/)).toBeNull();
  });

  it('shows an error under the box', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" error="Write a comment." />);
    expect(screen.getByText('Write a comment.')).toBeTruthy();
    expect(textBox().getAttribute('aria-invalid')).toBe('true');
  });
});
