import type { PollType } from '$lib/nostr/protocol/nip88';

export interface PollDraft {
	options: string[];
	type: PollType;
	days: number | undefined;
	hours: number | undefined;
	minutes: number | undefined;
}

export function getValidPollDraft(draft: PollDraft, now: number) {
	const options = draft.options.map((option) => option.trim());
	const days = draft.days ?? 0;
	const hours = draft.hours ?? 0;
	const minutes = draft.minutes ?? 0;
	const duration = days * 86400 + hours * 3600 + minutes * 60;
	const endsAt = Math.floor((now + duration) / 60) * 60;
	if (
		options.length < 2 ||
		options.some((option) => option === '') ||
		![days, hours, minutes].every((part) => Number.isInteger(part) && part >= 0) ||
		duration === 0 ||
		!Number.isFinite(new Date(endsAt * 1000).getTime())
	) {
		return undefined;
	}
	return { options, type: draft.type, endsAt };
}
