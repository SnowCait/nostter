import { isPublicRelayUrl } from '@nostter/nostr-kit';
import { Nip11Registry } from 'rx-nostr';
import { rxNostr } from '$lib/relay-client';

export function getPublicWriteRelaysWithoutKnownRestrictions(): string[] {
	return Object.keys(rxNostr.getDefaultRelays({ filter: 'write-all' })).filter((url) => {
		if (!isPublicRelayUrl(url)) {
			return false;
		}
		const limitation = Nip11Registry.get(url)?.limitation;
		return (
			limitation?.restricted_writes !== true &&
			limitation?.payment_required !== true &&
			limitation?.auth_required !== true &&
			(limitation?.min_pow_difficulty ?? 0) <= 0
		);
	});
}
