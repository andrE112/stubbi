// @-mentions in comments, descriptions and status notes (F-12, F-21). The editor writes a
// mention as a Markdown link with its own kind of address; the text in brackets is only
// for reading, the address says who is meant:
//
//   [@Sam Support](mention:7)            one person, by user id
//   [@Network team](mention:group:3)     every member of a group, by group id
//   [@all](mention:all)                  everyone taking part in the ticket
//   [@Support](mention:role:SUPPORT)     everyone taking part with that role
//   [@Admin](mention:role:ADMIN)
//
// The page shows a mention highlighted; Step 7 will notify the people it stands for, by
// these ids and never by the name in the text (which anyone can type).

/** Who a mention's address stands for. */
export type MentionTarget =
  | { kind: 'person'; userId: number }
  | { kind: 'group'; groupId: number }
  | { kind: 'all' }
  | { kind: 'role'; role: 'SUPPORT' | 'ADMIN' };

const ADDRESS = /^mention:(?:(\d+)|group:(\d+)|(all)|role:(SUPPORT|ADMIN))$/;

/** The target of a mention address, or null if it is no mention (or a malformed one). */
export function parseMentionAddress(address: string): MentionTarget | null {
  const match = ADDRESS.exec(address);
  if (!match) return null;
  const [, userId, groupId, all, role] = match;
  if (userId) return { kind: 'person', userId: Number(userId) };
  if (groupId) return { kind: 'group', groupId: Number(groupId) };
  if (all) return { kind: 'all' };
  return { kind: 'role', role: role as 'SUPPORT' | 'ADMIN' };
}

/** The address for a mention of this target, e.g. "mention:group:3". */
export function mentionAddress(target: MentionTarget): string {
  switch (target.kind) {
    case 'person':
      return `mention:${target.userId}`;
    case 'group':
      return `mention:group:${target.groupId}`;
    case 'all':
      return 'mention:all';
    case 'role':
      return `mention:role:${target.role}`;
  }
}

// A mention inside a text: "](mention:7)" — the end of a Markdown link with a mention address.
const MENTION_LINK = /\]\((mention:[^)\s]+)\)/g;

/**
 * Every mention in a comment's text, in the order written. The notifications read who is
 * meant from here, by the addresses, never by the names in the text. Something that only
 * looks like a mention (a malformed address) is left out.
 */
export function mentionTargets(text: string): MentionTarget[] {
  const targets: MentionTarget[] = [];
  for (const match of text.matchAll(MENTION_LINK)) {
    const target = parseMentionAddress(match[1]!);
    if (target) targets.push(target);
  }
  return targets;
}
