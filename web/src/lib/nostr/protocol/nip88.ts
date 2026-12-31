import { matchFilter, type Event, type Filter } from 'nostr-tools';
import { compareEvents } from 'nostr-tools/core';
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

export function createPollResultCounter(poll: Event) {
	const multiple = poll.tags.find(([name]) => name === 'polltype')?.[1] === 'multiplechoice';
	const counts = new Map(
		poll.tags.filter(([name]) => name === 'option').map(([, id]) => [id, 0])
	);
	const filter = pollResponseFilter(poll);
	const latest = new Map<string, Event>();

	function adjust(event: Event, delta: 1 | -1): void {
		const choices = event.tags.filter(([name]) => name === 'response').map(([, id]) => id);
		for (const id of new Set(multiple ? choices : choices.slice(0, 1))) {
			const count = counts.get(id);
			if (count !== undefined) {
				counts.set(id, count + delta);
			}
		}
	}

	return {
		add(event: Event): void {
			if (!matchFilter(filter, event)) {
				return;
			}
			const previous = latest.get(event.pubkey);
			if (previous) {
				if (compareEvents(previous, event) <= 0) {
					return;
				}
				adjust(previous, -1);
			}
			adjust(event, 1);
			latest.set(event.pubkey, event);
		},
		get counts(): Map<string, number> {
			return new Map(counts);
		}
	};
}
