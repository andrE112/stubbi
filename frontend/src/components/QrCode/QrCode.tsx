import qrcode from 'qrcode-generator';
import styles from './QrCode.module.scss';

type QrCodeProps = {
  /** What the code holds, e.g. the otpauth:// link of a two-factor setup. */
  value: string;
  /** Read out by screen readers, which can't scan it. */
  label: string;
};

// The empty border a scanner needs around the code ("quiet zone"), in modules.
const QUIET_ZONE = 4;

/**
 * A QR code drawn as one SVG path (ADR-010). The `qrcode-generator` package only works out
 * which squares ("modules") are dark; drawing them here keeps the page free of HTML from
 * a library. Always black on white, also in the dark theme: phones scan that best.
 */
export function QrCode({ value, label }: QrCodeProps) {
  // Type 0 picks the smallest size that fits; 'M' can repair about 15% of a damaged code.
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const size = count + QUIET_ZONE * 2;

  // One small square ("move to x,y, 1 right, 1 down, 1 left, close") per dark module.
  let path = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) path += `M${col + QUIET_ZONE},${row + QUIET_ZONE}h1v1h-1z`;
    }
  }

  return (
    <svg
      className={styles.code}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      // crispEdges: no blurred edges between the squares, which scanners prefer.
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
