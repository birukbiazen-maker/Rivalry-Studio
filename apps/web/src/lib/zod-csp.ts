import { z } from 'zod';

/**
 * Zod 4 compiles object parsers with `new Function` unless told not to, and
 * probes whether eval is allowed. Our CSP forbids eval, so the probe would
 * report a violation on every page. Interpreted parsing is fast enough for
 * forms in the browser; the API keeps the compiled path.
 */
z.config({ jitless: true });
