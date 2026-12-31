import { isPublicRelayUrl } from '@nostter/nostr-kit';
import { pollTags, type PollType } from '$lib/nostr/protocol/nip88';

export interface PollDraft {
	options: string[];
	relays: string;
	type: PollType;
	endsAt: string;
}

export function getPollTags(draft: PollDraft, now: number): string[][] | undefined {
	const options = draft.options.map((option) => option.trim());
	const relays = [...new Set(draft.relays.split(/\s+/).filter(Boolean))];
	const endsAt = Math.floor(new Date(draft.endsAt).getTime() / 1000);
	if (
		options.length < 2 ||
		options.some((option) => option === '') ||
		relays.length === 0 ||
		!relays.every(isPublicRelayUrl) ||
		!Number.isFinite(endsAt) ||
		endsAt <= now
	) {
		return undefined;
	}
	return pollTags(options, relays, draft.type, endsAt);
}
