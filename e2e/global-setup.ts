import { execFileSync } from 'node:child_process';

// Runs once before the end-to-end suite: makes sure the demo accounts exist in the state
// the seed script describes (password Stubbi!Demo1), because the tests log in with them.
// The tests themselves never change these accounts; a test that changes a password uses
// an account of its own (createUserWithTemporaryPassword in helpers.ts).
export default function globalSetup() {
  execFileSync('npm', ['run', 'db:seed', '-w', '@stubbi/backend'], {
    stdio: 'inherit',
    // npm is a shell script on Windows, so it needs a shell to start.
    shell: true,
  });
}
