import { Reaction } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';

export function isNotificationEvent(event: Nostr.Event, accountPubkey: string): boolean {
	if (event.pubkey === accountPubkey) {
		return false;
	}
	if (event.kind === Reaction) {
		return event.tags.findLast(([tagName]) => tagName === 'p')?.[1] === accountPubkey;
	}
	return event.tags.some(
		([tagName, tagContent]) => tagName === 'p' && tagContent === accountPubkey
	);
}
