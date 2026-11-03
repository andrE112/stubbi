import { execFileSync } from 'node:child_process';

// Runs once after the end-to-end suite: deletes the accounts and categories the tests
// created, so the development database is left with just the demo data.
export default function globalTeardown() {
  execFileSync('npm', ['run', 'db:clean-test-data', '-w', '@stubbi/backend'], {
    stdio: 'inherit',
    // npm is a shell script on Windows, so it needs a shell to start.
    shell: true,
  });
}
