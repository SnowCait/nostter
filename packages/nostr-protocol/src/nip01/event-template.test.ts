import { expect, it } from 'vitest';
import { validateEventTemplate } from '../index.js';

const template = { kind: 1, content: '', created_at: 0, tags: [['p', 'key'], []] };

it('accepts an event template with or without extra fields', () => {
	expect(validateEventTemplate(template)).toBe(true);
	expect(validateEventTemplate({ ...template, pubkey: false, id: 'unused' })).toBe(true);
});

it.each([
	null,
	{},
	{ ...template, kind: '1' },
	{ ...template, content: null },
	{ ...template, created_at: '0' },
	{ ...template, tags: {} },
	{ ...template, tags: ['p'] },
	{ ...template, tags: [['p', 1]] },
	{ ...template, tags: [new Array(1)] }
])('rejects an invalid event template %#', (event) => {
	expect(validateEventTemplate(event)).toBe(false);
});
