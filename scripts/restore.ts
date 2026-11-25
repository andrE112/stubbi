// Restores a backup of the laptop demo made by `npm run demo:backup` (docs/operations-guide.md).
//
//   npm run demo:restore -- backups/stubbi-2026-11-23-091542
//   npm run demo:restore -- backups/stubbi-2026-11-23-091542 --yes   (no question first)
//
// It REPLACES everything in the demo: all data in its database and all uploaded files.
// Steps: stop the backend (nobody may write meanwhile), empty the database and load the
// dump, replace the uploaded files, start the backend again. On start the backend applies
// the migrations that are newer than the backup, so an older backup works too.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { DATABASE_FILE, UPLOADS_FILE, UPLOAD_DIR, compose } from './compose.ts';

const args = process.argv.slice(2);
const folderArg = args.find((arg) => !arg.startsWith('--'));
const folder = folderArg ? resolve(folderArg) : '';
const database = join(folder, DATABASE_FILE);
const uploads = join(folder, UPLOADS_FILE);

if (!folderArg || !existsSync(database) || !existsSync(uploads)) {
  console.error('Usage: npm run demo:restore -- <backup folder>');
  console.error(
    `The folder must contain ${DATABASE_FILE} and ${UPLOADS_FILE} (from npm run demo:backup).`,
  );
  process.exit(1);
}

if (!args.includes('--yes')) {
  console.log(`This replaces ALL data of the demo with the backup in ${folder}:`);
  console.log(
    'every account, ticket, comment, notification and uploaded file. It cannot be undone.',
  );
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question('Type "yes" to continue: ');
  prompt.close();
  if (answer.trim().toLowerCase() !== 'yes') {
    console.log('Nothing changed.');
    process.exit(0);
  }
}

// The restore talks to the running database, so check that first, before anything is stopped.
try {
  await compose('exec -T db pg_isready -U stubbi -d stubbi');
} catch {
  console.error('The demo database is not running, so nothing was changed. Start the demo first:');
  console.error('docker compose -f compose.prod.yaml up -d');
  process.exit(1);
}

try {
  console.log('Stopping the backend…');
  await compose('stop backend');

  console.log('Restoring the database…');
  // An empty "public" schema first (where all tables live), so no table survives from the
  // current data, also none that a newer migration added. Then the dump, all or nothing.
  await compose('exec -T db psql -U stubbi -d stubbi -v ON_ERROR_STOP=1 -c', [
    'DROP SCHEMA public CASCADE; CREATE SCHEMA public;',
  ]);
  await compose('exec -T db pg_restore -U stubbi -d stubbi --no-owner --single-transaction', [], {
    input: database,
  });

  console.log('Restoring the uploaded files…');
  // A short-lived container of the backend image with the uploads volume: empty the
  // folder, then unpack the archive into it.
  await compose(
    'run --rm -T --no-deps --entrypoint sh backend -c',
    [`find ${UPLOAD_DIR} -mindepth 1 -delete && tar -C ${UPLOAD_DIR} -xf -`],
    { input: uploads },
  );

  console.log('Starting the backend…');
  await compose('up -d --wait');
  console.log('Restored. Open http://localhost:8080');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  // The backend stays stopped: started on a half-restored database, it would load the demo
  // data into it (db:seed:demo --if-empty) and hide that something went wrong.
  console.error('The restore did not finish, and the backend is stopped. Fix the cause and run');
  console.error(
    'the restore again; the backup itself is unchanged. The demo must be running for it',
  );
  console.error('(docker compose -f compose.prod.yaml up -d).');
  process.exitCode = 1;
}
