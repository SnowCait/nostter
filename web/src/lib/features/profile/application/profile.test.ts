import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { get } from 'svelte/store';
import type { Event } from 'nostr-tools';
import { auth } from '$lib/auth.svelte';
import { metadataStore, storeMetadata, followeeEventCache } from '$lib/cache/Events';
import { rxNostr } from '$lib/relay-client';
import { db } from '$lib/cache/db';
import {
	loadProfileMetadata,
	profileState,
	saveProfile,
	storeRemoteMetadata
} from './profile.svelte';
import { metadataRelays } from '$lib/Constants';

const pubkey = 'a'.repeat(64);

function event(
	id: string,
	created_at: number,
	author = pubkey,
	content = JSON.stringify({ name: id }),
	tags: string[][] = []
): Event {
	return {
		id: id.repeat(64),
		pubkey: author,
		created_at,
		kind: 0,
		tags,
		content,
		sig: 'f'.repeat(128)
	};
}

const signer = {
	getPublicKey: vi.fn(async () => pubkey),
	signEvent: vi.fn(async () => event('b', 2))
};

beforeEach(() => {
	vi.restoreAllMocks();
	vi.clearAllMocks();
	signer.signEvent.mockResolvedValue(event('b', 2));
	auth.establish({
		pubkey,
		followingPubkeys: [],
		loginMethod: 'nsec',
		signer
	});
	metadataStore.set(new Map());
	profileState.remoteRevision = 0;
	vi.spyOn(followeeEventCache, 'put').mockResolvedValue(undefined);
});

afterEach(() => {
	auth.reset();
	vi.restoreAllMocks();
});

afterAll(async () => {
	await db.delete();
});

describe('profile metadata updates', () => {
	it('counts only newly accepted latest metadata for the active account', () => {
		storeMetadata(event('a', 1));
		const latest = event('b', 3);
		storeRemoteMetadata(latest);
		expect(get(metadataStore).get(pubkey)?.event).toBe(latest);
		expect(profileState.remoteRevision).toBe(1);

		storeRemoteMetadata(event('c', 2));
		storeRemoteMetadata(latest);
		storeRemoteMetadata(event('d', 4, 'd'.repeat(64)));
		expect(get(metadataStore).get(pubkey)?.event).toBe(latest);
		expect(profileState.remoteRevision).toBe(1);
	});

	it('accepts newest malformed metadata as the canonical external update', () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		storeMetadata(event('a', 1));
		const latest = event('b', 2, pubkey, '{');

		storeRemoteMetadata(latest);

		const metadata = get(metadataStore).get(pubkey);
		expect(metadata?.event).toBe(latest);
		expect(metadata?.content).toBeUndefined();
		expect(profileState.remoteRevision).toBe(1);
	});

	it('preserves empty strings and unknown nested fields in valid metadata', () => {
		storeMetadata(event('a', 1));
		const latest = event('b', 2, pubkey, '{"name":"","custom":{"values":[1,true]}}');

		storeRemoteMetadata(latest);

		expect(get(metadataStore).get(pubkey)?.content).toEqual({
			name: '',
			custom: { values: [1, true] }
		});
		expect(profileState.remoteRevision).toBe(1);
	});

	it('retains the latest tags and ignores the account event echoed before acknowledgement', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const original = event('a', 1, pubkey, '{', [['client', 'preserve']]);
		storeMetadata(original);
		const signed = event('b', 2);
		const acknowledgements = new Subject<{ ok: boolean }>();
		signer.signEvent.mockResolvedValue(signed);
		vi.spyOn(rxNostr, 'send').mockReturnValue(acknowledgements as never);

		const saving = saveProfile({ name: 'b' }, pubkey);
		await vi.waitFor(() => expect(rxNostr.send).toHaveBeenCalled());
		expect(signer.signEvent).toHaveBeenCalledWith(
			expect.objectContaining({ tags: original.tags })
		);
		storeRemoteMetadata(signed);
		expect(profileState.remoteRevision).toBe(0);
		acknowledgements.next({ ok: true });
		await saving;
		expect(get(metadataStore).get(pubkey)?.event).toBe(signed);
		expect(profileState.remoteRevision).toBe(0);
	});
});

describe('profile page metadata', () => {
	it('reuses cached metadata without issuing a relay request', () => {
		const cached = event('a', 2);
		storeMetadata(cached);
		const use = vi.spyOn(rxNostr, 'use');

		loadProfileMetadata(pubkey, ['wss://hint.example/']);

		expect(use).not.toHaveBeenCalled();
		expect(get(metadataStore).get(pubkey)?.event).toBe(cached);
	});

	it('uses metadata included in a direct page response without requesting it again', () => {
		const stored = event('a', 1);
		const use = vi.spyOn(rxNostr, 'use');

		loadProfileMetadata(pubkey, [], stored);

		expect(use).not.toHaveBeenCalled();
		expect(get(metadataStore).get(pubkey)?.event).toBe(stored);
	});

	it('requests missing metadata using relay hints and stops listening when the page changes', () => {
		const packets = new Subject<{ event: Event; from: string }>();
		const use = vi.spyOn(rxNostr, 'use').mockReturnValue(packets as never);
		const hint = 'wss://hint.example/';

		const subscription = loadProfileMetadata(pubkey, [hint]);
		expect(use).toHaveBeenCalledOnce();
		expect(use.mock.calls[0][1]).toEqual({
			on: { defaultReadRelays: true, relays: [...metadataRelays, hint] }
		});

		const received = event('a', 1);
		packets.next({ event: received, from: hint });
		expect(get(metadataStore).get(pubkey)?.event).toBe(received);
		subscription?.unsubscribe();
		packets.next({ event: event('b', 2), from: hint });
		expect(get(metadataStore).get(pubkey)?.event).toBe(received);
	});
});
