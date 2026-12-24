/**
 * Checks every configured outside service (AI, storage, email, football, payments…) with one
 * small real request each, in plain words. `./sceneai check` runs it on a server.
 *   node dist/scripts/check-services.js [text storage mail …] [--mail-to you@example.com] [--paid]
 *   node dist/scripts/check-services.js --settings-only   (only that the settings are complete)
 * Exits with 1 when something fans need doesn't work.
 */
const args = process.argv.slice(2);
const at = args.indexOf('--mail-to');
const mailTo = at >= 0 ? args.splice(at, 2)[1] : process.env.SCENEAI_CONTACT_EMAIL;
const flags = new Set(args.filter((a) => a.startsWith('--')));
const wanted = args.filter((a) => !a.startsWith('--'));

async function main() {
  try {
    await import('../config/env');
  } catch {
    // env.ts has already listed what is missing or wrong.
    process.exit(1);
  }
  if (flags.has('--settings-only')) {
    console.log('The settings are complete.');
    return;
  }
  const { CHECK_NAMES, checkServices } = await import('../ops/service-checks');
  const unknown = wanted.filter((w) => !CHECK_NAMES.includes(w as never));
  if (unknown.length) {
    console.error(`Unknown service: ${unknown.join(', ')}. Choose from: ${CHECK_NAMES.join(', ')}.`);
    process.exit(2);
  }
  const results = await checkServices(wanted.length ? (wanted as never) : CHECK_NAMES, { mailTo, paid: flags.has('--paid') });
  const mark = { ok: ' OK ', fail: 'FAIL', note: 'NOTE', off: ' -  ' };
  console.log('');
  for (const r of results) console.log(` ${mark[r.status]}  ${r.label.padEnd(17)} ${r.detail}`);
  const failed = results.filter((r) => r.status === 'fail');
  console.log(failed.length ? `\nTo fix: ${failed.map((r) => r.label).join(', ')}.` : '\nEverything that is set up works.');
  process.exit(failed.length ? 1 : 0);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
