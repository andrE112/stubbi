// Writes CSV ("comma-separated values"): a table as plain text, one row per line, which
// Excel and every other spreadsheet can open. Used by the reports' export (F-17).
//
// Two things need care, because the cells hold what users typed (a ticket's title):
//   1. Quoting. A cell with a comma, a quote or a line break is wrapped in quotes, and a
//      quote inside it is doubled, so it can't break out of its cell.
//   2. Formulas. A spreadsheet runs a cell that starts with = + - or @ as a formula, so a
//      title like "=HYPERLINK(...)" could do things when an admin opens the file. Such a
//      cell gets a single quote in front, which spreadsheets show as plain text.

// The byte order mark: an invisible character at the very start of a file that tells
// Excel the text is UTF-8. Written as its number, because it can't be seen in the code.
const UTF8_MARK = String.fromCharCode(0xfeff);

/** One cell, made safe as described above. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // A tab or carriage return at the start can hide a formula sign from this check.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * A whole table as CSV text: the header row, then the rows. Lines end with CRLF, as the
 * CSV standard (RFC 4180) says. The text starts with a "byte order mark", an invisible
 * character that tells Excel the file is UTF-8, so names with accents show correctly.
 */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return `${UTF8_MARK}${lines.join('\r\n')}\r\n`;
}
