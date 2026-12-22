import { get } from 'svelte/store';
import { parseSet4Url, renderCat } from '@nostter/robohash';
import { npubEncode } from 'nostr-tools/nip19';
import type * as Nostr from 'nostr-typedef';
import type { pubkey } from './Types';
import type { Metadata } from './Items';
import { metadataStore } from './cache/Events';
import { isMuteEvent } from './stores/Author';
import { deletedEventIdsByPubkey } from './features/event-deletion/application/deletion-state';
import { isVisibleNotification } from './preferences/NotificationVisibility.svelte';

export const unsentToastNotifications = new Map<pubkey, Nostr.Event[]>();

export class ToastNotification {
	public notify(event: Nostr.Event) {
		const $metadataStore = get(metadataStore);
		const metadata = $metadataStore.get(event.pubkey);
		if (metadata !== undefined) {
			void this.send(event);
		} else {
			this.enqueue(event);
		}
	}

	private async send(event: Nostr.Event) {
		if (window.Notification === undefined || Notification.permission !== 'granted') {
			return;
		}

		// Mute, Delete
		const $deletedEventIdsByPubkey = get(deletedEventIdsByPubkey);
		if (
			isMuteEvent(event) ||
			$deletedEventIdsByPubkey.get(event.pubkey)?.has(event.id) ||
			!isVisibleNotification(event.pubkey)
		) {
			return;
		}

		let body: string;
		switch (event.kind) {
			case 1: {
				body = event.content;
				break;
			}
			case 6: {
				body = 'Repost';
				break;
			}
			case 7: {
				body = event.content.replace('+', 'Like').replace('-', 'Dislike');
				break;
			}
			case 9735: {
				body = 'Zap';
				break;
			}
			default:
				console.error('[toast notification unsupported kind]', event);
				return;
		}

		const $metadataStore = get(metadataStore);
		const metadata = $metadataStore.get(event.pubkey);
		if (metadata === undefined) {
			console.error('[toast notification logic error]');
			return;
		}
		const icon = await this.getIcon(event.pubkey, metadata.picture);
		new Notification(`@${metadata.name}`, { icon, body });
	}

	private async getIcon(pubkey: string, picture?: string): Promise<string | undefined> {
		const cat = picture ? parseSet4Url(picture) : undefined;
		if (picture && !cat) {
			return picture;
		}
		let timeout: number | undefined;
		try {
			return await Promise.race([
				renderCat(cat ?? { seed: npubEncode(pubkey) }).then((canvas) => canvas.toDataURL()),
				new Promise<undefined>((resolve) => {
					timeout = setTimeout(resolve, 3000);
				})
			]);
		} catch {
			return undefined;
		} finally {
			clearTimeout(timeout);
		}
	}

	private enqueue(event: Nostr.Event) {
		let unsentEvents = unsentToastNotifications.get(event.pubkey);
		if (unsentEvents === undefined) {
			unsentEvents = [];
		}
		if (!unsentEvents.some((x) => x.id === event.id)) {
			unsentEvents.push(event);
		}
		unsentToastNotifications.set(event.pubkey, unsentEvents);
	}

	public dequeue(metadata: Metadata) {
		const unsentEvents = unsentToastNotifications.get(metadata.event.pubkey);
		if (unsentEvents === undefined || unsentEvents.length === 0) {
			return;
		}
		for (const event of unsentEvents) {
			void this.send(event);
		}
	}
}
