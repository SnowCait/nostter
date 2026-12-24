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

function acceptMetadata(
	event: Nostr.Event,
	$metadataStore: Map<pubkey, Metadata>
): Metadata | undefined {
	const cache = $metadataStore.get(event.pubkey);
	if (!shouldReplaceCurrentEvent(event, cache?.event)) {
		return undefined;
	}
	const metadata = new Metadata(event);
	$metadataStore.set(metadata.event.pubkey, metadata);
	return metadata;
}

export function storeMetadata(event: Nostr.Event): boolean {
	const $metadataStore = get(metadataStore);
	const metadata = acceptMetadata(event, $metadataStore);
	if (metadata !== undefined) {
		metadataStore.set($metadataStore);
		const toast = new ToastNotification();
		toast.dequeue(metadata);
	}

	cacheFolloweeReplaceableEvent(event);
	return metadata !== undefined;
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
	const $metadataStore = get(metadataStore);
	let updated = false;
	for (const event of eventsMap.values()) {
		updated = acceptMetadata(event, $metadataStore) !== undefined || updated;
	}
	if (updated) {
		metadataStore.set($metadataStore);
	}
}

export async function pruneFolloweeReplaceableEventsCache(pubkeys: string[]): Promise<void> {
	if (pubkeys.length <= 1) {
		return;
	}
	await followeeEventCache.pruneExcept(pubkeys);
}
