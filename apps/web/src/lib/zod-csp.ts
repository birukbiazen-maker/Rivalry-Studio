import { z } from 'zod';

/**
 * Zod 4 compiles object parsers with `new Function` unless told not to, and
 * probes whether eval is allowed. Our CSP forbids eval, so the probe would
 * report a violation. The root layout sets this in an inline script before any
 * bundle runs (the probe happens on first use, in whichever chunk loads first);
 * this keeps the setting for code paths that load Zod without that script, such
 * as tests. Interpreted parsing is fast enough for forms in the browser.
 */
z.config({ jitless: true });
