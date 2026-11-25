// Runs `docker compose` for the laptop demo (compose.prod.yaml), for the backup and restore
// scripts next to this file. Plain Node.js, so it works the same on Windows, macOS and Linux.
import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The demo's compose file, found from this file's place, whatever folder npm runs in. */
const COMPOSE_FILE = fileURLToPath(new URL('../compose.prod.yaml', import.meta.url));

type Files = {
  /** A file whose content is sent to the command (its "standard input"). */
  input?: string;
  /** A file that receives what the command prints (its "standard output"). */
  output?: string;
};

/**
 * Runs `docker compose -f compose.prod.yaml <command> <more>` and waits for it to finish.
 * `command` is split at its spaces into words; `more` holds words that contain spaces
 * themselves (an SQL statement, a shell command), passed on exactly as they are. Big data
 * (a database dump, a tar archive) goes straight between the file and the command, without
 * passing through memory. Fails when the command fails; its error messages are shown as
 * they come.
 */
export async function compose(
  command: string,
  more: string[] = [],
  files: Files = {},
): Promise<void> {
  const args = [...command.split(' '), ...more];
  const input = files.input ? openSync(files.input, 'r') : 'inherit';
  const output = files.output ? openSync(files.output, 'w') : 'inherit';
  try {
    const child = spawn('docker', ['compose', '-f', COMPOSE_FILE, ...args], {
      stdio: [input, output, 'inherit'],
    });
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    if (code !== 0) {
      throw new Error(`"docker compose ${args.join(' ')}" failed (exit code ${code}).`);
    }
  } finally {
    if (typeof input === 'number') closeSync(input);
    if (typeof output === 'number') closeSync(output);
  }
}

/** The folder inside the backend container where uploaded files live (compose.prod.yaml). */
export const UPLOAD_DIR = '/app/backend/uploads';

/** Both files of a backup, inside its folder. */
export const DATABASE_FILE = 'database.dump';
export const UPLOADS_FILE = 'uploads.tar';
