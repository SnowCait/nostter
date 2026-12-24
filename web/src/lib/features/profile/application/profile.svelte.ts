import { kinds as Kind } from 'nostr-tools';
import { now } from 'rx-nostr';
import { filter, firstValueFrom } from 'rxjs';
import type { Content } from 'nostr-typedef';
import { auth } from '$lib/auth.svelte';
import { get } from 'svelte/store';
import { cacheAccountEvent, metadataStore, storeMetadata } from '$lib/cache/Events';
import { assertSignedEventPubkey } from '$lib/nostr/signing/assert-signed-event-pubkey';
import { rxNostr } from '$lib/timelines/MainTimeline';

const pendingEvents = new Set<string>();

class ProfileState {
	remoteRevision = $state(0);
}

export const profileState = new ProfileState();

let previousMetadata = new Map(get(metadataStore));
metadataStore.subscribe(($metadataStore) => {
	const pubkey = auth.pubkey;
	const previousEvent = pubkey ? previousMetadata.get(pubkey)?.event : undefined;
	const currentEvent = pubkey ? $metadataStore.get(pubkey)?.event : undefined;
	previousMetadata = new Map($metadataStore);
	if (
		currentEvent !== undefined &&
		currentEvent.id !== previousEvent?.id &&
		!pendingEvents.has(currentEvent.id)
	) {
		profileState.remoteRevision++;
	}
});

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
