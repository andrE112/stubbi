// Full-text search with PostgreSQL's own text search (docs/architecture.md "Full-text
// search"). No search engine and no package: PostgreSQL turns a text into a list of word
// stems (a "tsvector": "Printers are jammed" -> 'jam' 'printer'), turns the search words
// into a query (a "tsquery"), and `@@` says whether they match. GIN indexes on the same
// expressions (see the migration) make this fast.
//
// The English rules are used everywhere ('english'): "printing", "printers" and "printer"
// all become "print"/"printer", and words like "the" are ignored. The name is written into
// each query as it is in the indexes; a parameter in its place would keep PostgreSQL from
// using them.

/** At most this many words of a search are used. */
const MAX_WORDS = 10;

/**
 * Shorter words must match whole: as the start of a word, "a" or "pc" would match nearly
 * every text and make the search slow without helping anyone.
 */
const MIN_PREFIX_LENGTH = 3;

/**
 * Turns what someone typed into a tsquery text. Each word of 3 or more characters may be
 * the start of a longer one (`:*`), so "print jam" finds "printer jammed" while still
 * being typed; shorter ones must match whole. With `&`
 * every word must appear; with `|` any one is enough. Only letters and digits are kept,
 * so the text can't carry any tsquery syntax of its own (`!`, `|`, `(`, quotes). Null
 * when no word is left.
 *
 *   "Printer, 2nd floor!"        ->  "printer:* & 2nd:* & floor:*"
 *   "Printer, 2nd floor!", '|'   ->  "printer:* | 2nd:* | floor:*"
 */
export function toPrefixQuery(text: string, join: '&' | '|' = '&'): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return null;
  return words
    .slice(0, MAX_WORDS)
    .map((word) => (word.length >= MIN_PREFIX_LENGTH ? `${word}:*` : word))
    .join(` ${join} `);
}
