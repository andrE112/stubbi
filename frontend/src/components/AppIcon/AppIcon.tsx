import styles from './AppIcon.module.scss';

// Stubbi's icon, shown next to the name in the header. The name comes from "stub": the
// part of a ticket or a postal receipt you tear off along the perforation and keep as
// proof. So the icon is a ticket with a stub: notches and a dashed tear line on the
// left, a postmark circle on the stub, and two lines of writing on the ticket.
//
// Drawn as an inline SVG, so it needs no image file and follows the theme: the ticket
// is the primary colour, and the details are "cut out" in the header's background colour.
// aria-hidden: the name next to it already says what it is.
export function AppIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 32 24" aria-hidden="true">
      {/* The ticket: rounded corners, and a half-circle notch top and bottom where the
          stub tears off. */}
      <path
        className={styles.ticket}
        d="M4 4H8.5A2.5 2.5 0 0 0 13.5 4H28A2 2 0 0 1 30 6V18A2 2 0 0 1 28 20H13.5A2.5 2.5 0 0 0 8.5 20H4A2 2 0 0 1 2 18V6A2 2 0 0 1 4 4Z"
      />
      {/* The perforation between the notches. */}
      <path className={styles.perforation} d="M11 7.6V16.4" />
      {/* A postmark on the stub. */}
      <circle className={styles.detail} cx="6.5" cy="12" r="2" />
      {/* Writing on the ticket. */}
      <path className={styles.detail} d="M15.5 9.5H26M15.5 14.5H22" />
    </svg>
  );
}
