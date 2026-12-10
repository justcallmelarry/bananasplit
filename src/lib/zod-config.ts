import * as z from 'zod';

// Zod probes for `new Function` to compile validators and falls back when it throws. The app's
// Content-Security-Policy forbids eval, and the probe would be reported as a violation on every
// page load. Import this before any module that builds a schema.
z.config({ jitless: true });
