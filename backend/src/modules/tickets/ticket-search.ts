// The ticket list's full-text search (docs/architecture.md "Full-text search"): which
// tickets contain all the searched words, and how well each one matches.
//
// A ticket counts as one text: its title, its description and its comments together, so
// "laptop holding button" finds a ticket titled "Laptop…" whose reply says "holding the
// button". Internal notes are part of it only for Support and Admin.
//
// Prisma can't write text-search conditions, so this is one SQL query, written with
// Prisma's `$queryRaw` tagged template: every `${...}` becomes a query parameter, never
// part of the SQL text, so a search can't change the query.
import { Prisma } from '../../generated/prisma/client.ts';
import { prisma } from '../../db.ts';
import { toPrefixQuery } from '../../lib/fulltext.ts';

/** At most this many full-text matches, the best first: enough for anyone to look through. */
export const MAX_SEARCH_MATCHES = 1000;

/**
 * The tickets that match `text`, by id, with how well they match (a higher rank is a
 * better match). Null when the text has no word to search for (only signs, say).
 *
 * `withInternalNotes` decides whether internal notes are searched: only for Support and
 * Admin. A requester must not find a ticket by a word that only an internal note contains.
 * `requesterId` limits the search to that requester's tickets, so a requester's search
 * doesn't do the work for everyone's. Who may see which ticket is still decided by the
 * caller's own conditions; this only keeps the work and the list of ids small.
 *
 * In two steps, so the search indexes do the heavy lifting:
 *   1. candidates: tickets whose own text, or one of whose comments, contains ANY of the
 *      words. These conditions use exactly the expressions of the migration's indexes.
 *   2. of those, the ones whose whole text contains ALL the words. Words in the ticket
 *      itself weigh more than words in its comments ('A' against 'C'), which ts_rank takes
 *      into account.
 *
 * Two details keep step 2 fast (Step 10, docs/architecture.md "Performance"): turning text
 * into word stems (to_tsvector) is the expensive part, so
 *   - only the comments that contain at least one of the words go into a ticket's text: a
 *     comment without any of them can't change whether all the words appear;
 *   - `documents` is `MATERIALIZED`: PostgreSQL works it out once and keeps the result.
 *     Without that word it copies the expression into both places that use it (the WHERE
 *     and the rank), and every ticket's text was turned into word stems twice.
 */
export async function searchTickets(
  text: string,
  { withInternalNotes, requesterId }: { withInternalNotes: boolean; requesterId?: number },
): Promise<Map<number, number> | null> {
  const allWords = toPrefixQuery(text, '&');
  const anyWord = toPrefixQuery(text, '|');
  if (allWords === null || anyWord === null) return null;

  const rows = await prisma.$queryRaw<{ id: number; rank: number }[]>(Prisma.sql`
    WITH matching_comments AS (
      SELECT c."ticketId", c."body" FROM "Comment" c
      WHERE to_tsvector('english', c."body") @@ to_tsquery('english', ${anyWord})
        AND (c."isInternal" = false OR ${withInternalNotes})
    ),
    candidates AS (
      SELECT t."id" FROM "Ticket" t
      WHERE to_tsvector('english', t."title" || ' ' || t."description")
            @@ to_tsquery('english', ${anyWord})
      UNION
      SELECT "ticketId" FROM matching_comments
    ),
    documents AS MATERIALIZED (
      SELECT t."id",
             setweight(to_tsvector('english', t."title" || ' ' || t."description"), 'A')
             || setweight(to_tsvector('english', COALESCE(string_agg(mc."body", ' '), '')), 'C')
             AS document
      FROM "Ticket" t
      JOIN candidates ON candidates."id" = t."id"
      LEFT JOIN matching_comments mc ON mc."ticketId" = t."id"
      ${requesterId === undefined ? Prisma.empty : Prisma.sql`WHERE t."requesterId" = ${requesterId}`}
      GROUP BY t."id"
    )
    SELECT "id" AS id, ts_rank(document, to_tsquery('english', ${allWords}))::float8 AS rank
    FROM documents
    WHERE document @@ to_tsquery('english', ${allWords})
    ORDER BY rank DESC, "id" DESC
    LIMIT ${MAX_SEARCH_MATCHES}
  `);
  return new Map(rows.map((row) => [row.id, row.rank]));
}
