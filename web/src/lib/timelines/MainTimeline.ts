import { isPublicRelayUrl } from '@nostter/nostr-kit';
import { get, writable } from 'svelte/store';
import type * as Nostr from 'nostr-typedef';
import { ShortTextNote } from 'nostr-tools/kinds';
import * as nip10 from 'nostr-tools/nip10';
import {
	batch,
	createRxBackwardReq,
	filterByType,
	latestEach,
	uniq,
	type ConnectionState,
	type LazyFilter
} from 'rx-nostr';
import { tap, bufferTime } from 'rxjs';
import {
	addressRegexp,
	filterLimitItems,
	hexRegexp,
	metadataRelays,
	timeout
} from '$lib/Constants';
import { filterTags } from '$lib/EventHelper';
import { getEventAddress, parseEventAddress } from '$lib/nostr/protocol/event-address';
import { Metadata, type EventItem } from '$lib/Items';
import {
	eventItemStore,
	replaceableEventsStore,
	seenOnStore,
	storeEventItem
} from '../cache/Events';
import { chunk, unique } from '$lib/array';
import { Content } from '$lib/Content';
import { sleep } from '$lib/Helper';
import { isReplaceableKind } from 'nostr-tools/kinds';
import { rxNostr } from '$lib/relay-client';
export { rxNostr } from '$lib/relay-client';
export { verificationClient } from '$lib/nostr/verification/client';
export { tie, seenOn, getRelayHint, getSeenOnRelays } from '$lib/nostr/relay/relay-hints';
import { tie } from '$lib/nostr/relay/relay-hints';
import { RelayList } from '$lib/RelayList';
import { getReadRelays, getWriteRelays, parseRelayList } from '$lib/nostr/protocol/nip65';
import { storeRemoteMetadata } from '$lib/features/profile/application/profile.svelte';

//#region Connection States

export const connectionStates = writable(new Map<string, ConnectionState>());

rxNostr.createConnectionStateObservable().subscribe(({ from, state }) => {
	connectionStates.update((states) => states.set(from, state));
	switch (state) {
		case 'error':
		case 'rejected':
		case 'terminated': {
			console.error('[connection]', new Date().toLocaleString(), from, state);
			break;
		}
		case 'waiting-for-retrying':
		case 'retrying':
		case 'dormant': {
			console.warn('[connection]', new Date().toLocaleString(), from, state);
			break;
		}
		case 'initialized':
		case 'connecting':
		case 'connected':
		default: {
			console.debug('[connection]', new Date().toLocaleString(), from, state);
			break;
		}
	}
});

//#endregion

const observable = rxNostr.createAllMessageObservable();
observable.pipe(filterByType('NOTICE')).subscribe((packet) => {
	console.warn('[rx-nostr notice]', packet);
});
observable.pipe(filterByType('CLOSED')).subscribe((packet) => {
	console.error('[rx-nostr closed]', packet);
});

const metadataReq = createRxBackwardReq();
const referencesReq = createRxBackwardReq();
const replaceableEventsReq = createRxBackwardReq();
const requestedMetadataPubkeys = new Set<string>();

export async function metadataReqEmit(pubkeys: string[]): Promise<void> {
	const pubkeysToRequest = unique(pubkeys).filter(
		(pubkey) => !requestedMetadataPubkeys.has(pubkey)
	);
	for (const pubkey of pubkeysToRequest) {
		requestedMetadataPubkeys.add(pubkey);
	}
	const groupedPubkeys = chunk(pubkeysToRequest, filterLimitItems);
	for (const pubkeys of groupedPubkeys) {
		metadataReq.emit({
			kinds: [0],
			authors: pubkeys
		});
		await sleep(0); // UI thread
	}
}

export function referencesReqEmit(event: Nostr.Event, metadataOnly: boolean = false): void {
	console.debug('[rx-nostr references REQ emit]', event);
	const content = event.kind > 0 ? event.content : (new Metadata(event).content?.about ?? '');
	metadataReqEmit(getReferencedPubkeys(event, content));

	if (metadataOnly) {
		return;
	}

	requestEventReferences(event, content);
	requestReplaceableReferences(event);
}

function getReferencedPubkeys(event: Nostr.Event, content: string): string[] {
	return unique([
		event.pubkey,
		...filterTags('p', event.tags),
		...Content.findNpubsAndNprofilesToPubkeys(content)
	]);
}

function getReferencedEventIds(event: Nostr.Event, content: string): string[] {
	return unique([
		...filterTags('e', event.tags),
		...Content.findNotesAndNeventsToIds(content),
		...event.tags
			.filter(([tagName, id]) => tagName === 'q' && id && hexRegexp.test(id))
			.map(([, id]) => id)
	]);
}

export function requestReferencedEvents(ids: string[]): void {
	if (ids.length > 0) {
		referencesReq.emit({ ids });
	}
}

function requestEventReferences(event: Nostr.Event, content: string): void {
	const $eventItemStore = get(eventItemStore);
	const ids = getReferencedEventIds(event, content).filter((id) => !$eventItemStore.has(id));
	if (ids.length === 0) {
		return;
	}

	const relayKey = (relay: string): string => new URL(relay).href;
	const defaultReadRelays = Object.keys(rxNostr.getDefaultRelays({ filter: 'read-all' })).map(
		relayKey
	);
	const requestedRelays = new Map(ids.map((id) => [id, new Set(defaultReadRelays)]));
	requestReferencedEvents(ids);

	const requestReference = (id: string, candidateRelays: string[]): void => {
		if ($eventItemStore.has(id)) {
			return;
		}
		const requested = requestedRelays.get(id) ?? new Set<string>();
		const candidates = new Map(candidateRelays.map((relay) => [relayKey(relay), relay]));
		const relays = [...candidates]
			.filter(([key]) => !requested.has(key))
			.map(([, relay]) => relay);
		if (relays.length === 0) {
			return;
		}
		referencesReq.emit({ ids: [id] }, { relays });
		for (const relay of relays) {
			requested.add(relayKey(relay));
		}
		requestedRelays.set(id, requested);
	};

	const referenceTags = event.tags.filter(
		([tagName, id, relay]) =>
			typeof tagName === 'string' &&
			['e', 'q'].includes(tagName) &&
			typeof id === 'string' &&
			hexRegexp.test(id) &&
			isPublicRelayUrl(relay)
	);
	if (referenceTags.length > 0 || event.kind === ShortTextNote) {
		// If not found, try relay hints, referenced authors' write relays, and the replying author's read relays.
		setTimeout(async () => {
			for (const [, id, relay] of referenceTags) {
				requestReference(id, [relay]);
			}
			await requestNip10References(event, $eventItemStore, requestReference);
		}, timeout);
	}
}

async function requestNip10References(
	event: Nostr.Event,
	$eventItemStore: ReadonlyMap<string, EventItem>,
	requestReference: (id: string, candidateRelays: string[]) => void
): Promise<void> {
	if (event.kind !== ShortTextNote) {
		return;
	}
	const { root, reply } = nip10.parse(event);
	const references = [root, reply].filter(
		(reference): reference is NonNullable<typeof reference> =>
			reference !== undefined && !$eventItemStore.has(reference.id)
	);
	if (references.length === 0) {
		return;
	}
	const authors = unique([
		...references.flatMap((reference) => (reference.author ? [reference.author] : [])),
		event.pubkey
	]);
	const relayLists = await RelayList.fetchEvents(authors);
	const requestedIds = new Set<string>();
	for (const reference of references.toReversed()) {
		if (
			!reference.author ||
			$eventItemStore.has(reference.id) ||
			requestedIds.has(reference.id)
		) {
			continue;
		}
		requestedIds.add(reference.id);
		const relayList = relayLists.get(reference.author);
		if (relayList === undefined) {
			continue;
		}
		requestReference(
			reference.id,
			getWriteRelays(parseRelayList(relayList.tags)).filter(isPublicRelayUrl)
		);
	}
	const relayList = relayLists.get(event.pubkey);
	if (relayList !== undefined) {
		const relays = getReadRelays(parseRelayList(relayList.tags)).filter(isPublicRelayUrl);
		const ids = unique(references.map((reference) => reference.id));
		for (const id of ids) {
			requestReference(id, relays);
		}
	}
}

function requestReplaceableReferences(event: Nostr.Event): void {
	const $replaceableEventsStore = get(replaceableEventsStore);
	const aTags = event.tags.filter(
		([tagName, address]) =>
			tagName === 'a' &&
			address !== undefined &&
			addressRegexp.test(address) &&
			!$replaceableEventsStore.has(address)
	);
	const qTags = event.tags.filter(
		([tagName, address]) =>
			tagName === 'q' &&
			address &&
			addressRegexp.test(address) &&
			!$replaceableEventsStore.has(address)
	);
	aTags.push(...qTags);
	if (aTags.length > 0) {
		const filters: LazyFilter[] = aTags.map(([, address]) => {
			const { kind, pubkey, identifier } = parseEventAddress(address)!;
			return isReplaceableKind(kind)
				? {
						kinds: [kind],
						authors: [pubkey]
					}
				: {
						kinds: [kind],
						authors: [pubkey],
						'#d': [identifier]
					};
		});
		replaceableEventsReq.emit(filters);
		const relays = aTags
			.map(([, , relayUrl]) => relayUrl)
			.filter(
				(relayUrl) =>
					isPublicRelayUrl(relayUrl) &&
					!Object.entries(rxNostr.getDefaultRelays()).some(([url]) => url === relayUrl)
			);
		if (relays.length > 0) {
			replaceableEventsReq.emit(filters, { relays });
		}
	}
}

rxNostr
	.use(metadataReq.pipe(bufferTime(1000, null, 10), batch()), {
		on: { defaultReadRelays: true, relays: metadataRelays }
	})
	.pipe(
		tie,
		uniq(),
		latestEach(({ event }) => event.pubkey)
	)
	.subscribe(({ event }) => storeRemoteMetadata(event));

rxNostr
	.use(referencesReq.pipe(bufferTime(1000, null, 10), batch()))
	.pipe(
		tie,
		uniq(),
		tap(({ event }) => referencesReqEmit(event, true))
	)
	.subscribe(({ event }) => storeEventItem(event));

rxNostr
	.use(replaceableEventsReq.pipe(bufferTime(1000, null, 10), batch()))
	.pipe(
		tie,
		uniq(),
		latestEach(({ event }) => getEventAddress(event)),
		tap(({ event }) => referencesReqEmit(event, true))
	)
	.subscribe((packet) => {
		console.debug('[rx-nostr replaceable event]', packet);
		const a = getEventAddress(packet.event);
		const $replaceableEventsStore = get(replaceableEventsStore);
		const cache = $replaceableEventsStore.get(a);
		if (cache === undefined || cache.created_at < packet.event.created_at) {
			$replaceableEventsStore.set(a, packet.event);
			replaceableEventsStore.set($replaceableEventsStore);
			storeSeenOn(a, packet.from);
		}
	});

// key = id | a
export function storeSeenOn(key: string, relay: string): void {
	const $seenOnStore = get(seenOnStore);
	const relays = $seenOnStore.get(key);
	if (relays === undefined) {
		$seenOnStore.set(key, new Set<string>([relay]));
	} else {
		relays.add(relay);
		$seenOnStore.set(key, relays);
	}
	seenOnStore.set($seenOnStore);
}
