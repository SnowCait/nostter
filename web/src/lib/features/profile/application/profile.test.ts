import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { get } from 'svelte/store';
import type { Event } from 'nostr-tools';

const { auth, send, cacheAccountEvent } = vi.hoisted(() => ({
	auth: { pubkey: 'a'.repeat(64), signer: { signEvent: vi.fn() } },
	send: vi.fn(),
	cacheAccountEvent: vi.fn()
}));

vi.mock('$lib/auth.svelte', () => ({ auth }));
vi.mock('$lib/timelines/MainTimeline', () => ({ rxNostr: { send } }));
vi.mock('$lib/cache/Events', async () => {
	const { get, writable } = await import('svelte/store');
	const { Metadata } = await import('$lib/Items');
	const { shouldReplaceCurrentEvent } = await import('@nostter/nostr-protocol');
	const metadataStore = writable(new Map());
	const storeMetadata = vi.fn((event: Event) => {
		const current = get(metadataStore);
		if (!shouldReplaceCurrentEvent(event, current.get(event.pubkey)?.event)) {
			return;
		}
		current.set(event.pubkey, new Metadata(event));
		metadataStore.set(current);
	});
	return { metadataStore, storeMetadata, cacheAccountEvent };
});

import { Metadata } from '$lib/Items';
import { metadataStore, storeMetadata } from '$lib/cache/Events';
import { profileState, saveProfile } from './profile.svelte';

function event(
	id: string,
	created_at: number,
	pubkey = auth.pubkey,
	content = JSON.stringify({ name: id }),
	tags: string[][] = []
): Event {
	return {
		id: id.repeat(64),
		pubkey,
		created_at,
		kind: 0,
		tags,
		content,
		sig: 'f'.repeat(128)
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	auth.pubkey = 'a'.repeat(64);
	metadataStore.set(new Map([[auth.pubkey, new Metadata(event('a', 1))]]));
	profileState.remoteRevision = 0;
});

describe('profile metadata updates', () => {
	it('counts only newly accepted latest metadata for the active account', () => {
		const latest = event('b', 3);
		storeMetadata(latest);
		expect(get(metadataStore).get(auth.pubkey)?.event).toBe(latest);
		expect(profileState.remoteRevision).toBe(1);

		storeMetadata(event('c', 2));
		storeMetadata(latest);
		storeMetadata(event('d', 4, 'd'.repeat(64)));
		expect(get(metadataStore).get(auth.pubkey)?.event).toBe(latest);
		expect(profileState.remoteRevision).toBe(1);
	});

	it.each(['{', 'null', '[]', '"text"', '42', 'true', 'false'])(
		'accepts newest metadata with invalid JSON object content %s',
		(content) => {
			const latest = event('b', 2, auth.pubkey, content);
			storeMetadata(latest);
			const metadata = get(metadataStore).get(auth.pubkey);
			expect(metadata?.event).toBe(latest);
			expect(metadata?.content).toBeUndefined();
			expect(profileState.remoteRevision).toBe(1);
		}
	);

	it('preserves empty objects and unknown fields in parsed metadata', () => {
		const latest = event('b', 2, auth.pubkey, '{"name":"","custom":{"values":[1,true]}}');
		storeMetadata(latest);
		expect(get(metadataStore).get(auth.pubkey)?.content).toEqual({
			name: '',
			custom: { values: [1, true] }
		});
	});

	it('uses the latest event tags when saving and ignores its echo before acknowledgement', async () => {
		const original = event('a', 1, auth.pubkey, '{', [['client', 'preserve']]);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		metadataStore.set(new Map([[auth.pubkey, new Metadata(original)]]));
		profileState.remoteRevision = 0;
		const signed = event('b', 2);
		const acknowledgements = new Subject<{ ok: boolean }>();
		auth.signer.signEvent.mockResolvedValue(signed);
		send.mockReturnValue(acknowledgements);
		cacheAccountEvent.mockResolvedValue(true);

		const saving = saveProfile({ name: 'b' }, auth.pubkey);
		await vi.waitFor(() => expect(send).toHaveBeenCalled());
		expect(auth.signer.signEvent).toHaveBeenCalledWith(
			expect.objectContaining({ tags: original.tags })
		);
		storeMetadata(signed);
		expect(profileState.remoteRevision).toBe(0);
		acknowledgements.next({ ok: true });
		await saving;
		expect(get(metadataStore).get(auth.pubkey)?.event).toBe(signed);
		expect(profileState.remoteRevision).toBe(0);
		warn.mockRestore();
	});
});
