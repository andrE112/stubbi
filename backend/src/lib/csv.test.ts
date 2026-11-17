import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.ts';

describe('csvCell', () => {
  it('leaves plain text and numbers as they are, and nothing as an empty cell', () => {
    expect(csvCell('Printer broken')).toBe('Printer broken');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes a cell with a comma, a quote or a line break, doubling the quotes', () => {
    expect(csvCell('Printer, floor 2')).toBe('"Printer, floor 2"');
    expect(csvCell('The "big" one')).toBe('"The ""big"" one"');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('defuses text a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://evil.example","Click")')).toBe(
      '"\'=HYPERLINK(""http://evil.example"",""Click"")"',
    );
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\t=1+1')).toBe("'\t=1+1");
    // A sign that is not at the start is harmless.
    expect(csvCell('a=b')).toBe('a=b');
  });
});

describe('toCsv', () => {
  it('writes the header and the rows, one per line, after the UTF-8 mark', () => {
    const csv = toCsv(
      ['Number', 'Title'],
      [
        [1, 'Printer, floor 2'],
        [2, null],
      ],
    );
    // The file starts with the UTF-8 mark, an invisible character written here by its number.
    const mark = String.fromCharCode(0xfeff);
    expect(csv).toBe(`${mark}Number,Title\r\n1,"Printer, floor 2"\r\n2,\r\n`);
  });
});
