import { beforeEach, describe, it, expect, vi } from 'vitest';
import { finalizeEvent, nip19 } from 'nostr-tools';
import { get } from 'svelte/store';
import { eventItemStore } from './cache/Events';
import {
	buildSearchQuery,
	decodeToPubkey,
	extractDateInputs,
	parseSearchQuery,
	Search
} from './Search';
import { searchRelays } from './Constants';
import { fetchEvents } from './nostr/relay/event-operations';

vi.mock('./nostr/relay/event-operations', async (importOriginal) => ({
	...(await importOriginal<typeof import('./nostr/relay/event-operations')>()),
	fetchEvents: vi.fn()
}));

const hex = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const npub = nip19.npubEncode(hex);
const nprofile = nip19.nprofileEncode({ pubkey: hex, relays: ['wss://relay.example'] });

describe('Search.fetch relay selection', () => {
	beforeEach(() => {
		vi.mocked(fetchEvents).mockReset().mockResolvedValue([]);
	});

	it('uses default read relays for ordinary searches', async () => {
		const filter = { kinds: [1] };
		await new Search().fetch(filter);
		expect(fetchEvents).toHaveBeenCalledExactlyOnceWith([filter], { defaultReadRelays: true });
	});

	it('stores fetched posts for reuse by event ID', async () => {
		const event = finalizeEvent(
			{ kind: 1, created_at: 1, tags: [], content: 'A search result' },
			new Uint8Array(32).fill(7)
		);
		eventItemStore.update((items) => {
			items.delete(event.id);
			return items;
		});
		vi.mocked(fetchEvents).mockResolvedValue([event]);

		const results = await new Search().fetch({ kinds: [1] });

		expect(results.map((item) => item.event)).toEqual([event]);
		expect(get(eventItemStore).get(event.id)?.event).toEqual(event);
	});

	it('keeps keyword searches on the search relays', async () => {
		const filter = { search: 'hello' };
		await new Search().fetch(filter);
		expect(fetchEvents).toHaveBeenCalledExactlyOnceWith([filter], { relays: searchRelays });
	});
});

describe('decodeToPubkey', () => {
	it('decodes npub', () => {
		expect(decodeToPubkey(npub)).toBe(hex);
	});
	it('decodes nprofile to its pubkey', () => {
		expect(decodeToPubkey(nprofile)).toBe(hex);
	});
	it('returns undefined for invalid input', () => {
		expect(decodeToPubkey('not-a-key')).toBeUndefined();
	});
});

describe('parseSearchQuery', () => {
	it('parses npub in from/to', () => {
		const { fromPubkeys, toPubkeys } = parseSearchQuery(`from:${npub} to:${npub}`);
		expect(fromPubkeys).toStrictEqual([hex]);
		expect(toPubkeys).toStrictEqual([hex]);
	});
	it('parses nprofile in from', () => {
		const { fromPubkeys } = parseSearchQuery(`from:${nprofile}`);
		expect(fromPubkeys).toStrictEqual([hex]);
	});
	it('uses since at 0:00 and until at the next day 0:00', () => {
		const { since, until } = parseSearchQuery('since:2025-01-01 until:2025-06-06');
		// until covers the whole specified day, so it is exactly one day after since's start unit.
		const startOf = (date: string) =>
			Math.floor(new Date(date).getTime() / 1000) + new Date(date).getTimezoneOffset() * 60;
		expect(since).toBe(startOf('2025-01-01'));
		expect(until).toBe(startOf('2025-06-06') + 24 * 60 * 60);
	});
	it('extracts kinds, hashtags and keyword', () => {
		const { kinds, hashtags, keyword } = parseSearchQuery('kind:1 kind:6 #nostr hello world');
		expect(kinds).toStrictEqual([1, 6]);
		expect(hashtags).toStrictEqual(['nostr']);
		expect(keyword).toBe('hello world');
	});
});

describe('extractDateInputs', () => {
	it('extracts raw since/until date strings', () => {
		expect(extractDateInputs('since:2025-01-01 until:2025-06-06')).toStrictEqual({
			sinceDate: '2025-01-01',
			untilDate: '2025-06-06'
		});
	});
	it('returns undefined when absent', () => {
		expect(extractDateInputs('hello')).toStrictEqual({
			sinceDate: undefined,
			untilDate: undefined
		});
	});
});

describe('buildSearchQuery', () => {
	it('builds tokens from structured parts', () => {
		const q = buildSearchQuery({
			kinds: [1, 6],
			fromPubkeys: [hex],
			toPubkeys: [hex],
			sinceDate: '2025-01-01',
			untilDate: '2025-06-06',
			keyword: '#nostr hello'
		});
		expect(q).toBe(
			`from:${npub} to:${npub} kind:1 kind:6 since:2025-01-01 until:2025-06-06 #nostr hello`
		);
	});

	it('round-trips dates and pubkeys through parseSearchQuery', () => {
		const original = `from:${npub} kind:1 since:2025-01-01 until:2025-06-06 #nostr bitcoin`;
		const { fromPubkeys, kinds, hashtags, keyword } = parseSearchQuery(original);
		const { sinceDate, untilDate } = extractDateInputs(original);
		const rebuilt = buildSearchQuery({
			fromPubkeys,
			kinds,
			sinceDate,
			untilDate,
			keyword: [keyword, ...hashtags.map((h) => `#${h}`)].join(' ').trim()
		});
		// Parsing the rebuilt query yields the same structured values.
		const reparsed = parseSearchQuery(rebuilt);
		expect(reparsed.fromPubkeys).toStrictEqual(fromPubkeys);
		expect(reparsed.kinds).toStrictEqual(kinds);
		expect(reparsed.hashtags).toStrictEqual(hashtags);
		expect(reparsed.keyword).toBe(keyword);
		expect(extractDateInputs(rebuilt)).toStrictEqual({
			sinceDate: '2025-01-01',
			untilDate: '2025-06-06'
		});
	});

	it('normalizes nprofile input to npub on rebuild', () => {
		const { fromPubkeys } = parseSearchQuery(`from:${nprofile}`);
		expect(buildSearchQuery({ fromPubkeys })).toBe(`from:${npub}`);
	});

	it('skips invalid kinds', () => {
		expect(buildSearchQuery({ kinds: [1, NaN, -1] })).toBe('kind:1');
	});
});
