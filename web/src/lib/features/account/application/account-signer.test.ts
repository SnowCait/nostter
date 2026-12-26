import { describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import { nip57, type EventTemplate } from 'nostr-tools';
import type { Signer } from '$lib/nostr/signing/signer';
import { createViaTag } from '$lib/author/Via';
import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';
import { createAccountSigner } from './account-signer';

vi.mock('$lib/platform/storage/persisted-store', () => ({
	persistedStore: (_key: string, initial: object) => ({ ...writable(initial), reset: vi.fn() })
}));

function makeSigner(): Signer {
	return {
		getPublicKey: vi.fn(async () => 'pubkey'),
		signEvent: vi.fn(async (event) => ({ ...event, pubkey: 'pubkey', id: 'id', sig: 'sig' }))
	};
}

describe('account signer', () => {
	it('defaults to enabled and replaces all client tags while preserving the event and other tags', async () => {
		const raw = makeSigner();
		const signer = createAccountSigner(raw, 'default-account');
		const event: EventTemplate = {
			kind: 30000,
			content: 'content',
			created_at: 42,
			tags: [
				['d', 'list'],
				['client', 'other'],
				['p', 'person'],
				['client', 'old']
			]
		};
		await signer.signEvent(event);
		expect(raw.signEvent).toHaveBeenCalledWith({
			...event,
			tags: [['d', 'list'], ['p', 'person'], createViaTag()]
		});
		expect(event.tags).toEqual([
			['d', 'list'],
			['client', 'other'],
			['p', 'person'],
			['client', 'old']
		]);
	});

	it('uses independent live account settings for event updates and authentication', async () => {
		const aliceRaw = makeSigner();
		const bobRaw = makeSigner();
		const alice = createAccountSigner(aliceRaw, 'alice-via-test');
		const bob = createAccountSigner(bobRaw, 'bob-via-test');
		getAccountLocalPreferences('alice-via-test').update((p) => ({
			...p,
			shareAppInformation: false
		}));
		const tags = [
			['client', 'other'],
			['relay', 'wss://example.com'],
			['challenge', 'challenge']
		];
		const event: EventTemplate = { kind: 22242, content: '', created_at: 1, tags };
		await alice.signEvent(event);
		await bob.signEvent(event);
		await alice.signEvent({ ...event, kind: 30000 });
		expect(aliceRaw.signEvent).toHaveBeenLastCalledWith({
			...event,
			kind: 30000,
			tags: tags.slice(1)
		});
		expect(aliceRaw.signEvent).toHaveBeenCalledWith({ ...event, tags: tags.slice(1) });
		expect(bobRaw.signEvent).toHaveBeenCalledWith({
			...event,
			tags: [...tags.slice(1), createViaTag()]
		});
		getAccountLocalPreferences('alice-via-test').update((p) => ({
			...p,
			shareAppInformation: true
		}));
		await alice.signEvent({ ...event, kind: 10002 });
		expect(aliceRaw.signEvent).toHaveBeenLastCalledWith({
			...event,
			kind: 10002,
			tags: [...tags.slice(1), createViaTag()]
		});
	});

	it('includes via in a zap request while preserving its payment tags', async () => {
		const raw = makeSigner();
		const signer = createAccountSigner(raw, 'zap-account');
		const request = nip57.makeZapRequest({
			pubkey: 'a'.repeat(64),
			amount: 1000,
			relays: ['wss://example.com'],
			comment: 'thanks'
		});
		await signer.signEvent(request);
		expect(raw.signEvent).toHaveBeenCalledWith({
			...request,
			tags: [...request.tags, createViaTag()]
		});
	});
});
