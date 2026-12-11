<script lang="ts">
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { createRxOneshotReq, filterByKind, latestEach, uniq } from 'rx-nostr';
	import { _ } from 'svelte-i18n';
	import { goto } from '$app/navigation';
	import {
		authorChannelsEventStore,
		cachedEvents,
		channelMetadataEventsStore
	} from '$lib/cache/Events';
	import { rxNostr, tie } from '$lib/timelines/MainTimeline';
	import { filterTags } from '$lib/EventHelper';
	import { findChannelId } from '$lib/nostr/protocol/nip28';
	import { EventItem } from '$lib/Items';
	import TimelineView from '../TimelineView.svelte';
	import { appName } from '$lib/app';
	import { auth } from '$lib/auth.svelte';
	import CreateChannelButton from '$lib/components/actions/CreateChannelButton.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';
	import { share } from 'rxjs';
	import { SvelteSet } from 'svelte/reactivity';

	let channelIds = new SvelteSet<string>();
	let keyword = $state('');

	let items = $derived(
		[...channelIds]
			.map((channelId) => {
				const event = cachedEvents.get(channelId);
				if (event !== undefined) {
					return new EventItem(event);
				} else {
					return undefined;
				}
			})
			.filter((x): x is EventItem => x !== undefined)
	);

	$effect(() => {
		if ($authorChannelsEventStore !== undefined && channelIds.size === 0) {
			console.log('[channels page]', $authorChannelsEventStore);

			const ids = filterTags('e', $authorChannelsEventStore.tags);
			const channelsMetadataReq = createRxOneshotReq({
				filters: [
					{
						kinds: [40],
						ids
					},
					{
						kinds: [41],
						'#e': ids
					}
				]
			});
			const observable = rxNostr.use(channelsMetadataReq).pipe(tie, uniq(), share());
			observable.pipe(filterByKind(40)).subscribe((packet) => {
				console.log('[channel definition packet]', packet);
				const channelId = packet.event.id;
				cachedEvents.set(channelId, packet.event);
				channelIds.add(channelId);
			});
			observable
				.pipe(
					filterByKind(41),
					latestEach(({ event }) => findChannelId(event.tags))
				)
				.subscribe((packet) => {
					console.log('[channel metadata packet]', packet);
					const channelId = findChannelId(packet.event.tags);
					if (channelId === undefined) {
						return;
					}

					const cache = $channelMetadataEventsStore.get(channelId);
					if (cache === undefined || cache.created_at < packet.event.created_at) {
						$channelMetadataEventsStore.set(channelId, packet.event);
						$channelMetadataEventsStore = $channelMetadataEventsStore;
					}
				});
		}
	});

	async function search(e: SubmitEvent) {
		e.preventDefault();
		console.log('[channels search]', keyword);

		if (keyword === '') {
			return;
		}

		const q = encodeURIComponent(`${keyword} kind:40 kind:41`);
		await goto(`/search?q=${q}`);
	}

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot create a channel without a signing session');
		}

		return signer.signEvent(template);
	}
</script>

<svelte:head>
	<title>{appName} - {$_('layout.header.channels')}</title>
</svelte:head>

<PageHeader>{$_('layout.header.channels')}</PageHeader>

<form onsubmit={search}>
	<input type="search" bind:value={keyword} />
	<input class="button-rectangular" type="submit" value={$_('search.search')} />
</form>

<div>
	<CreateChannelButton {signEvent} />
</div>

<TimelineView {items} showLoading={false} />

<style>
	form,
	div {
		margin: 1rem auto;
		padding-inline: 1rem;
	}

	@media screen and (max-width: 600px) {
		form,
		div {
			padding-inline: 0.5rem;
		}
	}
</style>
