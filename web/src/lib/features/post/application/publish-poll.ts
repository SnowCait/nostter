import { kinds, nip19, type Event } from 'nostr-tools';
import { rxNostr } from '$lib/relay-client';
import type { Signer } from '$lib/nostr/signing/signer';
import { compose } from '$lib/TextEventComposer';
import { filterTags } from '$lib/EventHelper';

// Preserve signed events across attempts: an unacknowledged event may already be stored.
export interface PendingPoll {
	event: Event;
	relay?: string;
	quote?: Event;
}

function sendAccepted(event: Event): Promise<string | undefined> {
	return new Promise((resolve, reject) => {
		rxNostr.send(event).subscribe({
			next: (packet) => {
				if (packet.ok) {
					resolve(packet.from);
				}
			},
			complete: () => resolve(undefined),
			error: reject
		});
	});
}

export async function publishPoll(
	pending: PendingPoll,
	signer: Signer | undefined
): Promise<'poll' | 'quote' | undefined> {
	try {
		pending.relay ??= await sendAccepted(pending.event);
		if (pending.relay === undefined) {
			return 'poll';
		}

		if (pending.quote === undefined && signer !== undefined) {
			const { id, pubkey, kind } = pending.event;
			const relays = [
				...new Set(
					[pending.relay, ...filterTags('relay', pending.event.tags)].map(
						(url) => new URL(url).href
					)
				)
			];
			const content = `nostr:${nip19.neventEncode({ id, author: pubkey, kind, relays })}`;
			pending.quote =
				(await compose(
					(template) => signer.signEvent(template),
					kinds.ShortTextNote,
					content,
					[['q', id, pending.relay, pubkey]]
				)) ?? undefined;
		}
		if (pending.quote === undefined || (await sendAccepted(pending.quote)) === undefined) {
			return 'quote';
		}
		return undefined;
	} catch (error) {
		console.error('[poll publish error]', error);
		return pending.relay === undefined ? 'poll' : 'quote';
	}
}
