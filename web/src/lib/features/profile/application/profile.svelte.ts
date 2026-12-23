import { kinds as Kind, type Event } from 'nostr-tools';
import { now } from 'rx-nostr';
import { filter, firstValueFrom } from 'rxjs';
import type { Content } from 'nostr-typedef';
import { auth } from '$lib/auth.svelte';
import { cacheAccountEvent, storeMetadata } from '$lib/cache/Events';
import { assertSignedEventPubkey } from '$lib/nostr/signing/assert-signed-event-pubkey';
import { rxNostr } from '$lib/timelines/MainTimeline';
import { shouldReplaceCurrentEvent } from '@nostter/nostr-protocol';

const pendingEvents = new Set<string>();

class ProfileState {
	profile = $state.raw<Content.Metadata>();
	event = $state.raw<Event>();
	remoteRevision = $state(0);

	applyEvent(event: Event, remote: boolean): void {
		if (event.pubkey !== auth.pubkey || !shouldReplaceCurrentEvent(event, this.event)) {
			return;
		}
		let profile: unknown;
		try {
			profile = JSON.parse(event.content);
		} catch (error) {
			console.warn('[invalid profile metadata]', error, event);
			return;
		}
		if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) {
			console.warn('[invalid profile metadata]', event);
			return;
		}
		this.profile = profile as Content.Metadata;
		this.event = event;
		if (remote && !pendingEvents.has(event.id)) {
			this.remoteRevision++;
		}
	}
}

export const profileState = new ProfileState();

export async function saveProfile(profile: Content.Metadata, pubkey: string): Promise<void> {
	const signer = auth.signer;
	if (signer === undefined) {
		throw new Error('Cannot update profile without a signing session');
	}
	const event = await signer.signEvent({
		kind: Kind.Metadata,
		content: JSON.stringify(profile),
		tags: profileState.event?.tags ?? [],
		created_at: now()
	});
	assertSignedEventPubkey(event, pubkey);
	pendingEvents.add(event.id);
	try {
		await firstValueFrom(rxNostr.send(event).pipe(filter(({ ok }) => ok)));
		storeMetadata(event);
		profileState.applyEvent(event, false);
		await cacheAccountEvent(event);
	} finally {
		pendingEvents.delete(event.id);
	}
}
