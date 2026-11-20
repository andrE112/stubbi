import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// zod-config.ts sets up Zod for the browser. That only reaches the schemas in @stubbi/shared
// if both use the same copy of Zod, which npm guarantees only while both package.json files
// ask for the same version. Update both together.
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
function zodVersion(workspace: string): string | undefined {
  const file = readFileSync(join(root, workspace, 'package.json'), 'utf8');
  return (JSON.parse(file) as { dependencies?: Record<string, string> }).dependencies?.zod;
}

it('asks for the same Zod version as @stubbi/shared', () => {
  expect(zodVersion('frontend')).toBeDefined();
  expect(zodVersion('frontend')).toBe(zodVersion('shared'));
});
