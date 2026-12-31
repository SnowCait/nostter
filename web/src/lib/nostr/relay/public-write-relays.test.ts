import { describe, expect, it, vi } from 'vitest';
import { getPublicWriteRelaysWithoutKnownRestrictions } from './public-write-relays';

const { getDefaultRelays, get } = vi.hoisted(() => ({
	getDefaultRelays: vi.fn(),
	get: vi.fn()
}));

vi.mock('$lib/relay-client', () => ({ rxNostr: { getDefaultRelays } }));
vi.mock('rx-nostr', () => ({ Nip11Registry: { get } }));

describe('public write relays without known restrictions', () => {
	const info = {
		'wss://unrestricted.example/': { limitation: { min_pow_difficulty: 0 } },
		'wss://unknown-limits.example/': {},
		'wss://restricted.example/': { limitation: { restricted_writes: true } },
		'wss://paid.example/': { limitation: { payment_required: true } },
		'wss://authenticated.example/': { limitation: { auth_required: true } },
		'wss://pow.example/': { limitation: { min_pow_difficulty: 1 } }
	};

	function mockRelays(urls: string[]) {
		getDefaultRelays.mockReturnValue(Object.fromEntries(urls.map((url) => [url, {}])));
		get.mockImplementation((url: keyof typeof info) => info[url]);
	}

	it('keeps public write relays with no known restriction and excludes restricted ones', () => {
		mockRelays([...Object.keys(info), 'wss://unknown.example/', 'ws://localhost/']);
		expect(getPublicWriteRelaysWithoutKnownRestrictions()).toEqual([
			'wss://unrestricted.example/',
			'wss://unknown-limits.example/',
			'wss://unknown.example/'
		]);
		expect(getDefaultRelays).toHaveBeenCalledWith({ filter: 'write-all' });
	});

	it('returns no response candidates if every write relay is unsuitable', () => {
		mockRelays(['wss://authenticated.example/', 'ws://localhost/']);
		expect(getPublicWriteRelaysWithoutKnownRestrictions()).toEqual([]);
	});
});
