import { get, writable, type Writable } from 'svelte/store';
import { kinds as Kind } from 'nostr-tools';
import type * as Nostr from 'nostr-typedef';
import type { id, pubkey } from '$lib/Types';
import { EventItem, Metadata } from '$lib/Items';
import { ToastNotification } from '$lib/ToastNotification';
import { replaceableKinds } from '$lib/Constants';
import { auth } from '$lib/auth.svelte';
import { db, EventCache, FolloweeReplaceableEventCache, AccountAddressableEventCache } from './db';
import { isReplaceableKind } from 'nostr-tools/kinds';
import { shouldReplaceCurrentEvent } from '@nostter/nostr-protocol';

export const metadataStore = writable(new Map<pubkey, Metadata>());
export const eventItemStore = writable(new Map<id, EventItem>());
export const replaceableEventsStore = writable(new Map<string, Nostr.Event>());
export const channelMetadataEventsStore = writable(new Map<id, Nostr.Event>());

// <id | a, [url]>
export const seenOnStore = writable(new Map<string, Set<string>>());

export const authorChannelsEventStore: Writable<Nostr.Event | undefined> = writable();

// <event.id, event>
export const cachedEvents = new Map<id, Nostr.Event>();

function acceptMetadata(events: Iterable<Nostr.Event>): Metadata[] {
	const $metadataStore = get(metadataStore);
	const accepted: Metadata[] = [];
	for (const event of events) {
		const cache = $metadataStore.get(event.pubkey);
		if (!shouldReplaceCurrentEvent(event, cache?.event)) {
			continue;
		}
		const metadata = new Metadata(event);
		$metadataStore.set(metadata.event.pubkey, metadata);
		accepted.push(metadata);
	}
	if (accepted.length > 0) {
		metadataStore.set($metadataStore);
	}
	return accepted;
}

export function storeMetadata(event: Nostr.Event): boolean {
	const accepted = acceptMetadata([event]);
	if (accepted.length > 0) {
		const toast = new ToastNotification();
		toast.dequeue(accepted[0]);
	}

	cacheFolloweeReplaceableEvent(event);
	return accepted.length > 0;
}

export function storeEventItem(event: Nostr.Event): void {
	console.debug('[store event]', event);
	const $eventItemStore = get(eventItemStore);
	if (!$eventItemStore.has(event.id)) {
		$eventItemStore.set(event.id, new EventItem(event));
		eventItemStore.set($eventItemStore);
	}
}

export const eventCache = new EventCache(db);
export const accountAddressableEventCache = new AccountAddressableEventCache(db);

export async function cacheAccountEvent(event: Nostr.Event): Promise<boolean> {
	const stored = await accountAddressableEventCache.put(event);
	if (stored && isReplaceableKind(event.kind)) {
		await eventCache.addIfNotExists(event);
	}
	return stored;
}
export const followeeEventCache = new FolloweeReplaceableEventCache(db);

export function cacheFolloweeReplaceableEvent(event: Nostr.Event): void {
	if (!replaceableKinds.includes(event.kind) || !auth.followeesSet.has(event.pubkey)) {
		return;
	}
	followeeEventCache.put(event);
}

export async function loadFolloweesMetadataCache(pubkeys: string[]): Promise<void> {
	const eventsMap = await followeeEventCache.getLatest(Kind.Metadata, pubkeys);
	acceptMetadata(eventsMap.values());
}

export async function pruneFolloweeReplaceableEventsCache(pubkeys: string[]): Promise<void> {
	if (pubkeys.length <= 1) {
		return;
	}
	await followeeEventCache.pruneExcept(pubkeys);
}
