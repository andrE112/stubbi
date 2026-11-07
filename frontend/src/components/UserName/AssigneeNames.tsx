import type { Person, TicketGroup } from '@stubbi/shared';
import { joinNodes } from './joinNodes.tsx';
import { UserName } from './UserName.tsx';

type AssigneeNamesProps = {
  assignees: Person[];
  groups: TicketGroup[];
};

/**
 * Who works on a ticket, in one line: the people assigned one by one, then each group
 * with its current members in brackets, e.g. "Sam Support, Network team (Ada Admin, Bo
 * Builder)", or "Unassigned". Every name is a UserName, so an admin can click it.
 */
export function AssigneeNames({ assignees, groups }: AssigneeNamesProps) {
  const parts = [
    ...assignees.map((person) => <UserName key={`person-${person.id}`} user={person} />),
    ...groups.map((group) => (
      <span key={`group-${group.id}`}>
        {group.name}
        {group.members.length > 0 && (
          <>
            {' ('}
            {joinNodes(group.members.map((member) => <UserName key={member.id} user={member} />))}
            {')'}
          </>
        )}
      </span>
    )),
  ];
  return parts.length > 0 ? <>{joinNodes(parts)}</> : <>Unassigned</>;
}
