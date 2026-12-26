import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Metadata, alternativeName } from '$lib/Items';

const { getPrivateNickname } = vi.hoisted(() => ({ getPrivateNickname: vi.fn() }));
vi.mock('$lib/features/private-nicknames/application/private-nicknames.svelte', () => ({
	getPrivateNickname
}));

import { resolveProfileDisplayName } from './profile-display-name';

const pubkey = 'a'.repeat(64);
const tags = [['emoji', 'paw', 'https://example.com/paw.png']];
const profile = (displayName: string) =>
	new Metadata({
		id: 'b'.repeat(64),
		pubkey,
		kind: 0,
		created_at: 1,
		tags,
		content: JSON.stringify({ display_name: displayName }),
		sig: 'c'.repeat(128)
	});

beforeEach(() => getPrivateNickname.mockReset());

describe('resolveProfileDisplayName', () => {
	it('uses the first nonempty line and preserves emoji tags', () => {
		expect(resolveProfileDisplayName(pubkey, profile('Name :paw:'))).toEqual({
			text: 'Name :paw:',
			tags
		});
		expect(resolveProfileDisplayName(pubkey, profile(' \r\n\nFirst :paw:\rSecond'))).toEqual({
			text: 'First :paw:',
			tags
		});
		expect(resolveProfileDisplayName(pubkey, profile('\n \n'))).toEqual({ text: '', tags });
	});

	it('keeps the complete display name when multiline is enabled', () => {
		const name = '\nFirst :paw:\nSecond';
		expect(resolveProfileDisplayName(pubkey, profile(name), { multiline: true })).toEqual({
			text: name,
			tags
		});
	});

	it('prioritizes private nicknames and applies the same line rules', () => {
		const nickname = '\nPrivate name\nSecond line';
		getPrivateNickname.mockReturnValue(nickname);
		expect(resolveProfileDisplayName(pubkey, profile('Public name'))).toEqual({
			text: 'Private name'
		});
		expect(
			resolveProfileDisplayName(pubkey, profile('Public name'), { multiline: true })
		).toEqual({
			text: nickname
		});
	});

	it('preserves the existing fallback for profiles without metadata', () => {
		expect(resolveProfileDisplayName(pubkey, undefined)).toEqual({
			text: alternativeName(pubkey)
		});
	});

	it('uses the requested fallback only when a name is unavailable', () => {
		const options = { fallback: '\nUnknown\nAnother line' };
		expect(resolveProfileDisplayName(pubkey, undefined, options).text).toBe('Unknown');
		expect(resolveProfileDisplayName(pubkey, profile(''), options).text).toBe('Unknown');
		expect(resolveProfileDisplayName(pubkey, profile('Known'), options).text).toBe('Known');
		expect(
			resolveProfileDisplayName(pubkey, undefined, { ...options, multiline: true }).text
		).toBe(options.fallback);
	});

	it.each([
		[{ display_name: 123, name: 'Valid name\nSecond line' }, 'Valid name'],
		[{ display_name: {}, name: ['invalid'], nip05: '_@example.com' }, 'example.com'],
		[{ display_name: ['invalid'], name: true }, 'Unknown'],
		[{ display_name: '', name: 'Valid name' }, 'Valid name'],
		[{ display_name: '\n ', name: 'Ignored' }, '']
	])(
		'skips non-string profile names and preserves the existing priority',
		(content, expected) => {
			const metadata = new Metadata({
				...profile('').event,
				content: JSON.stringify(content)
			});
			expect(resolveProfileDisplayName(pubkey, metadata, { fallback: 'Unknown' }).text).toBe(
				expected
			);
			if (expected === 'Unknown') {
				expect(resolveProfileDisplayName(pubkey, metadata).text).toBe(
					alternativeName(pubkey)
				);
			}
		}
	);
});
