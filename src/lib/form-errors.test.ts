import * as z from 'zod';
import { expect, it } from 'vitest';
import { fieldErrors } from './form-errors.js';

it('keys the first message by dotted path and calls type errors invalid', () => {
	const schema = z.object({
		name: z.string().min(2, 'min2').max(3, 'max3'),
		items: z.array(z.object({ title: z.string().min(1, 'required') }))
	});
	const result = schema.safeParse({ name: 'x', items: [{ title: 'ok' }, { title: '' }, null] });
	expect(result.success).toBe(false);
	expect(fieldErrors(result.error!)).toEqual({
		name: 'min2',
		'items.1.title': 'required',
		'items.2': 'invalid'
	});
});

it('calls an enum mismatch invalid too', () => {
	const result = z.object({ mode: z.enum(['A', 'B']) }).safeParse({ mode: 'C' });
	expect(fieldErrors(result.error!)).toEqual({ mode: 'invalid' });
});
