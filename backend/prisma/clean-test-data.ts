// Removes the rows the end-to-end tests create, so the development database keeps
// only the demo data (run automatically after `npm run test:e2e`).
// Those tests make accounts like `e2e-1762...@stubbi.local` and categories called
// "E2E category ...", because each run needs names nobody has used before.
import { prisma } from '../src/db.ts';

async function main() {
  const { count: users } = await prisma.user.deleteMany({
    where: { email: { startsWith: 'e2e-' } },
  });
  const { count: categories } = await prisma.category.deleteMany({
    where: { name: { startsWith: 'E2E category ' } },
  });

  console.log(`removed ${users} test user(s) and ${categories} test category(ies)`);
}

main()
  .catch((err: unknown) => {
    console.error('cleaning test data failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
