import type { TicketSla } from '@stubbi/shared';
import { isOverdue, overdueReason } from '../../tickets/sla.ts';
import { Badge } from '../Badge/Badge.tsx';

/**
 * "Overdue" in red when a ticket is past an SLA deadline (F-18); nothing otherwise. The
 * tooltip says which deadline. Requesters' tickets come without SLA (`sla` is null), so
 * they never see it.
 */
export function OverdueBadge({ sla }: { sla: TicketSla | null }) {
  if (!sla || !isOverdue(sla)) return null;
  return (
    <Badge tone="danger" title={overdueReason(sla)}>
      Overdue
    </Badge>
  );
}
