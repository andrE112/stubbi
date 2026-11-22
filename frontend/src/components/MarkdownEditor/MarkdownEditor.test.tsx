import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { makeFile } from '../../test/ticketFixtures.ts';
import { MarkdownEditor } from './MarkdownEditor.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
    const toolbar = within(screen.getByRole('group', { name: 'Formatting' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    const preview = screen.getByRole('region', { name: 'Preview' });
    // The field's label still points at the text box alone.
    expect(screen.getAllByLabelText('Comment')).toHaveLength(1);
    expect(preview.querySelector('strong')?.textContent).toBe('Done');
    expect(screen.queryByRole('group', { name: 'Formatting' })).toBeNull();
    // The hidden text box still belongs to the form.
    expect(new FormData(container.querySelector('form')!).get('body')).toBe('**Done**');

    fireEvent.click(screen.getByRole('button', { name: 'Write' }));
    expect(textBox().hidden).toBe(false);
  });

  it('marks the open view on its toggle button (aria-pressed)', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" />);
    const write = screen.getByRole('button', { name: 'Write' });
    const preview = screen.getByRole('button', { name: 'Preview' });
    expect(write.getAttribute('aria-pressed')).toBe('true');
    expect(preview.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(preview);
    expect(write.getAttribute('aria-pressed')).toBe('false');
    expect(preview.getAttribute('aria-pressed')).toBe('true');
  });

  it('says so when there is nothing to preview', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" />);
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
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

  describe('@-mentions', () => {
    const person = (id: number, name: string) => ({
      key: `person-${id}`,
      name,
      address: `mention:${id}`,
    });
    const people = [person(2, 'Rita Requester'), person(3, 'Sam Support'), person(4, 'Bo Builder')];

    function renderWithPeople() {
      render(<MarkdownEditor id="body" name="body" label="Comment" mentionCandidates={people} />);
    }

    // Typing: the test browser puts the cursor at the end of the new text, like typing does.
    function type(value: string) {
      fireEvent.change(textBox(), { target: { value } });
    }

    // The names in the suggestion list, or null when it isn't showing.
    function suggested() {
      const list = screen.queryByRole('listbox', { name: 'Mention someone' });
      return list
        ? within(list)
            .getAllByRole('option')
            .map((option) => option.textContent)
        : null;
    }

    it('opens on "@" and filters by the start of any word of the name', () => {
      renderWithPeople();
      expect(textBox().getAttribute('aria-expanded')).toBe('false');

      type('@');
      expect(suggested()).toEqual(['Rita Requester', 'Sam Support', 'Bo Builder']);
      expect(textBox().getAttribute('aria-expanded')).toBe('true');
      expect(textBox().getAttribute('aria-controls')).toBe(
        screen.getByRole('listbox', { name: 'Mention someone' }).id,
      );
      // The first person is highlighted, and the text box tells screen readers so.
      const first = screen.getByRole('option', { name: 'Rita Requester' });
      expect(first.getAttribute('aria-selected')).toBe('true');
      expect(textBox().getAttribute('aria-activedescendant')).toBe(first.id);

      type('Hi @su');
      expect(suggested()).toEqual(['Sam Support']);
      type('Hi @BUI');
      expect(suggested()).toEqual(['Bo Builder']);
      // Spaces are part of the search, so a full name works too.
      type('Hi @Sam Su');
      expect(suggested()).toEqual(['Sam Support']);
      // Nobody fits: the list closes.
      type('Hi @upport');
      expect(suggested()).toBeNull();
      type('Hi @Sam thanks');
      expect(suggested()).toBeNull();
    });

    it('picks the highlighted person with the arrow keys and Tab', () => {
      renderWithPeople();
      type('Ask @');
      fireEvent.keyDown(textBox(), { key: 'ArrowDown' });
      fireEvent.keyDown(textBox(), { key: 'ArrowDown' });
      fireEvent.keyDown(textBox(), { key: 'ArrowUp' });
      expect(
        screen.getByRole('option', { name: 'Sam Support' }).getAttribute('aria-selected'),
      ).toBe('true');

      fireEvent.keyDown(textBox(), { key: 'Tab' });

      expect(textBox().value).toBe('Ask [@Sam Support](mention:3) ');
      // The cursor is after the space, ready to keep writing; the list is closed.
      expect(textBox().selectionStart).toBe(textBox().value.length);
      expect(suggested()).toBeNull();
    });

    it('makes a line break with Enter right after a bare "@", unless a person was chosen', () => {
      renderWithPeople();
      type('Ask @');
      // Not handled by the editor: the browser would make its usual line break.
      expect(fireEvent.keyDown(textBox(), { key: 'Enter' })).toBe(true);
      expect(textBox().value).toBe('Ask @');

      fireEvent.keyDown(textBox(), { key: 'ArrowDown' });
      expect(fireEvent.keyDown(textBox(), { key: 'Enter' })).toBe(false);
      expect(textBox().value).toBe('Ask [@Sam Support](mention:3) ');
    });

    it('picks with Enter, or with a click that leaves the focus in the text box', () => {
      renderWithPeople();
      type('@bo');
      fireEvent.keyDown(textBox(), { key: 'Enter' });
      expect(textBox().value).toBe('[@Bo Builder](mention:4) ');

      type('[@Bo Builder](mention:4) and @r');
      // fireEvent returns false when the handler called preventDefault().
      expect(fireEvent.mouseDown(screen.getByRole('option', { name: 'Rita Requester' }))).toBe(
        false,
      );
      // The mouse button goes up again (React remembers a pressed button between tests).
      fireEvent.mouseUp(textBox());
      expect(textBox().value).toBe('[@Bo Builder](mention:4) and [@Rita Requester](mention:2) ');
    });

    it('inserts the mention through the browser, so Ctrl+Z can undo it', () => {
      // The same stand-in for execCommand as in the toolbar test above.
      const execCommand = vi.fn((_command: string, _ui: boolean, value: string) => {
        const box = textBox();
        box.setRangeText(value, box.selectionStart, box.selectionEnd, 'end');
        fireEvent.change(box, { target: { value: box.value } });
        return true;
      });
      Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
      try {
        renderWithPeople();
        type('Hi @sa');
        fireEvent.keyDown(textBox(), { key: 'Enter' });

        // Only "@sa" was replaced.
        expect(execCommand).toHaveBeenCalledWith('insertText', false, '[@Sam Support](mention:3) ');
        expect(textBox().value).toBe('Hi [@Sam Support](mention:3) ');
        expect(suggested()).toBeNull();
      } finally {
        // @ts-expect-error -- removes the stand-in again; jsdom has no execCommand of its own.
        delete document.execCommand;
      }
    });

    it('closes on Escape, when leaving the text box, and when the cursor leaves the "@word"', () => {
      renderWithPeople();
      textBox().focus();
      type('@');
      fireEvent.keyDown(textBox(), { key: 'Escape' });
      expect(suggested()).toBeNull();
      // Typing on in the same "@word" doesn't bring it back.
      type('@s');
      expect(suggested()).toBeNull();
      // A new "@" does.
      type('@s @');
      expect(suggested()).toHaveLength(3);

      // A real blur, outside fireEvent, so act() makes React handle it right away.
      act(() => textBox().blur());
      expect(suggested()).toBeNull();

      textBox().focus();
      type('Hi @sa');
      expect(suggested()).toEqual(['Sam Support']);
      textBox().setSelectionRange(1, 1);
      // React notices the moved cursor when a key is let go (or the mouse button).
      fireEvent.keyUp(textBox(), { key: 'ArrowLeft' });
      expect(suggested()).toBeNull();
    });

    it('still sends the form with Ctrl+Enter while suggestions show', () => {
      const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
      render(
        <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
          <MarkdownEditor id="body" name="body" label="Comment" mentionCandidates={people} />
        </form>,
      );
      type('@');
      fireEvent.keyDown(textBox(), { key: 'Enter', ctrlKey: true });
      expect(onSubmit).toHaveBeenCalledOnce();
      expect(textBox().value).toBe('@');
    });

    it('offers nobody without candidates, or after a letter like in an email address', () => {
      render(<MarkdownEditor id="body" name="body" label="Comment" />);
      type('@');
      expect(suggested()).toBeNull();
      expect(textBox().hasAttribute('aria-autocomplete')).toBe(false);
      cleanup();

      renderWithPeople();
      type('mail@');
      expect(suggested()).toBeNull();
      // A line break counts as a space.
      type('Hi\n@');
      expect(suggested()).toHaveLength(3);
    });

    it('shows what a group or @all is after its name, and writes its address', () => {
      render(
        <MarkdownEditor
          id="body"
          name="body"
          label="Comment"
          mentionCandidates={[
            ...people,
            { key: 'all', name: 'all', address: 'mention:all', detail: 'Everyone on this ticket' },
            {
              key: 'group-7',
              name: 'Network team',
              address: 'mention:group:7',
              detail: 'Group',
            },
          ]}
        />,
      );
      type('@');
      expect(suggested()).toEqual([
        'Rita Requester',
        'Sam Support',
        'Bo Builder',
        'all Everyone on this ticket',
        'Network team Group',
      ]);
      // The detail is smaller, muted text of its own.
      const group = screen.getByRole('option', { name: 'Network team Group' });
      expect(within(group).getByText('Group').className).toContain('mentionDetail');
      // Each option has an id of its own, made from the candidate's key.
      expect(group.id).toBe('body-mention-group-7');

      // Only the name is searched: "gr" doesn't find the group by its detail.
      type('@gr');
      expect(suggested()).toBeNull();
      type('@net');
      fireEvent.keyDown(textBox(), { key: 'Tab' });
      expect(textBox().value).toBe('[@Network team](mention:group:7) ');
    });
  });

  describe('pictures', () => {
    function Editor({ files }: { files: File[] }) {
      return (
        <MarkdownEditor
          id="body"
          name="body"
          label="Comment"
          defaultValue="See here: and there"
          files={files}
        />
      );
    }

    it('places newly chosen pictures at the cursor, each on a line of its own', () => {
      const first = makeFile('first.png');
      const { rerender } = render(<Editor files={[]} />);
      textBox().setSelectionRange(9, 9);

      // A picture and a PDF are added: only the picture goes into the text.
      rerender(<Editor files={[first, makeFile('report.pdf')]} />);
      expect(textBox().value).toBe('See here:\n![first.png](attachment:first.png)\n and there');

      // Files that were already there are not placed again; only the new picture is.
      const second = makeFile('second shot.jpg');
      rerender(<Editor files={[first, second]} />);
      expect(textBox().value).toContain(
        '![first.png](attachment:first.png)\n![second shot.jpg](attachment:second%20shot.jpg)\n',
      );
      // Removing a picture takes its line out again; the rest of the text stays.
      rerender(<Editor files={[second]} />);
      expect(textBox().value).toBe(
        'See here:\n![second shot.jpg](attachment:second%20shot.jpg)\n and there',
      );
    });

    it('shows chosen pictures in the preview before they are sent', () => {
      // Stand-ins for the browser's blob: addresses, to see what happens to them.
      const created: string[] = [];
      const revoked: string[] = [];
      vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => {
        const name = (file as File).name;
        created.push(name);
        return `blob:${name}`;
      });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation((address) => {
        revoked.push(address);
      });
      try {
        const picture = makeFile('first.png');
        const { rerender } = render(<Editor files={[]} />);
        rerender(<Editor files={[picture]} />);

        fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
        const preview = screen.getByRole('region', { name: 'Preview' });
        expect(within(preview).getByAltText('first.png').getAttribute('src')).toBe(
          'blob:first.png',
        );

        // Back to writing: the picture's temporary address is freed.
        fireEvent.click(screen.getByRole('button', { name: 'Write' }));
        expect(revoked).toEqual(['blob:first.png']);
        expect(created).toEqual(['first.png']);
      } finally {
        vi.restoreAllMocks();
      }
    });
  });

  it('shows an error under the box', () => {
    render(<MarkdownEditor id="body" name="body" label="Comment" error="Write a comment." />);
    expect(screen.getByText('Write a comment.')).toBeTruthy();
    expect(textBox().getAttribute('aria-invalid')).toBe('true');
  });
  describe('linking a help article', () => {
    function stubArticles() {
      const article = {
        id: 12,
        title: 'Reset your VPN token',
        category: { id: 4, name: 'Network' },
        isPublished: true,
        isInternal: false,
        summary: 'Open the VPN app.',
        updatedAt: '2026-11-15T09:00:00.000Z',
      };
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Promise.resolve(Response.json({ items: [article], page: 1, pageSize: 5, total: 1 })),
        ),
      );
    }

    it('puts the link where the cursor was when the search opened', async () => {
      stubArticles();
      render(
        <MarkdownEditor
          id="body"
          name="body"
          label="Comment"
          defaultValue="See  for the steps."
          articleLinks={{ publicOnly: true }}
        />,
      );
      textBox().setSelectionRange(4, 4);
      fireEvent.click(screen.getByRole('button', { name: 'Link a help article' }));
      fireEvent.change(screen.getByLabelText(/^Link a help article/, { selector: 'input' }), {
        target: { value: 'vpn' },
      });
      fireEvent.click(await screen.findByRole('button', { name: /Reset your VPN token/ }));

      expect(textBox().value).toBe('See [Reset your VPN token](/help/12) for the steps.');
    });

    it('closes the search when the text box gets the focus again', () => {
      stubArticles();
      render(
        <MarkdownEditor
          id="body"
          name="body"
          label="Comment"
          articleLinks={{ publicOnly: true }}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Link a help article' }));
      expect(screen.getByLabelText(/^Link a help article/, { selector: 'input' })).toBeTruthy();

      fireEvent.focus(textBox());
      expect(screen.queryByLabelText(/^Link a help article/, { selector: 'input' })).toBeNull();
    });
  });
});
