import { Link } from 'react-router';
import { useCurrentUser } from '../../auth/AuthContext.tsx';
import styles from './UserName.module.scss';

type UserNameProps = {
  /** The person: their id (for the link) and the name shown. */
  user: { id: number; fullName: string };
  className?: string;
};

/**
 * A person's name, wherever the app shows one (F-22). For an admin it is a link to that
 * person's profile with their statistics (/users/:id); everyone else sees plain text, as
 * only admins may open other people's profiles. The API checks this too.
 */
export function UserName({ user, className }: UserNameProps) {
  const viewer = useCurrentUser();
  if (viewer?.role !== 'ADMIN') return <span className={className}>{user.fullName}</span>;

  return (
    <Link to={`/users/${user.id}`} className={[styles.link, className].filter(Boolean).join(' ')}>
      {user.fullName}
    </Link>
  );
}
