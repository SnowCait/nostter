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
