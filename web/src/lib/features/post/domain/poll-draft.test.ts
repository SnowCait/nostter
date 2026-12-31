import { describe, expect, it } from 'vitest';
import { getPollTags, type PollDraft } from './poll-draft';

const now = 1800000000;
const endsAt = new Date((now + 3600) * 1000).toISOString();
const draft: PollDraft = {
	options: [' First ', 'Second', 'Second'],
	relays: 'wss://relay.example.org/\nwss://relay.example.net/\nwss://relay.example.org/',
	type: 'multiplechoice',
	endsAt
};

describe('poll draft', () => {
	it('creates NIP-88 tags with distinct option IDs, response relays, type and Unix seconds', () => {
		expect(getPollTags(draft, now)).toEqual([
			['option', '1', 'First'],
			['option', '2', 'Second'],
			['option', '3', 'Second'],
			['relay', 'wss://relay.example.org/'],
			['relay', 'wss://relay.example.net/'],
			['polltype', 'multiplechoice'],
			['endsAt', '1800003600']
		]);
	});

	it.each<Partial<PollDraft>>([
		{ options: ['one'] },
		{ options: ['one', ' '] },
		{ relays: '' },
		{ relays: 'https://example.org/' },
		{ relays: 'wss://localhost/' },
		{ endsAt: '' },
		{ endsAt: new Date(now * 1000).toISOString() }
	])('rejects incomplete or unusable poll drafts: %j', (patch) => {
		expect(getPollTags({ ...draft, ...patch }, now)).toBeUndefined();
	});
});
