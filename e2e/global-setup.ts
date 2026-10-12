import { execFileSync } from 'node:child_process';

// Runs once before the end-to-end suite: restores the demo accounts to the state the
// seed script describes. Tests may change a password (the forced first-login change),
// so without this a second run would start from different data.
export default function globalSetup() {
  execFileSync('npm', ['run', 'db:seed', '-w', '@stubbi/backend'], {
    stdio: 'inherit',
    // npm is a shell script on Windows, so it needs a shell to start.
    shell: true,
  });
}
