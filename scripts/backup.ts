// Backs up the laptop demo: its database and its uploaded files (docs/operations-guide.md).
//
//   npm run demo:backup
//
// Writes a new folder backups/stubbi-<date>-<time>/ with two files:
//   database.dump  the whole database, made by PostgreSQL's pg_dump (its own compact format)
//   uploads.tar    every uploaded file, as one tar archive
// The demo must be running. It can stay in use: the database dump is consistent in itself;
// a file uploaded in the very same moment may be in one file and not the other.
import { mkdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DATABASE_FILE, UPLOADS_FILE, UPLOAD_DIR, compose } from './compose.ts';

// "2026-11-23-091542" (UTC, to the second): sorts by time and is a valid folder name everywhere.
const stamp = new Date().toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');
const folder = join(process.cwd(), 'backups', `stubbi-${stamp}`);
mkdirSync(join(process.cwd(), 'backups'), { recursive: true });
// Without `recursive`, this fails if the folder exists: a backup never overwrites another.
mkdirSync(folder);

try {
  console.log('Backing up the database…');
  // -T: no terminal, so the dump arrives unchanged. -Fc: pg_dump's custom format, which
  // pg_restore reads back.
  await compose('exec -T db pg_dump -U stubbi -d stubbi -Fc', [], {
    output: join(folder, DATABASE_FILE),
  });

  console.log('Backing up the uploaded files…');
  // A short-lived container of the backend image with the same uploads volume packs the
  // folder; it works whether the backend is running or not.
  await compose(`run --rm -T --no-deps --entrypoint tar backend -C ${UPLOAD_DIR} -cf - .`, [], {
    output: join(folder, UPLOADS_FILE),
  });

  console.log(`Backup written to ${relative(process.cwd(), folder)}`);
  console.log(`Restore it with: npm run demo:restore -- ${relative(process.cwd(), folder)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  // A half-written backup must not look like a good one: remove this run's own new folder.
  rmSync(folder, { recursive: true, force: true });
  console.error(
    'No backup was written. Is the demo running? Start it with: docker compose -f compose.prod.yaml up -d',
  );
  process.exitCode = 1;
}
