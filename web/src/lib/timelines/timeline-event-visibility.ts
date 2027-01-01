import type * as Nostr from 'nostr-typedef';
import { isMuteEvent } from '$lib/stores/Author';
import { isVisibleNotification } from '$lib/preferences/NotificationVisibility.svelte';
import { isHomeTimelineCategoryVisible } from '$lib/TimelineFilter';

export function isTimelineEventVisible(
	event: Nostr.Event,
	deletedEventIdsByPubkey: ReadonlyMap<string, ReadonlySet<string>>,
	isHome: boolean,
	excludeCategories: readonly string[],
	accountPubkey: string | undefined
): boolean {
	return (
		!isMuteEvent(event) &&
		!deletedEventIdsByPubkey.get(event.pubkey)?.has(event.id) &&
		(!isHome ||
			(isHomeTimelineCategoryVisible(event, excludeCategories, accountPubkey) &&
				isVisibleNotification(event.pubkey)))
	);
}
