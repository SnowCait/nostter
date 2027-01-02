import { untrack } from 'svelte';
import { fromStore } from 'svelte/store';
import { SvelteMap } from 'svelte/reactivity';
import type { Event } from 'nostr-typedef';
import { eventItemStore, metadataStore } from '$lib/cache/Events';
import { events } from '$lib/stores/Events';
import { metadataReqEmit, requestReferencedEvents } from '$lib/timelines/MainTimeline';
import { notificationRecipients } from '../domain/notification-recipients';

export function createNotificationRecipients(
	getTags: () => string[][],
	getReplyAuthor: () => string | undefined,
	getQuotes: () => Event[],
	getNotifyQuoteAuthors: () => boolean
) {
	const cachedItems = fromStore(eventItemStore);
	const timeline = fromStore(events);
	const metadata = fromStore(metadataStore);
	const selections = new SvelteMap<string, boolean>();
	const requested = new Set<string>();
	const quoteIds = $derived(
		getTags()
			.filter(([name]) => name === 'q')
			.map(([, id]) => id)
	);
	const quoteAuthors = $derived(
		quoteIds.map(
			(id) =>
				getQuotes().find((event) => event.id === id)?.pubkey ??
				cachedItems.current.get(id)?.event.pubkey ??
				timeline.current.find((item) => item.event.id === id)?.event.pubkey
		)
	);
	const recipients = $derived(
		notificationRecipients(
			getTags(),
			getReplyAuthor(),
			quoteAuthors.filter((pubkey): pubkey is string => pubkey !== undefined),
			getNotifyQuoteAuthors(),
			selections
		)
	);
	let open = $state(false);

	$effect(() => {
		const missing = quoteIds.filter(
			(id, index) => quoteAuthors[index] === undefined && !requested.has(id)
		);
		for (const id of missing) {
			requested.add(id);
		}
		untrack(() => requestReferencedEvents(missing));
	});

	$effect(() => {
		const pubkeys = recipients
			.map(({ pubkey }) => pubkey)
			.filter((pubkey) => !metadata.current.has(pubkey));
		untrack(() => void metadataReqEmit(pubkeys));
	});

	return {
		get recipients() {
			return recipients;
		},
		get open() {
			return open;
		},
		set open(value: boolean) {
			open = value;
		},
		select(pubkey: string, selected: boolean) {
			selections.set(pubkey, selected);
		},
		reset() {
			selections.clear();
			requested.clear();
			open = false;
		}
	};
}
