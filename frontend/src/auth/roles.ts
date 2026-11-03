import type { Role } from '@stubbi/shared';

// How a role is written on screen. The stored values (REQUESTER, SUPPORT, ADMIN) are
// meant for the code, not for people.
export const ROLE_LABELS: Record<Role, string> = {
  REQUESTER: 'Requester',
  SUPPORT: 'Support',
  ADMIN: 'Admin',
};
