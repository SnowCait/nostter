<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from 'svelte-i18n';
	import { batch, createRxBackwardReq, uniq } from 'rx-nostr';
	import { bufferTime, tap } from 'rxjs';
	import { EventItem } from '$lib/Items';
	import { authorActionReqEmit } from '$lib/author/Action';
	import { chronologicalItem, maxFilters } from '$lib/Constants';
	import { filterTags } from '$lib/EventHelper';
	import type { pubkey } from '$lib/Types';
	import type { LayoutData } from '../../$types';
	import { referencesReqEmit, rxNostr, tie } from '$lib/timelines/MainTimeline';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import NotFound from '$lib/components/items/NotFound.svelte';
	import EventComponent from '$lib/components/items/EventComponent.svelte';
	import TimelineView from '../../../TimelineView.svelte';
	import { SvelteMap } from 'svelte/reactivity';

	interface Props {
		data: LayoutData;
	}

	let { data }: Props = $props();

	let item: EventItem | undefined = $state();
	let itemsMap = new SvelteMap<pubkey, EventItem>();

	let items = $derived(
		[...itemsMap]
			.map(([, item]) => item)
			.filter((item) => filterTags('e', item.event.tags).length === 0)
			.sort((x, y) => chronologicalItem(x, y))
	);

	const eventReq = createRxBackwardReq();
	rxNostr
		.use(eventReq)
		.pipe(
			tie,
			uniq(),
			tap(({ event }) => {
				referencesReqEmit(event);
				authorActionReqEmit(event);
			})
		)
		.subscribe((packet) => {
			console.debug('[rx-nostr thread]', packet, new Date(packet.event.created_at * 1000));
			item = new EventItem(packet.event);
			repostsReq.emit([{ kinds: [6], '#e': [data.eventId] }]);
		});

	const repostsReq = createRxBackwardReq();
	rxNostr
		.use(repostsReq)
		.pipe(tie, uniq())
		.subscribe((packet) => {
			console.debug('[rx-nostr reposts]', packet, packet.event.pubkey);
			if (item === undefined) {
				console.error('[after reposts logic error]');
				return;
			}
			const createdAt = packet.event.created_at;
			eventsReq.emit([
				{
					kinds: [1],
					authors: [packet.event.pubkey],
					since: createdAt,
					until: createdAt + 10 * 60
				}
			]);
		});

	const eventsReq = createRxBackwardReq();
	rxNostr
		.use(eventsReq.pipe(bufferTime(500, null, maxFilters), batch()))
		.pipe(
			tie,
			uniq(),
			tap(({ event }) => {
				referencesReqEmit(event);
				authorActionReqEmit(event);
			})
		)
		.subscribe((packet) => {
			console.debug('[rx-nostr after reposts]', packet);
			const { event } = packet;
			const item = itemsMap.get(event.pubkey);
			if (item === undefined) {
				itemsMap.set(event.pubkey, new EventItem(event));
			} else if (item.event.created_at > event.created_at) {
				itemsMap.set(event.pubkey, new EventItem(event));
			}
		});

	onMount(() => {
		console.log('[after reposts page]', data.eventId);
		eventReq.emit([{ ids: [data.eventId] }]);
	});
</script>

<PageHeader>{$_('thread.reposts.after.title')}</PageHeader>

<article>
	{#if item === undefined}
		<NotFound />
	{:else}
		<EventComponent {item} readonly={false} full={true} />
	{/if}
</article>

{#if items.length > 0}
	<TimelineView {items} showLoading={false} />
{:else}
	<NotFound />
{/if}

<style>
	article {
		margin-bottom: 1rem;
		border-bottom: var(--default-border);
	}
</style>
