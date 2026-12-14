<script lang="ts">
	import { _ } from 'svelte-i18n';
	import type * as Nostr from 'nostr-typedef';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { appName } from '$lib/app';
	import { auth } from '$lib/auth.svelte';
	import {
		createListContentDecrypter,
		fetchListEvent,
		getListPubkeys,
		getListTitle
	} from '$lib/List';
	import { Metadata } from '$lib/Items';
	import { metadataReqEmit } from '$lib/timelines/MainTimeline';
	import { metadataStore } from '$lib/cache/Events';
	import { lastNoteReqEmit } from '$lib/LastNotes';
	import FollowAllButton from '$lib/components/actions/FollowAllButton.svelte';
	import Loading from '$lib/components/Loading.svelte';
	import type { PageProps } from './$types';
	import TimelineView from '../../../../../TimelineView.svelte';
	import ProfileTabs from '../../../ProfileTabs.svelte';

	let { data }: PageProps = $props();

	let slug = $derived(page.params.slug!);

	let listEvent = $state<Nostr.Event | undefined>();
	let pubkeys = $state<string[]>([]);
	let loading = $state(true);

	let title = $derived(listEvent === undefined ? '' : getListTitle(listEvent.tags));

	let items = $derived(
		pubkeys.map((pubkey) => $metadataStore.get(pubkey) ?? Metadata.placeholder(pubkey))
	);

	afterNavigate(async () => {
		console.debug('[list members page]', data.naddr, data);

		listEvent = undefined;
		pubkeys = [];
		loading = true;

		listEvent = await fetchListEvent(data.kind, data.pubkey, data.identifier);
		loading = false;

		if (listEvent === undefined) {
			return;
		}

		const accountPubkey = auth.pubkey;
		const signer = auth.signer;
		const decryptPrivateListContent =
			signer === undefined ? undefined : createListContentDecrypter(signer);
		pubkeys = await getListPubkeys(listEvent, accountPubkey, decryptPrivateListContent);
		metadataReqEmit(pubkeys);

		if (auth.isAuthenticated) {
			lastNoteReqEmit(pubkeys);
		}
	});
</script>

<svelte:head>
	<title>{appName} - {title} {$_('lists.members')}</title>
</svelte:head>

<ProfileTabs tab="lists" {slug} />

{#if listEvent !== undefined}
	<div class="page-section">
		<h2>{title} ({pubkeys.length})</h2>
		<FollowAllButton {pubkeys} />
	</div>
	<TimelineView {items} showLoading={false} />
{:else if loading}
	<Loading />
{:else}
	<p class="page-section">{$_('lists.none')}</p>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.5rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	div {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem;
	}

	div > :global(button) {
		flex-shrink: 0;
		white-space: nowrap;
	}
</style>
