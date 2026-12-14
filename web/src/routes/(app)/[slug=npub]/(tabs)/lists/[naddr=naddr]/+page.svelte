<script lang="ts">
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import {
		clear,
		event,
		items,
		loadListTimeline,
		pubkeys,
		ready,
		subscribeListTimeline
	} from '$lib/timelines/ListTimeline';
	import { IconUsers } from '@tabler/icons-svelte-runes';
	import { appName } from '$lib/app';
	import { auth } from '$lib/auth.svelte';
	import { findIdentifier } from '$lib/nostr/protocol/event-address';
	import {
		createListContentDecrypter,
		fetchListEvent,
		getListPubkeys,
		getListTitle
	} from '$lib/List';
	import type { PageProps } from './$types';
	import TimelineView from '../../../../TimelineView.svelte';
	import ProfileTabs from '../../ProfileTabs.svelte';
	import { page } from '$app/state';

	let { data }: PageProps = $props();

	let slug = $derived(page.params.slug!);

	afterNavigate(async () => {
		console.log('[list page]', data.naddr, data);

		if (
			$event !== undefined &&
			$event.kind === data.kind &&
			$event.pubkey === data.pubkey &&
			(findIdentifier($event.tags) ?? '') === data.identifier
		) {
			return;
		}

		clear();
		$ready = true;

		$event = await fetchListEvent(data.kind, data.pubkey, data.identifier);

		if ($event === undefined) {
			return;
		}

		const accountPubkey = auth.pubkey;
		const signer = auth.signer;
		const decryptPrivateListContent =
			signer === undefined ? undefined : createListContentDecrypter(signer);
		$pubkeys = await getListPubkeys($event, accountPubkey, decryptPrivateListContent);
		subscribeListTimeline();
		loadListTimeline();
	});

	beforeNavigate(() => {
		$ready = false;
	});

	let title = $derived($event === undefined ? '' : getListTitle($event.tags));
</script>

<svelte:head>
	<title>{appName} - {title}</title>
</svelte:head>

<ProfileTabs tab="lists" {slug} />

<h2 class="page-section">
	<span>{title}</span>
	{#if $event !== undefined}
		<a class="members" href="/{slug}/lists/{data.naddr}/members">
			<IconUsers size={20} />
			<span>({$pubkeys.length})</span>
		</a>
	{/if}
</h2>

<TimelineView items={$items} load={loadListTimeline} />

<style>
	h2 {
		margin: 0;
		font-size: 1.5rem;
		overflow-wrap: anywhere;
	}

	.members {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		color: var(--accent-gray);
		text-decoration: none;
	}

	.members:hover {
		text-decoration: underline;
	}
</style>
