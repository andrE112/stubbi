// Removes the rows the end-to-end tests create, so the development database keeps
// only the demo data (run automatically after `npm run test:e2e`).
// Those tests make accounts like `e2e-1762...@stubbi.local`, categories called
// "E2E category ...", groups called "E2E group ...", tickets called "E2E ticket ..." and
// articles called "E2E article ...",
// because each run needs names nobody has used before. The files they uploaded are deleted
// from UPLOAD_DIR too.
import { prisma } from '../src/db.ts';
import type { Prisma } from '../src/generated/prisma/client.ts';
import { deleteStoredFiles } from '../src/lib/uploads.ts';

const testUser = { email: { startsWith: 'e2e-' } };
const testGroup = { name: { startsWith: 'E2E group ' } };

const testTickets: Prisma.TicketWhereInput = {
  OR: [
    { title: { startsWith: 'E2E ticket ' } },
    { requester: testUser },
    { createdBy: testUser },
    { assignees: { some: { user: testUser } } },
    { category: { name: { startsWith: 'E2E category ' } } },
  ],
};

async function main() {
  // Once the rows are gone nothing says where their files are, so collect them first:
  // the files on test tickets, and those test accounts uploaded to any other ticket.
  const files = await prisma.attachment.findMany({
    where: { OR: [{ ticket: testTickets }, { uploadedBy: testUser }] },
    select: { storageKey: true },
  });

  // Tickets first: a ticket keeps its requester, creator, assignees and category from
  // being deleted. Deleting a ticket also deletes its comments, history and attachments.
  const { count: tickets } = await prisma.ticket.deleteMany({ where: testTickets });
  // Comments and files a test account added to other tickets also keep it from being deleted.
  await prisma.comment.deleteMany({ where: { author: testUser } });
  await prisma.attachment.deleteMany({ where: { uploadedBy: testUser } });

  // Articles: the test ones, those a test account wrote, and those in a test category (an
  // article keeps its author and its category from being deleted).
  const { count: articles } = await prisma.article.deleteMany({
    where: {
      OR: [
        { title: { startsWith: 'E2E article ' } },
        { createdBy: testUser },
        { category: { name: { startsWith: 'E2E category ' } } },
      ],
    },
  });
  // Someone else's article that a test account only edited stays; its author becomes its
  // last editor again, so the test account can go.
  const edited = await prisma.article.findMany({
    where: { updatedBy: testUser },
    select: { id: true, createdById: true },
  });
  for (const article of edited) {
    await prisma.article.update({
      where: { id: article.id },
      data: { updatedById: article.createdById },
    });
  }

  // A group can't be deleted while a ticket is still assigned to it (onDelete: Restrict), so
  // first unassign the test groups from any ticket that is left. Their members and join
  // requests are deleted together with the group (onDelete: Cascade).
  await prisma.ticketGroup.deleteMany({ where: { group: testGroup } });
  const { count: groups } = await prisma.group.deleteMany({ where: testGroup });

  const { count: users } = await prisma.user.deleteMany({ where: testUser });
  const { count: categories } = await prisma.category.deleteMany({
    where: { name: { startsWith: 'E2E category ' } },
  });

  await deleteStoredFiles(files.map((file) => file.storageKey));

  console.log(
    `removed ${tickets} test ticket(s), ${users} test user(s), ${categories} test category(ies), ` +
      `${groups} test group(s), ${articles} test article(s) and ${files.length} uploaded file(s)`,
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
