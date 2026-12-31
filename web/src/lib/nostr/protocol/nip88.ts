import { matchFilter, type Event, type Filter } from 'nostr-tools';
import { sortEvents } from 'nostr-tools/core';
import { PollResponse } from 'nostr-tools/kinds';

export type PollType = 'singlechoice' | 'multiplechoice';

export function pollTags(
	options: string[],
	relays: string[],
	type: PollType,
	endsAt: number
): string[][] {
	return [
		...options.map((label, index) => ['option', String(index + 1), label]),
		...relays.map((relay) => ['relay', relay]),
		['polltype', type],
		['endsAt', String(endsAt)]
	];
}

export function pollResponseFilter(poll: Event): Filter {
	const endsAt = Number(poll.tags.find(([name]) => name === 'endsAt')?.[1]);
	return {
		kinds: [PollResponse],
		'#e': [poll.id],
		...(Number.isSafeInteger(endsAt) && endsAt > 0 ? { until: endsAt } : {})
	};
}

export function countPollResults(poll: Event, responses: Event[]): Map<string, number> {
	const multiple = poll.tags.find(([name]) => name === 'polltype')?.[1] === 'multiplechoice';
	const counts = new Map(
		poll.tags.filter(([name]) => name === 'option').map(([, id]) => [id, 0])
	);
	const filter = pollResponseFilter(poll);
	const seenPubkeys = new Set<string>();
	for (const event of sortEvents(responses.filter((event) => matchFilter(filter, event)))) {
		if (seenPubkeys.has(event.pubkey)) {
			continue;
		}
		seenPubkeys.add(event.pubkey);
		const choices = event.tags.filter(([name]) => name === 'response').map(([, id]) => id);
		for (const id of new Set(multiple ? choices : choices.slice(0, 1))) {
			const count = counts.get(id);
			if (count !== undefined) {
				counts.set(id, count + 1);
			}
		}
	}
	return counts;
}
