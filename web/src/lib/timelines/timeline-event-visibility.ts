import type * as Nostr from 'nostr-typedef';
import { isMuteEvent } from '$lib/stores/Author';
import { isVisibleNotification } from '$lib/preferences/NotificationVisibility.svelte';

export function isTimelineEventVisible(
	event: Nostr.Event,
	deletedEventIdsByPubkey: ReadonlyMap<string, ReadonlySet<string>>,
	isHome: boolean,
	excludedKinds: readonly number[]
): boolean {
	return (
		!isMuteEvent(event) &&
		!deletedEventIdsByPubkey.get(event.pubkey)?.has(event.id) &&
		(!isHome || (!excludedKinds.includes(event.kind) && isVisibleNotification(event.pubkey)))
	);
}
