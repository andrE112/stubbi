import type { Person, TicketGroup } from '@stubbi/shared';
import { Avatar } from '../../../components/Avatar/Avatar.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
import styles from './TicketsPage.module.scss';

// How many avatars the cell shows before it says "+2".
const SHOWN = 3;

type AssigneeCellProps = {
  assignees: Person[];
  groups: TicketGroup[];
};

/**
 * Who works on a ticket, compact for the ticket list (ADR-011): the people as overlapping
 * avatars, each group as a small chip with its name. The tooltips name them all (a group's
 * with its members), and a screen reader hears the names instead of the avatars. The ticket
 * page shows the full list.
 */
export function AssigneeCell({ assignees, groups }: AssigneeCellProps) {
  if (assignees.length === 0 && groups.length === 0) {
    return <span className={styles.unassigned}>Unassigned</span>;
  }

  const names = assignees.map((person) => person.fullName).join(', ');
  const hidden = assignees.length - SHOWN;

  return (
    <span className={styles.assignees}>
      {assignees.length > 0 && (
        <>
          <span className={styles.stack} title={names} aria-hidden="true">
            {assignees.slice(0, SHOWN).map((person) => (
              <Avatar key={person.id} name={person.fullName} id={person.id} size="sm" />
            ))}
            {hidden > 0 && <span className={styles.more}>{`+${hidden}`}</span>}
          </span>
          <span className={styles.srOnly}>{names}</span>
        </>
      )}
      {groups.map((group) => (
        <span
          key={group.id}
          className={styles.group}
          title={
            group.members.length > 0
              ? `${group.name}: ${group.members.map((member) => member.fullName).join(', ')}`
              : group.name
          }
        >
          <Icon name="groups" size="sm" />
          {group.name}
        </span>
      ))}
    </span>
  );
}
