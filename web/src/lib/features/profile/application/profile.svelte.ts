import { kinds as Kind, type Event } from 'nostr-tools';
import { now } from 'rx-nostr';
import type { Content } from 'nostr-typedef';
import { auth } from '$lib/auth.svelte';
import { cacheAccountEvent, storeMetadata } from '$lib/cache/Events';
import { assertSignedEventPubkey } from '$lib/nostr/signing/assert-signed-event-pubkey';
import { rxNostr } from '$lib/timelines/MainTimeline';

class ProfileState {
	profile = $state.raw<Content.Metadata>();
	event = $state.raw<Event>();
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
	storeMetadata(event);
	profileState.profile = JSON.parse(event.content);
	profileState.event = event;
	try {
		await cacheAccountEvent(event);
	} catch (error) {
		console.error('[profile cache failed]', error);
	}
	try {
		rxNostr.send(event).subscribe({
			error: (error) => console.error('[profile send failed]', error)
		});
	} catch (error) {
		console.error('[profile send failed]', error);
	}
}
