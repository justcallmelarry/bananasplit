import * as z from 'zod';
import { expect, it } from 'vitest';
import './zod-config.js';

it('turns zod’s eval probe off, so the CSP is never asked about it', () => {
	expect(z.config().jitless).toBe(true);
});
