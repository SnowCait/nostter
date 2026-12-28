import { kinds as Kind } from 'nostr-tools';
import { now } from 'rx-nostr';
import { filter, firstValueFrom } from 'rxjs';
import type { Content, Event } from 'nostr-typedef';
import { auth } from '$lib/auth.svelte';
import { get } from 'svelte/store';
import { cacheAccountEvent, metadataStore, storeMetadata } from '$lib/cache/Events';
import { assertSignedEventPubkey } from '$lib/nostr/signing/assert-signed-event-pubkey';
import { rxNostr } from '$lib/relay-client';
import { metadataRelays } from '$lib/Constants';
import { requestEvents } from '$lib/nostr/relay/event-operations';

const pendingEvents = new Set<string>();

class ProfileState {
	remoteRevision = $state(0);
}

export const profileState = new ProfileState();

export function storeRemoteMetadata(event: Event): void {
	if (storeMetadata(event) && event.pubkey === auth.pubkey && !pendingEvents.has(event.id)) {
		profileState.remoteRevision++;
	}
}

export function loadProfileMetadata(pubkey: string, relays: string[], metadataEvent?: Event) {
	if (metadataEvent !== undefined) {
		storeMetadata(metadataEvent);
	}
	if (get(metadataStore).has(pubkey)) {
		return;
	}

	return requestEvents([{ kinds: [Kind.Metadata], authors: [pubkey], limit: 1 }], {
		defaultReadRelays: true,
		relays: [...metadataRelays, ...relays]
	}).subscribe({
		next: storeRemoteMetadata,
		error: (error) => console.warn('[profile metadata fetch error]', error)
	});
}

export async function saveProfile(profile: Content.Metadata, pubkey: string): Promise<void> {
	const signer = auth.signer;
	if (signer === undefined) {
		throw new Error('Cannot update profile without a signing session');
	}
	const event = await signer.signEvent({
		kind: Kind.Metadata,
		content: JSON.stringify(profile),
		tags: get(metadataStore).get(pubkey)?.event.tags ?? [],
		created_at: now()
	});
	assertSignedEventPubkey(event, pubkey);
	pendingEvents.add(event.id);
	try {
		await firstValueFrom(rxNostr.send(event).pipe(filter(({ ok }) => ok)));
		storeMetadata(event);
		await cacheAccountEvent(event);
	} finally {
		pendingEvents.delete(event.id);
	}
}
