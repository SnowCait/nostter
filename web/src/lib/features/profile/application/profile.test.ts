import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import type { Event } from 'nostr-tools';

const { auth, send, cacheAccountEvent, storeMetadata } = vi.hoisted(() => ({
	auth: { pubkey: 'a'.repeat(64), signer: { signEvent: vi.fn() } },
	send: vi.fn(),
	cacheAccountEvent: vi.fn(),
	storeMetadata: vi.fn()
}));

vi.mock('$lib/auth.svelte', () => ({ auth }));
vi.mock('$lib/timelines/MainTimeline', () => ({ rxNostr: { send } }));
vi.mock('$lib/cache/Events', () => ({ cacheAccountEvent, storeMetadata }));

import { profileState, saveProfile } from './profile.svelte';

function event(id: string, created_at: number, pubkey = auth.pubkey): Event {
	return {
		id: id.repeat(64),
		pubkey,
		created_at,
		kind: 0,
		tags: [],
		content: JSON.stringify({ name: id }),
		sig: 'f'.repeat(128)
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	profileState.profile = { name: 'old' };
	profileState.event = event('a', 1);
	profileState.remoteRevision = 0;
});

describe('profile events', () => {
	it('applies newer account events and ignores older, identical, and other-user events', () => {
		const latest = event('b', 3);
		profileState.applyEvent(latest, true);
		expect(profileState.event).toBe(latest);
		expect(profileState.profile).toEqual({ name: 'b' });
		expect(profileState.remoteRevision).toBe(1);

		profileState.applyEvent(event('c', 2), true);
		profileState.applyEvent(latest, true);
		profileState.applyEvent(event('d', 4, 'd'.repeat(64)), true);
		expect(profileState.event).toBe(latest);
		expect(profileState.profile).toEqual({ name: 'b' });
		expect(profileState.remoteRevision).toBe(1);
	});

	it('keeps the last profile and event together if received JSON is invalid', () => {
		const invalid = { ...event('b', 2), content: '{' };
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			profileState.applyEvent(invalid, true);
			expect(profileState.event).toEqual(event('a', 1));
			expect(profileState.profile).toEqual({ name: 'old' });
			expect(profileState.remoteRevision).toBe(0);
		} finally {
			warn.mockRestore();
		}
	});

	it.each(['null', '[]', '"text"', '42', 'true', 'false'])(
		'ignores non-object metadata %s',
		(content) => {
			const invalid = { ...event('b', 2), content };
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
			try {
				profileState.applyEvent(invalid, true);
				expect(profileState.event).toEqual(event('a', 1));
				expect(profileState.profile).toEqual({ name: 'old' });
				expect(profileState.remoteRevision).toBe(0);
			} finally {
				warn.mockRestore();
			}
		}
	);

	it('preserves empty strings and unknown nested fields in valid metadata', () => {
		const latest = { ...event('b', 2), content: '{"name":"","custom":{"values":[1,true]}}' };
		profileState.applyEvent(latest, true);
		expect(profileState.profile).toEqual({ name: '', custom: { values: [1, true] } });
		expect(profileState.event).toBe(latest);
		expect(profileState.remoteRevision).toBe(1);
	});

	it('does not classify a local event echoed before its acknowledgement as remote', async () => {
		const signed = event('b', 2);
		const acknowledgements = new Subject<{ ok: boolean }>();
		auth.signer.signEvent.mockResolvedValue(signed);
		send.mockReturnValue(acknowledgements);
		cacheAccountEvent.mockResolvedValue(true);

		const saving = saveProfile({ name: 'b' }, auth.pubkey);
		await vi.waitFor(() => expect(send).toHaveBeenCalled());
		profileState.applyEvent(signed, true);
		expect(profileState.profile).toEqual({ name: 'b' });
		expect(profileState.remoteRevision).toBe(0);
		acknowledgements.next({ ok: true });
		await saving;
		expect(profileState.event).toBe(signed);
		expect(profileState.remoteRevision).toBe(0);
	});
});
