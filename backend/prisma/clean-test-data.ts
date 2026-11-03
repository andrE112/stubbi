// Removes the rows the end-to-end tests create, so the development database keeps
// only the demo data (run automatically after `npm run test:e2e`).
// Those tests make accounts like `e2e-1762...@stubbi.local`, categories called
// "E2E category ..." and tickets called "E2E ticket ...", because each run needs names
// nobody has used before.
import { prisma } from '../src/db.ts';

const testUser = { email: { startsWith: 'e2e-' } };

async function main() {
  // Tickets first: a ticket keeps its requester, creator, assignee and category from
  // being deleted. Deleting a ticket also deletes its comments and history.
  const { count: tickets } = await prisma.ticket.deleteMany({
    where: {
      OR: [
        { title: { startsWith: 'E2E ticket ' } },
        { requester: testUser },
        { createdBy: testUser },
        { assignee: testUser },
        { category: { name: { startsWith: 'E2E category ' } } },
      ],
    },
  });
  // Comments a test account wrote on other tickets also keep it from being deleted.
  await prisma.comment.deleteMany({ where: { author: testUser } });

  const { count: users } = await prisma.user.deleteMany({ where: testUser });
  const { count: categories } = await prisma.category.deleteMany({
    where: { name: { startsWith: 'E2E category ' } },
  });

  console.log(
    `removed ${tickets} test ticket(s), ${users} test user(s) and ${categories} test category(ies)`,
  );
}

main()
  .catch((err: unknown) => {
    console.error('cleaning test data failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
