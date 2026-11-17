import type { GroupOption } from '@stubbi/shared';
import { Select } from '../../../components/Select/Select.tsx';

type TeamSelectProps = {
  id: string;
  /** The active groups. */
  teams: GroupOption[];
  /** The category's team now, if any: kept as a choice even if it was deactivated since. */
  current?: { id: number; name: string } | null;
  error?: string;
};

/**
 * The team (a group) whose queue new tickets of a category go to (F-24), or none. Sends
 * `teamId`: a group's id, or '' for "no team".
 */
export function TeamSelect({ id, teams, current = null, error }: TeamSelectProps) {
  const currentIsInactive = current !== null && !teams.some((team) => team.id === current.id);
  return (
    <Select
      id={id}
      name="teamId"
      label="Team (new tickets go to its queue)"
      defaultValue={current ? String(current.id) : ''}
      error={error}
    >
      <option value="">No team</option>
      {currentIsInactive && <option value={current.id}>{`${current.name} (inactive)`}</option>}
      {teams.map((team) => (
        <option key={team.id} value={team.id}>
          {team.name}
        </option>
      ))}
    </Select>
  );
}
