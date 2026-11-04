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
