/**
 * Makes an account an admin: for the first one on a new site (later ones are made on the
 * Admin screen). The person signs up on the site and confirms their email first.
 *   node dist/scripts/make-admin.js you@example.com
 */
import { createPrisma } from '../common/prisma.service';
import { makeAdmin } from '../ops/first-admin';

async function main() {
  const email = process.argv[2];
  if (!email?.includes('@')) {
    console.error('Which account? For example: make-admin.js you@example.com');
    process.exit(2);
  }
  const prisma = createPrisma();
  try {
    const { ok, message } = await makeAdmin(prisma, email);
    console.log(message);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
