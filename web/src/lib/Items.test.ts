import { describe, expect, it, vi } from 'vitest';
import { Metadata } from './Items';

describe('Metadata.normalizedNip05', () => {
	it.each([
		['Alice@Example.com', 'Alice@Example.com'],
		['alice@example.com', 'alice@example.com'],
		['_@Example.com', 'Example.com'],
		['Example.com', 'Example.com']
	])('returns %s as %s', (nip05, expected) => {
		const metadata = new Metadata({
			id: 'a'.repeat(64),
			pubkey: 'b'.repeat(64),
			kind: 0,
			created_at: 0,
			tags: [],
			content: JSON.stringify({ nip05 }),
			sig: ''
		});

		expect(metadata.normalizedNip05).toBe(expected);
	});
});

describe('Metadata content', () => {
	it.each(['{', 'null', '[]', '"text"', '42', 'true', 'false'])(
		'keeps the original event for invalid content %s',
		(content) => {
			const event = {
				id: 'a'.repeat(64),
				pubkey: 'b'.repeat(64),
				kind: 0,
				created_at: 1,
				tags: [],
				content,
				sig: ''
			};
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
			try {
				const metadata = new Metadata(event);
				expect(metadata.event).toBe(event);
				expect(metadata.event.content).toBe(content);
				expect(metadata.content).toBeUndefined();
			} finally {
				warn.mockRestore();
			}
		}
	);

	it('accepts a valid empty metadata object', () => {
		const metadata = new Metadata({
			id: 'a'.repeat(64),
			pubkey: 'b'.repeat(64),
			kind: 0,
			created_at: 1,
			tags: [],
			content: '{}',
			sig: ''
		});

		expect(metadata.content).toEqual({});
	});
});
