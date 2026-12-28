/**
 * Someone on the team lost their phone and their backup codes: lets them set up a new second step.
 *   node dist/scripts/second-step-reset.js you@example.com
 */
import { createPrisma } from '../common/prisma.service';
import { Mailer } from '../modules/mail/mailer';
import { resetSecondStep } from '../ops/second-step-reset';

async function main() {
  const email = process.argv[2];
  if (!email?.includes('@')) {
    console.error('Which account? For example: second-step-reset.js you@example.com');
    process.exit(2);
  }
  const prisma = createPrisma();
  try {
    const { ok, message, mail } = await resetSecondStep(prisma, email);
    console.log(message);
    if (mail) await new Mailer().send(mail).catch((err: Error) => console.error(`They could not be told by email: ${err.message}`));
    process.exitCode = ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
