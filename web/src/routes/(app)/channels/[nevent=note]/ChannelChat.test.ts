import { describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools';
import { matchFilter } from 'nostr-tools/filter';
import { sortEvents } from 'nostr-tools/core';
import { evalFilters, type RxReq } from 'rx-nostr';
import { EMPTY, mergeMap, of, Subject } from 'rxjs';

const { use } = vi.hoisted(() => ({ use: vi.fn() }));
vi.mock('$lib/timelines/MainTimeline', () => ({
	rxNostr: { use },
	tie: (source: unknown) => source,
	referencesReqEmit: vi.fn()
}));
vi.mock('$lib/relay-client', () => ({ rxNostr: { use } }));
import { ChannelChat } from './ChannelChat.svelte';

const channelId = 'a'.repeat(64);

function channelEvent(kind: number, relays: string[]): Event {
	return {
		id: 'a'.repeat(64),
		pubkey: 'b'.repeat(64),
		created_at: 1,
		kind,
		content: JSON.stringify({ relays }),
		tags: [],
		sig: ''
	};
}

describe('channel relay discovery', () => {
	it('excludes private pointer and metadata relays while retaining default read relays', async () => {
		use.mockReturnValue(EMPTY);
		const chat = new ChannelChat(
			'a'.repeat(64),
			['wss://127.0.0.1/', 'wss://pointer.example/'],
			channelEvent(40, ['wss://[fe80::1]/', 'wss://creation.example/']),
			channelEvent(41, ['wss://relay.local/', 'wss://metadata.example/'])
		);
		await chat.start();
		for (const [, options] of use.mock.calls) {
			expect(options).toEqual({
				on: {
					defaultReadRelays: true,
					relays: [
						'wss://pointer.example/',
						'wss://creation.example/',
						'wss://metadata.example/'
					]
				}
			});
		}
		expect(use).toHaveBeenCalled();
		chat.dispose();
	});
});

function message(id: number, created_at: number): Event {
	return {
		...channelEvent(42, []),
		id: id.toString(16).padStart(64, '0'),
		created_at,
		tags: [['e', channelId]]
	};
}

function mockRelays(...relays: Event[][]): void {
	use.mockImplementation((req: RxReq) => {
		if (req.strategy === 'forward') {
			return EMPTY;
		}
		return req.getReqPacketObservable().pipe(
			mergeMap(({ filters }) =>
				relays.flatMap((events, index) =>
					evalFilters(filters).flatMap((filter) =>
						sortEvents(events.filter((event) => matchFilter(filter, event)))
							.slice(0, filter.limit ?? events.length)
							.map((event) => ({ event, from: `wss://relay${index}.example/` }))
					)
				)
			)
		);
	});
}

describe('channel history pagination', () => {
	it('loads the newest 25 unique events across relays before advancing to older history', async () => {
		const newer = Array.from({ length: 26 }, (_, i) => message(i + 1, 1000 + i));
		const older = message(27, 100);
		mockRelays(newer, [older, newer[25]]);

		const chat = new ChannelChat(channelId, []);
		await chat.start();
		expect(chat.messages).toEqual(newer.slice(1));
		expect(chat.reachedStart).toBe(false);

		await chat.loadOlder();
		expect(chat.messages).toEqual([older, ...newer]);

		await chat.loadOlder();
		expect(chat.reachedStart).toBe(true);
		expect(chat.messages).toEqual([older, ...newer]);
		chat.dispose();
	});

	it('displays recent messages before history completes and merges history in time order', async () => {
		const now = Math.floor(Date.now() / 1000);
		const recent = message(1, now - 600);
		const newer = message(2, now - 100);
		const history = new Subject<{ event: Event; from: string }>();
		use.mockImplementation((req: RxReq) => {
			if (req.strategy === 'forward') {
				return EMPTY;
			}
			return req.getReqPacketObservable().pipe(
				mergeMap(({ filters }) => {
					if (!filters.some((filter) => filter.kinds?.includes(42))) {
						return EMPTY;
					}
					if (filters.some((filter) => filter.limit !== undefined)) {
						return history;
					}
					return of({ event: recent, from: 'wss://relay.example/' });
				})
			);
		});

		const chat = new ChannelChat(channelId, []);
		const loading = chat.start();
		expect(chat.messages).toEqual([recent]);
		expect(chat.loading).toBe(true);

		history.next({ event: newer, from: 'wss://relay.example/' });
		history.complete();
		await loading;
		expect(chat.messages).toEqual([recent, newer]);
		expect(chat.loading).toBe(false);
		chat.dispose();
	});

	it('continues through a full page sharing the same timestamp without skipping older events', async () => {
		const sameSecond = Array.from({ length: 26 }, (_, i) => message(i + 1, 2000));
		const older = message(27, 100);
		mockRelays([...sameSecond, older]);

		const chat = new ChannelChat(channelId, []);
		await chat.start();
		expect(chat.messages).toHaveLength(25);

		await chat.loadOlder();
		expect(chat.messages).toHaveLength(27);
		expect(chat.messages[0]).toEqual(older);
		expect(new Set(chat.messages.slice(1))).toEqual(new Set(sameSecond));

		await chat.loadOlder();
		expect(chat.reachedStart).toBe(true);
		chat.dispose();
	});
});
