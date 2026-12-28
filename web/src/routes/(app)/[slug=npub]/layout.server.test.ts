import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { load } from './+layout.server';
import { metadataStore } from '$lib/cache/Events';
import { fetchMetadata } from '$lib/Api';
import { nip19, type Event } from 'nostr-tools';

vi.mock('$lib/Api', () => ({ fetchMetadata: vi.fn() }));

const pubkey = 'a'.repeat(64);
const relay = 'wss://relay.example/';
const metadata: Event = {
	id: 'b'.repeat(64),
	pubkey,
	created_at: 1,
	kind: 0,
	tags: [],
	content: JSON.stringify({
		name: 'Alice',
		about: 'Hello\nworld',
		picture: 'https://example.com/avatar'
	}),
	sig: 'c'.repeat(128)
};
const get = vi.fn();

function loadEvent(isDataRequest: boolean) {
	return {
		params: { slug: nip19.nprofileEncode({ pubkey, relays: [relay] }) },
		platform: { env: { RESTRICTION: { get } } },
		isDataRequest
	} as unknown as Parameters<typeof load>[0];
}

beforeEach(() => {
	vi.clearAllMocks();
	get.mockResolvedValue(null);
	metadataStore.set(new Map());
	vi.mocked(fetchMetadata).mockResolvedValue(metadata);
});

it('does not fetch metadata from the API during client navigation', async () => {
	const data = await load(loadEvent(true));

	expect(get).toHaveBeenCalledWith(pubkey, 'json');
	expect(data).toMatchObject({ pubkey, relays: [relay], metadataEvent: undefined });
	expect(fetchMetadata).not.toHaveBeenCalled();
});

it('fetches metadata for direct requests and preserves profile Open Graph data', async () => {
	const data = await load(loadEvent(false));

	expect(fetchMetadata).toHaveBeenCalledWith(pubkey, [relay]);
	expect(data).toMatchObject({
		metadataEvent: metadata,
		title: 'nostter - Alice',
		description: 'Hello world',
		image: 'https://example.com/avatar'
	});
});

it('enforces restrictions during client navigation', async () => {
	get.mockResolvedValue({ status: 403, statusText: 'Forbidden' });

	await expect(load(loadEvent(true))).rejects.toMatchObject({ status: 403 });
	expect(fetchMetadata).not.toHaveBeenCalled();
});
