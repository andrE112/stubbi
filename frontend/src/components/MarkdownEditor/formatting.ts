// What the toolbar buttons of the Markdown editor do to the text (MarkdownEditor.tsx).
//
// Each function gets the whole text and the part that is selected (`start` up to `end`,
// counted in characters; both the same when nothing is selected, only the cursor), and
// returns the new text with the new selection. They don't touch the page, which makes
// them easy to test one by one.

export type TextState = { text: string; start: number; end: number };

/** The toolbar's actions. */
export type Format =
  | 'heading'
  | 'bold'
  | 'italic'
  | 'quote'
  | 'code'
  | 'link'
  | 'bulletList'
  | 'numberedList'
  | 'taskList';

/**
 * Puts `marker` before and after the selection: **bold**, _italic_, `code`.
 * Without a selection it inserts a placeholder word and selects it, ready to type over.
 */
function wrap({ text, start, end }: TextState, marker: string, placeholder: string): TextState {
  const selected = text.slice(start, end) || placeholder;
  const before = text.slice(0, start) + marker;
  return {
    text: before + selected + marker + text.slice(end),
    start: before.length,
    end: before.length + selected.length,
  };
}

/**
 * Starts every selected line with a prefix: "> " for a quote, "- " for a list, ...
 * The selection is first stretched to whole lines, since these formats belong to lines.
 * `prefix` gets the line's position, so a numbered list can count 1., 2., 3.
 */
function prefixLines({ text, start, end }: TextState, prefix: (index: number) => string) {
  // From the start of the first selected line to the end of the last one.
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = text.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;

  const lines = text.slice(lineStart, lineEnd).split('\n');
  const changed = lines.map((line, index) => prefix(index) + line).join('\n');
  return {
    text: text.slice(0, lineStart) + changed + text.slice(lineEnd),
    // The cursor goes to the end of the changed lines, ready to keep writing.
    start: lineStart + changed.length,
    end: lineStart + changed.length,
  };
}

/** A [link](https://) around the selection, with the address selected to type over. */
function link({ text, start, end }: TextState): TextState {
  const label = text.slice(start, end) || 'link text';
  const before = `${text.slice(0, start)}[${label}](`;
  const address = 'https://';
  return {
    text: before + address + ')' + text.slice(end),
    start: before.length,
    end: before.length + address.length,
  };
}

/** `code` for a few words; a code block (three backticks) when several lines are selected. */
function code(state: TextState): TextState {
  const selected = state.text.slice(state.start, state.end);
  if (!selected.includes('\n')) return wrap(state, '`', 'code');

  const before = `${state.text.slice(0, state.start)}\`\`\`\n`;
  return {
    text: `${before}${selected}\n\`\`\`${state.text.slice(state.end)}`,
    start: before.length,
    end: before.length + selected.length,
  };
}

/** Applies one toolbar action. */
export function applyFormat(state: TextState, format: Format): TextState {
  switch (format) {
    case 'heading':
      return prefixLines(state, () => '### ');
    case 'bold':
      return wrap(state, '**', 'bold text');
    case 'italic':
      return wrap(state, '_', 'italic text');
    case 'quote':
      return prefixLines(state, () => '> ');
    case 'code':
      return code(state);
    case 'link':
      return link(state);
    case 'bulletList':
      return prefixLines(state, () => '- ');
    case 'numberedList':
      return prefixLines(state, (index) => `${index + 1}. `);
    case 'taskList':
      return prefixLines(state, () => '- [ ] ');
  }
}

/**
 * The part of the text that really changed between `before` and `after`: everything
 * before the first and after the last difference stays as it is. The editor replaces only
 * this part, so the browser's undo history holds a small, exact change.
 */
export function changedRange(
  before: string,
  after: string,
): { from: number; to: number; insert: string } {
  let from = 0;
  while (from < before.length && before[from] === after[from]) from += 1;
  // Equal characters at the end, without reaching back into the part counted above.
  let tail = 0;
  while (
    tail < before.length - from &&
    tail < after.length - from &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  return { from, to: before.length - tail, insert: after.slice(from, after.length - tail) };
}
