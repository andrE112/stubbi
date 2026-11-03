// Demo accounts and starter categories for local development and manual testing
// (docs/architecture.md repository layout). Run with `npm run db:seed -w @stubbi/backend`.
// Safe to run more than once: each user is upserted by email and each category by
// name, so re-running never creates duplicates.
import { prisma } from '../src/db.ts';
import { hashPassword } from '../src/lib/password.ts';
import type { Role } from '@stubbi/shared';

const DEMO_PASSWORD = 'Stubbi!Demo1';

type SeedUser = {
  email: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
};

const users: SeedUser[] = [
  { email: 'admin@stubbi.local', fullName: 'Ada Admin', role: 'ADMIN', mustChangePassword: false },
  {
    email: 'support@stubbi.local',
    fullName: 'Sam Support',
    role: 'SUPPORT',
    mustChangePassword: false,
  },
  {
    email: 'requester@stubbi.local',
    fullName: 'Rita Requester',
    role: 'REQUESTER',
    mustChangePassword: true,
  },
];

// What the first tickets can be about (F-05). Admins can add, rename and deactivate
// categories later in the app.
const categoryNames = ['Hardware', 'Software', 'Account & access', 'Network', 'Other'];

async function seedCategories() {
  for (const name of categoryNames) {
    const result = await prisma.category.upsert({
      where: { name },
      create: { name, isActive: true },
      // Reset like the demo users: a category an admin deactivated is active again.
      update: { isActive: true },
    });

    // Same trick as for the users below: only update() moves updatedAt away from createdAt.
    const wasCreated = result.createdAt.getTime() === result.updatedAt.getTime();
    console.log(`${wasCreated ? 'created' : 'reset'} category ${result.name}`);
  }
}

async function main() {
  // Hashing is deliberately slow (ADR-006), so do it once and reuse it for every user.
  const passwordHash = hashPassword(DEMO_PASSWORD);

  for (const user of users) {
    const result = await prisma.user.upsert({
      where: { email: user.email },
      create: { ...user, passwordHash },
      // Demo accounts are reset to this exact state, including the password and the
      // "must change password" flag. That makes the seed the single description of the
      // demo data, so the end-to-end tests and a demo can be repeated at any time.
      update: { ...user, passwordHash },
    });

    // create() sets createdAt and updatedAt to the same instant; update() always
    // bumps updatedAt, so comparing the two tells us which branch upsert took.
    const wasCreated = result.createdAt.getTime() === result.updatedAt.getTime();
    console.log(
      wasCreated
        ? `created user ${result.email} (${result.role})`
        : `reset user ${result.email} (${result.role})`,
    );
  }

  await seedCategories();
}

main()
  .catch((err: unknown) => {
    console.error('seeding failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
