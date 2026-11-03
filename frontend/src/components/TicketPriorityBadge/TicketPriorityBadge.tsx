import type { TicketPriority } from '@stubbi/shared';
import { PRIORITY_LABELS } from '../../tickets/labels.ts';
import { Badge } from '../Badge/Badge.tsx';
import type { BadgeTone } from '../Badge/Badge.tsx';

const PRIORITY_TONES: Record<TicketPriority, BadgeTone> = {
  LOW: 'neutral',
  MEDIUM: 'neutral',
  HIGH: 'warning',
  URGENT: 'danger',
};

/** A ticket's priority as a coloured label. */
export function TicketPriorityBadge({ priority }: { priority: TicketPriority }) {
  return <Badge tone={PRIORITY_TONES[priority]}>{PRIORITY_LABELS[priority]}</Badge>;
}
